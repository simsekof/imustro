-- =====================================================================
-- Takvim ve Raporlar
--
-- A) İzin günleri: uzmanın ya da tüm kliniğin kapalı olduğu aralıklar. Çakışma
--    denetimi (boş saat, randevu verme, erteleme, danışan isteği) bunları dolu sayar.
--    Var olan randevular kendiliğinden iptal edilmez; sayısı bildirilir.
-- B) Tekrarlayan randevu: haftalık ya da iki haftada bir, en çok ayardaki kadar.
--    Her randevu ayrı satırdır (series_id ile bağlı); önce "dene" ile dolu haftalar görülür.
-- C) Takvim bağlantısı (ICS): uzman Google/Outlook'a abone olur. Bağlantıdaki gizli
--    anahtarın yalnız özeti saklanır; danışan adı takvime yazılmaz ("Görüşme").
-- D) WhatsApp hatırlatma: hazır metin + telefon; mesajı kişi kendi WhatsApp'ından yollar.
-- E) Ödeme işareti: tutar, durum (bekliyor/ödendi), yöntem. Entegrasyon yok.
-- F) Raporlar: doluluk, gelmedi/iptal oranı, uzman başına görüşme, gelir;
--    anonim ölçek eğilimleri (küçük gruplar gizlenir).
-- G) Danışan devri: kayıtlar ve gelecek randevular yeni uzmana geçer. Görüşme
--    notlarını yalnız devreden uzman paylaşabilir (sonradan da açıp kapatabilir).
-- =====================================================================

-- ---------------------------------------------------------------------
-- A) İzin günleri
-- ---------------------------------------------------------------------
create table public.time_off (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- null = tüm klinik kapalı (yalnız yönetici).
  expert_id    uuid references public.profiles (id) on delete cascade,
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  note         text not null default '' check (char_length(note) <= 300),
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  check (ends_at > starts_at and ends_at <= starts_at + interval '366 days')
);
create index time_off_expert_idx on public.time_off (expert_id, starts_at) where expert_id is not null;
create index time_off_ws_idx on public.time_off (workspace_id, starts_at);
alter table public.time_off enable row level security;
create policy staff_read on public.time_off for select to authenticated
  using (expert_id = (select auth.uid())
         or workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[])
         or (expert_id is null and workspace_id = any ((select internal.my_ws('{owner,admin,expert,secretary}'))::uuid[]))
         or (expert_id is not null and internal.secretary_covers(workspace_id, expert_id)));
grant select on public.time_off to authenticated;
grant all on public.time_off to service_role;
create trigger time_off_audit after insert or update or delete on public.time_off
  for each row execute function internal.audit();

-- Uzman bu aralıkta izinde mi (kendi izni ya da çalıştığı kliniğin kapalı günü)?
create function internal.on_time_off(p_expert uuid, p_start timestamptz, p_end timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.time_off t
    where t.starts_at < p_end and t.ends_at > p_start
      and (t.expert_id = p_expert
           or (t.expert_id is null and internal.is_member_as(t.workspace_id, p_expert, internal.staff_roles()))));
$$;

create or replace function internal.appointment_conflict(p_expert uuid, p_client uuid, p_start timestamptz,
                                                         p_minutes integer, p_buffer integer, p_except uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from (
      select a.id, a.expert_id, a.client_id, a.starts_at, a.duration_min
      from public.appointments a where a.status = 'scheduled'
      union all
      select r.id, r.expert_id, r.client_id, r.starts_at, r.duration_min
      from public.appointment_requests r
      where r.status = 'pending' and r.expires_at > now() and r.starts_at > now()
    ) a
    where a.id is distinct from p_except
      and (
        (a.expert_id = p_expert
         and a.starts_at < p_start + make_interval(mins => p_minutes + p_buffer)
         and a.starts_at + make_interval(mins => a.duration_min + p_buffer) > p_start)
        or (a.client_id = p_client
         and a.starts_at < p_start + make_interval(mins => p_minutes)
         and a.starts_at + make_interval(mins => a.duration_min) > p_start))
  ) or (p_expert is not null
        and internal.on_time_off(p_expert, p_start, p_start + make_interval(mins => p_minutes)));
$$;

-- İzin ekler. Döner: { id, appointments: bu aralıktaki planlı randevu sayısı }.
create function public.save_time_off(p_workspace_id uuid, p_expert_id uuid, p_starts_at timestamptz,
                                     p_ends_at timestamptz, p_note text default '')
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_n integer;
begin
  if p_expert_id is null then
    if not internal.has_ws_role(p_workspace_id, internal.manager_roles()) then
      raise exception 'Kliniği yalnız yönetici kapatabilir' using errcode = 'insufficient_privilege';
    end if;
  elsif not (internal.is_member_as(p_workspace_id, p_expert_id, internal.staff_roles())
             and internal.can_act_for(p_workspace_id, p_expert_id, 'availability')) then
    raise exception 'Bu uzmanın izinlerini düzenleme yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  insert into public.time_off (workspace_id, expert_id, starts_at, ends_at, note, created_by)
  values (p_workspace_id, p_expert_id, p_starts_at, p_ends_at, left(coalesce(p_note, ''), 300), auth.uid())
  returning id into v_id;
  select count(*) into v_n from public.appointments a
  where a.status = 'scheduled' and a.starts_at < p_ends_at
    and a.starts_at + make_interval(mins => a.duration_min) > p_starts_at
    and (a.expert_id = p_expert_id or (p_expert_id is null and a.workspace_id = p_workspace_id));
  return jsonb_build_object('id', v_id, 'appointments', v_n);
end $$;

create function public.delete_time_off(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.time_off;
begin
  select * into t from public.time_off where id = p_id;
  if t.id is null or not (
       (t.expert_id is null and internal.has_ws_role(t.workspace_id, internal.manager_roles()))
       or (t.expert_id is not null and internal.can_act_for(t.workspace_id, t.expert_id, 'availability'))) then
    raise exception 'İzin bulunamadı' using errcode = 'no_data_found';
  end if;
  delete from public.time_off where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- B) Tekrarlayan randevu
-- ---------------------------------------------------------------------
alter table public.appointments add column series_id uuid;
create index appointments_series_idx on public.appointments (series_id, starts_at) where series_id is not null;

-- Her hafta için book_appointment çağrılır (yetki, süre, çakışma, oda aynı kurallarla).
-- p_dry_run: hiçbir şey yazılmaz, yalnız hangi haftaların olacağı döner.
-- Dolu haftalar atlanır; diğerleri verilir. Saat, uzmanın saat diliminde sabit kalır.
create function public.book_series(p_workspace_id uuid, p_client_id uuid, p_first timestamptz,
                                   p_duration integer, p_every_weeks integer, p_count integer,
                                   p_expert_id uuid default null, p_mode text default 'online',
                                   p_room_id uuid default null, p_onsite boolean default null,
                                   p_note text default '', p_dry_run boolean default false)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_expert uuid := coalesce(p_expert_id, auth.uid());
  v_tz text;
  v_local timestamp;
  v_max integer;
  v_series uuid := gen_random_uuid();
  v_start timestamptz;
  v_id uuid;
  v_items jsonb := '[]';
  v_ok integer := 0;
begin
  v_max := least(52, greatest(1, (internal.ws_setting(p_workspace_id, 'calendar.series_max', '12', v_expert))::text::integer));
  if p_every_weeks is null or p_every_weeks not between 1 and 4 then
    raise exception 'Tekrar aralığı 1–4 hafta olmalı' using errcode = 'check_violation';
  end if;
  if p_count is null or p_count < 2 or p_count > v_max then
    raise exception 'Tekrar sayısı 2 ile % arasında olmalı', v_max using errcode = 'check_violation';
  end if;
  select coalesce(nullif(p.timezone, ''), 'Europe/Istanbul') into v_tz from public.profiles p where p.id = v_expert;
  v_local := p_first at time zone coalesce(v_tz, 'Europe/Istanbul');
  for i in 0 .. p_count - 1 loop
    v_start := (v_local + make_interval(days => 7 * p_every_weeks * i)) at time zone coalesce(v_tz, 'Europe/Istanbul');
    begin
      v_id := public.book_appointment(p_workspace_id, p_client_id, v_start, p_duration, p_note,
                                      v_expert, p_mode, p_room_id, p_onsite);
      if p_dry_run then
        raise exception 'dry_ok' using errcode = 'IM001';
      end if;
      update public.appointments set series_id = v_series where id = v_id;
      v_ok := v_ok + 1;
      v_items := v_items || jsonb_build_object('n', i + 1, 'starts_at', v_start, 'ok', true, 'id', v_id);
    exception
      when sqlstate 'IM001' then
        v_ok := v_ok + 1;
        v_items := v_items || jsonb_build_object('n', i + 1, 'starts_at', v_start, 'ok', true);
      when insufficient_privilege then
        raise;
      when others then
        v_items := v_items || jsonb_build_object('n', i + 1, 'starts_at', v_start, 'ok', false, 'reason', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('series_id', case when p_dry_run or v_ok = 0 then null else v_series end,
                            'booked', v_ok, 'items', v_items);
end $$;

-- Serinin bu tarihten sonraki planlı randevularını iptal eder (her biri kendi yetki denetimiyle).
create function public.cancel_series(p_series_id uuid, p_from timestamptz default now(), p_note text default '')
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
  v_n integer := 0;
begin
  for v in select a.id from public.appointments a
           where a.series_id = p_series_id and a.status = 'scheduled' and a.starts_at >= p_from
           order by a.starts_at loop
    perform public.cancel_appointment(v, p_note);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- ---------------------------------------------------------------------
-- C) Takvim bağlantısı (ICS, tek yönlü)
-- ---------------------------------------------------------------------
create table public.calendar_feeds (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  token_hash   bytea not null unique,
  created_at   timestamptz not null default now(),
  revoked_at   timestamptz
);
create unique index calendar_feeds_active_idx on public.calendar_feeds (user_id, workspace_id) where revoked_at is null;
alter table public.calendar_feeds enable row level security;
grant all on public.calendar_feeds to service_role;

create function internal.feed_hash(p_token text) returns bytea
language sql immutable set search_path = '' as $$ select pg_catalog.sha256(convert_to(p_token, 'UTF8')) $$;

-- Yeni bağlantı (eskisi geçersiz olur). Anahtar yalnız bu yanıtta görünür.
create function public.create_calendar_feed(p_workspace_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not internal.has_ws_role(p_workspace_id, internal.staff_roles()) then
    raise exception 'Yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  update public.calendar_feeds set revoked_at = now()
  where user_id = auth.uid() and workspace_id = p_workspace_id and revoked_at is null;
  insert into public.calendar_feeds (user_id, workspace_id, token_hash)
  values (auth.uid(), p_workspace_id, internal.feed_hash(v_token));
  return v_token;
end $$;

create function public.revoke_calendar_feed(p_workspace_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.calendar_feeds set revoked_at = now()
  where user_id = auth.uid() and workspace_id = p_workspace_id and revoked_at is null;
$$;

create function public.my_calendar_feed(p_workspace_id uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select created_at from public.calendar_feeds
  where user_id = auth.uid() and workspace_id = p_workspace_id and revoked_at is null;
$$;

-- Takvim uygulamasının çektiği veri (oturumsuz; anahtar 256 bit). Danışan adı yok.
create function public.calendar_feed(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  f public.calendar_feeds;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into f from public.calendar_feeds
  where token_hash = internal.feed_hash(p_token) and revoked_at is null;
  if f.id is null or not internal.is_member_as(f.workspace_id, f.user_id, internal.staff_roles()) then
    return null;
  end if;
  return jsonb_build_object(
    'name', (select w.name from public.workspaces w where w.id = f.workspace_id),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', a.id, 'starts_at', a.starts_at, 'minutes', a.duration_min, 'mode', a.mode,
               'room', r.name, 'updated_at', a.updated_at) order by a.starts_at)
      from public.appointments a
      left join public.rooms r on r.id = a.room_id
      where a.expert_id = f.user_id and a.workspace_id = f.workspace_id
        and a.status in ('scheduled', 'completed')
        and a.starts_at between now() - interval '30 days' and now() + interval '180 days'), '[]'),
    'off', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'starts_at', t.starts_at, 'ends_at', t.ends_at))
      from public.time_off t
      where t.workspace_id = f.workspace_id and (t.expert_id = f.user_id or t.expert_id is null)
        and t.ends_at > now() - interval '30 days' and t.starts_at < now() + interval '180 days'), '[]'));
end $$;

-- ---------------------------------------------------------------------
-- D) WhatsApp hatırlatma metni
-- ---------------------------------------------------------------------
alter table public.appointments
  add column reminded_at timestamptz,
  add column reminded_by uuid references public.profiles (id) on delete set null;

-- Telefon ve hazır metin; "hatırlatıldı" işareti konur. Mesajı kişi kendisi gönderir.
create function public.appointment_reminder(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a public.appointments;
  v_phone text;
  v_tz text;
  v_local timestamp;
  v_text text;
  v_months text[] := '{Ocak,Şubat,Mart,Nisan,Mayıs,Haziran,Temmuz,Ağustos,Eylül,Ekim,Kasım,Aralık}';
  v_days text[] := '{Pazartesi,Salı,Çarşamba,Perşembe,Cuma,Cumartesi,Pazar}';
begin
  select * into a from public.appointments where id = p_id;
  if a.id is null or a.status <> 'scheduled' or not (
       (a.expert_id = auth.uid() and internal.has_ws_role(a.workspace_id, internal.staff_roles()))
       or internal.can_see_phone(a.workspace_id, a.expert_id)) then
    raise exception 'Randevu bulunamadı' using errcode = 'no_data_found';
  end if;
  select cc.phone into v_phone from public.client_contacts cc
  where cc.workspace_id = a.workspace_id and cc.client_id = a.client_id;
  if v_phone is null then
    raise exception 'Danışanın telefonu kayıtlı değil' using errcode = 'no_data_found';
  end if;
  select coalesce(nullif(p.timezone, ''), 'Europe/Istanbul') into v_tz from public.profiles p where p.id = a.expert_id;
  v_local := a.starts_at at time zone coalesce(v_tz, 'Europe/Istanbul');
  v_text := (internal.ws_setting(a.workspace_id, 'calendar.reminder_template',
               to_jsonb('Merhaba {ad}, {klinik} randevunuzu hatırlatırız: {gun}, saat {saat}. Görüşmek üzere.'::text),
               a.expert_id)) #>> '{}';
  v_text := replace(v_text, '{ad}', coalesce(split_part((select display_name from public.profiles where id = a.client_id), ' ', 1), ''));
  v_text := replace(v_text, '{klinik}', coalesce((select name from public.workspaces where id = a.workspace_id), ''));
  v_text := replace(v_text, '{gun}', extract(day from v_local)::int || ' ' || v_months[extract(month from v_local)::int]
                                     || ' ' || v_days[extract(isodow from v_local)::int]);
  v_text := replace(v_text, '{saat}', to_char(v_local, 'HH24:MI'));
  update public.appointments set reminded_at = now(), reminded_by = auth.uid() where id = a.id;
  return jsonb_build_object('phone', v_phone, 'text', left(v_text, 1000));
end $$;

-- ---------------------------------------------------------------------
-- E) Ödeme işareti
-- ---------------------------------------------------------------------
-- Sekreterin "ödemeler" yetkisi varsayılan kapalı; diğerleri varsayılan açık.
create or replace function internal.secretary_perm_keys() returns text[]
language sql immutable as $$ select '{cancel,requests,clients,phone,intake,availability,payments}'::text[] $$;

create function internal.secretary_perm_default(p_perm text) returns boolean
language sql immutable as $$ select p_perm <> 'payments' $$;

create or replace function internal.secretary_ws_can(p_ws uuid, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.has_ws_role(p_ws, '{secretary}') and exists (
    select 1 from public.secretary_scopes s
    where s.workspace_id = p_ws and s.secretary_id = (select auth.uid()) and s.confidentiality_at is not null
      and (p_perm = 'book' or coalesce((s.perms ->> p_perm)::boolean, internal.secretary_perm_default(p_perm))));
$$;

create or replace function internal.secretary_can(p_ws uuid, p_expert uuid, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.secretary_covers(p_ws, p_expert)
     and internal.secretary_ws_can(p_ws, p_perm)
     and (p_perm = 'book' or coalesce((
           select (l.perms ->> p_perm)::boolean from public.expert_secretary_limits l
           where l.workspace_id = p_ws and l.expert_id = p_expert), true));
$$;

create table public.appointment_payments (
  appointment_id uuid primary key references public.appointments (id) on delete cascade,
  workspace_id   uuid not null references public.workspaces (id) on delete cascade,
  expert_id      uuid not null references public.profiles (id) on delete cascade,
  price_kurus    bigint not null check (price_kurus between 0 and 100000000),
  status         text not null check (status in ('pending', 'paid')),
  method         text check (method in ('cash', 'transfer', 'card', 'link', 'other')),
  paid_at        timestamptz,
  updated_by     uuid references public.profiles (id) on delete set null,
  updated_at     timestamptz not null default now()
);
create index appointment_payments_ws_idx on public.appointment_payments (workspace_id, expert_id);
alter table public.appointment_payments enable row level security;
create policy staff_read on public.appointment_payments for select to authenticated
  using (expert_id = (select auth.uid())
         or workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[])
         or internal.secretary_can(workspace_id, expert_id, 'payments'));
grant select on public.appointment_payments to authenticated;
grant all on public.appointment_payments to service_role;
create trigger appointment_payments_audit after insert or update or delete on public.appointment_payments
  for each row execute function internal.audit();

-- p_status: 'none' (kaydı sil), 'pending', 'paid'. Tutar kuruş cinsinden.
create function public.set_appointment_payment(p_id uuid, p_status text, p_price_kurus bigint default null,
                                               p_method text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.appointments;
begin
  select * into a from public.appointments where id = p_id;
  if a.id is null or not internal.can_act_for(a.workspace_id, a.expert_id, 'payments') then
    raise exception 'Randevu bulunamadı' using errcode = 'no_data_found';
  end if;
  if not (internal.ws_setting(a.workspace_id, 'payments.tracking_enabled', 'true'))::text::boolean then
    raise exception 'Ödeme takibi kapalı' using errcode = 'check_violation';
  end if;
  if p_status = 'none' then
    delete from public.appointment_payments where appointment_id = p_id;
    return;
  end if;
  if p_status not in ('pending', 'paid') or p_price_kurus is null then
    raise exception 'Geçersiz ödeme bilgisi' using errcode = 'check_violation';
  end if;
  insert into public.appointment_payments (appointment_id, workspace_id, expert_id, price_kurus, status, method,
                                           paid_at, updated_by)
  values (p_id, a.workspace_id, a.expert_id, p_price_kurus, p_status, p_method,
          case when p_status = 'paid' then now() end, auth.uid())
  on conflict (appointment_id) do update
    set price_kurus = excluded.price_kurus, status = excluded.status, method = excluded.method,
        paid_at = case when excluded.status = 'paid'
                       then coalesce(public.appointment_payments.paid_at, now()) end,
        expert_id = excluded.expert_id, updated_by = excluded.updated_by, updated_at = now();
end $$;

-- ---------------------------------------------------------------------
-- G) Danışan devri (raporlardan önce: my_clients buna bakar)
-- ---------------------------------------------------------------------
create table public.client_transfers (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id    uuid not null references public.profiles (id) on delete cascade,
  from_expert  uuid not null references public.profiles (id) on delete cascade,
  to_expert    uuid not null references public.profiles (id) on delete cascade,
  share_notes  boolean not null default false,
  note         text not null default '' check (char_length(note) <= 500),
  created_by   uuid references public.profiles (id) on delete set null,
  -- clock_timestamp: aynı işlemde ileri-geri devir sırası da doğru kalır.
  created_at   timestamptz not null default clock_timestamp(),
  check (from_expert <> to_expert)
);
create index client_transfers_to_idx on public.client_transfers (to_expert, client_id);
create index client_transfers_from_idx on public.client_transfers (from_expert, client_id);
alter table public.client_transfers enable row level security;
create policy party_read on public.client_transfers for select to authenticated
  using (from_expert = (select auth.uid()) or to_expert = (select auth.uid())
         or workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]));
grant select on public.client_transfers to authenticated;
grant all on public.client_transfers to service_role;
create trigger client_transfers_audit after insert or update or delete on public.client_transfers
  for each row execute function internal.audit();

-- Devredilen danışan eski uzmanın listesinden çıkar (geri devredilmedikçe).
create or replace function internal.my_clients() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct c), '{}') from (
    select client_id as c from public.enrollments where expert_id = (select auth.uid())
    union
    select client_id from public.assignments where expert_id = (select auth.uid())
    except
    select t.client_id from public.client_transfers t
    where t.from_expert = (select auth.uid())
      and not exists (select 1 from public.client_transfers b
                      where b.client_id = t.client_id and b.workspace_id = t.workspace_id
                        and b.to_expert = t.from_expert and b.created_at > t.created_at)
  ) x;
$$;

-- Bu danışanın bu uzmandan bana devredildiği kayıt (en son), notlar paylaşıldıysa.
create function internal.notes_shared_with_me(p_ws uuid, p_client uuid, p_from uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.has_ws_role(p_ws, internal.staff_roles()) and exists (
    select 1 from public.client_transfers t
    where t.workspace_id = p_ws and t.client_id = p_client and t.from_expert = p_from
      and t.to_expert = (select auth.uid()) and t.share_notes);
$$;

create function internal.transferred_to_me(p_ws uuid, p_client uuid, p_from uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.has_ws_role(p_ws, internal.staff_roles()) and exists (
    select 1 from public.client_transfers t
    where t.workspace_id = p_ws and t.client_id = p_client and t.from_expert = p_from
      and t.to_expert = (select auth.uid()));
$$;

-- Yeni uzman, devreden uzmanın bu danışanla geçmiş randevularını görür.
create policy transfer_read on public.appointments for select to authenticated
  using (internal.transferred_to_me(workspace_id, client_id, expert_id));

-- Notlar (metin ve ses) yalnız devreden uzman paylaştıysa okunur; yazılamaz.
create policy session_notes_shared_read on public.session_notes for select to authenticated
  using (internal.notes_shared_with_me(workspace_id, client_id, expert_id));
create policy session_note_audio_shared_read on public.session_note_audio for select to authenticated
  using (exists (select 1 from public.session_notes n
                 where n.id = note_id and internal.notes_shared_with_me(n.workspace_id, n.client_id, n.expert_id)));

-- Depoda okuma ayrı: paylaşılan notun sesini yeni uzman dinleyebilir, yükleyip silemez.
create function internal.session_note_object_read_ok(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.session_note_object_ok(p_name) or (internal.mfa_ok() and exists (
    select 1 from public.session_notes n
    where n.id::text = (storage.foldername(p_name))[2]
      and n.expert_id::text = (storage.foldername(p_name))[1]
      and internal.notes_shared_with_me(n.workspace_id, n.client_id, n.expert_id)));
$$;
grant execute on function internal.session_note_object_read_ok(text) to authenticated;
drop policy session_notes_audio_read on storage.objects;
create policy session_notes_audio_read on storage.objects for select to authenticated
  using (bucket_id = 'session-notes' and internal.session_note_object_read_ok(name));

-- Devir: yönetici ya da danışanın uzmanı. p_future: 'move' (gelecek randevular yeni
-- uzmana; dolu olanlar iptal) ya da 'cancel'. Notları yalnız devreden uzman paylaşabilir.
create function public.transfer_client(p_workspace_id uuid, p_client_id uuid, p_from uuid, p_to uuid,
                                       p_future text default 'move', p_share_notes boolean default false,
                                       p_note text default '')
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  a public.appointments;
  v_moved integer := 0;
  v_cancelled integer := 0;
  v_buffer integer;
begin
  if not (internal.has_ws_role(p_workspace_id, internal.manager_roles())
          or (p_from = auth.uid() and internal.is_my_client(p_workspace_id, p_client_id))) then
    raise exception 'Bu danışanı devretme yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  if p_from = p_to or not internal.is_member_as(p_workspace_id, p_to, internal.staff_roles())
     or not internal.is_member_as(p_workspace_id, p_client_id, '{client}') then
    raise exception 'Geçersiz devir' using errcode = 'check_violation';
  end if;
  if coalesce(p_future, '') not in ('move', 'cancel') then
    raise exception 'Geçersiz seçim' using errcode = 'check_violation';
  end if;
  if not (p_from = any (internal.client_experts(p_workspace_id, p_client_id))) then
    raise exception 'Danışan bu uzmanla çalışmıyor' using errcode = 'check_violation';
  end if;
  perform pg_advisory_xact_lock(hashtext('appt:' || p_to::text));
  perform pg_advisory_xact_lock(hashtext('appt:' || p_client_id::text));

  insert into public.client_transfers (workspace_id, client_id, from_expert, to_expert, share_notes, note, created_by)
  values (p_workspace_id, p_client_id, p_from, p_to, p_share_notes and p_from = auth.uid(),
          left(coalesce(p_note, ''), 500), auth.uid())
  returning id into v_id;

  update public.enrollments set expert_id = p_to
  where workspace_id = p_workspace_id and client_id = p_client_id and expert_id = p_from
    and status in ('pending_intake', 'pending_payment', 'active', 'frozen');
  update public.assignments set expert_id = p_to
  where workspace_id = p_workspace_id and client_id = p_client_id and expert_id = p_from and status = 'active';

  v_buffer := (internal.ws_setting(p_workspace_id, 'sessions.expert_buffer_minutes', '10', p_to))::text::integer;
  for a in select * from public.appointments
           where workspace_id = p_workspace_id and client_id = p_client_id and expert_id = p_from
             and status = 'scheduled' and starts_at > now()
           order by starts_at for update loop
    if p_future = 'move'
       and not internal.appointment_conflict(p_to, p_client_id, a.starts_at, a.duration_min, v_buffer, a.id) then
      update public.appointments set expert_id = p_to, updated_at = now() where id = a.id;
      insert into public.appointment_events (appointment_id, workspace_id, actor_id, kind, old_starts_at, new_starts_at, note)
      values (a.id, a.workspace_id, auth.uid(), 'rescheduled', a.starts_at, a.starts_at, 'Danışan başka uzmana devredildi');
      v_moved := v_moved + 1;
    else
      update public.appointments set status = 'cancelled', updated_at = now() where id = a.id;
      insert into public.appointment_events (appointment_id, workspace_id, actor_id, kind, old_starts_at, note)
      values (a.id, a.workspace_id, auth.uid(), 'cancelled', a.starts_at, 'Danışan başka uzmana devredildi');
      v_cancelled := v_cancelled + 1;
    end if;
  end loop;
  update public.appointment_requests set status = 'declined'
  where workspace_id = p_workspace_id and client_id = p_client_id and expert_id = p_from and status = 'pending';

  return jsonb_build_object('id', v_id, 'moved', v_moved, 'cancelled', v_cancelled);
end $$;

-- Devir ekranı: danışanın şimdiki uzmanları ve devredilebilecek personel (ad ve kimlik).
create function public.transfer_options(p_workspace_id uuid, p_client_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not internal.is_my_client(p_workspace_id, p_client_id) then
    raise exception 'Yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  return jsonb_build_object(
    'from', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name) order by p.display_name)
                      from unnest(internal.client_experts(p_workspace_id, p_client_id)) e(id)
                      join public.profiles p on p.id = e.id
                      where internal.is_member_as(p_workspace_id, e.id, internal.staff_roles())
                        and (internal.has_ws_role(p_workspace_id, internal.manager_roles()) or e.id = auth.uid())), '[]'),
    'to', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name) order by p.display_name)
                    from public.workspace_members m join public.profiles p on p.id = m.user_id
                    where m.workspace_id = p_workspace_id and m.status = 'active'
                      and m.role = any (internal.staff_roles())), '[]'));
end $$;

-- Devreden uzman, notlarını paylaşmayı sonradan açıp kapatabilir.
create function public.set_transfer_note_sharing(p_transfer_id uuid, p_share boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.client_transfers set share_notes = coalesce(p_share, false)
  where id = p_transfer_id and from_expert = auth.uid();
  if not found then
    raise exception 'Devir bulunamadı' using errcode = 'no_data_found';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- F) Raporlar
-- ---------------------------------------------------------------------
-- Raporda görülebilecek uzmanlar: yönetici herkesi (ya da seçileni), uzman yalnız kendini.
create function internal.report_experts(p_ws uuid, p_expert uuid) returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
begin
  if internal.has_ws_role(p_ws, internal.manager_roles()) then
    return coalesce((select array_agg(m.user_id) from public.workspace_members m
                     where m.workspace_id = p_ws and m.status = 'active' and m.role = any (internal.staff_roles())
                       and (p_expert is null or m.user_id = p_expert)), '{}');
  elsif internal.has_ws_role(p_ws, internal.staff_roles()) then
    if p_expert is not null and p_expert <> auth.uid() then
      raise exception 'Yalnız kendi raporunu görebilirsin' using errcode = 'insufficient_privilege';
    end if;
    return array[auth.uid()];
  end if;
  raise exception 'Raporlara erişiminiz yok' using errcode = 'insufficient_privilege';
end $$;

create function public.report_summary(p_workspace_id uuid, p_from date, p_to date, p_expert_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_experts uuid[] := internal.report_experts(p_workspace_id, p_expert_id);
  v_tz text;
  v_start timestamptz;
  v_end timestamptz;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 370 then
    raise exception 'Tarih aralığı en çok bir yıl olabilir' using errcode = 'check_violation';
  end if;
  select coalesce(nullif(p.timezone, ''), 'Europe/Istanbul') into v_tz from public.profiles p where p.id = auth.uid();
  v_tz := coalesce(v_tz, 'Europe/Istanbul');
  v_start := p_from::timestamp at time zone v_tz;
  v_end := (p_to + 1)::timestamp at time zone v_tz;
  return jsonb_build_object(
    'from', p_from, 'to', p_to,
    'experts', coalesce((
      with appts as (
        select a.* from public.appointments a
        where a.workspace_id = p_workspace_id and a.expert_id = any (v_experts)
          and a.starts_at >= v_start and a.starts_at < v_end),
      slots as (
        select av.expert_id,
               (d::date + av.start_time) at time zone av.tz s,
               (d::date + av.end_time) at time zone av.tz e
        from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d
        join public.expert_availability av
          on av.workspace_id = p_workspace_id and av.expert_id = any (v_experts)
         and av.weekday = extract(isodow from d)),
      avail as (
        select s2.expert_id, sum(greatest(0,
                 extract(epoch from (s2.e - s2.s)) / 60 - coalesce((
                   select sum(extract(epoch from (least(s2.e, t.ends_at) - greatest(s2.s, t.starts_at))) / 60)
                   from public.time_off t
                   where t.starts_at < s2.e and t.ends_at > s2.s
                     and (t.expert_id = s2.expert_id or (t.expert_id is null and t.workspace_id = p_workspace_id))), 0)))::bigint m
        from slots s2 group by s2.expert_id)
      select jsonb_agg(jsonb_build_object(
               'expert_id', x.id, 'name', p.display_name,
               'available_min', coalesce(av.m, 0),
               'booked_min', coalesce((select sum(duration_min) from appts where expert_id = x.id and status <> 'cancelled'), 0),
               'completed', (select count(*) from appts where expert_id = x.id and status = 'completed'),
               'no_show', (select count(*) from appts where expert_id = x.id and status = 'no_show'),
               'cancelled', (select count(*) from appts where expert_id = x.id and status = 'cancelled'),
               'scheduled', (select count(*) from appts where expert_id = x.id and status = 'scheduled'),
               'clients', (select count(distinct client_id) from appts where expert_id = x.id and status <> 'cancelled'),
               'paid_kurus', coalesce((select sum(pm.price_kurus) from appts ap
                                       join public.appointment_payments pm on pm.appointment_id = ap.id
                                       where ap.expert_id = x.id and pm.status = 'paid'), 0),
               'pending_kurus', coalesce((select sum(pm.price_kurus) from appts ap
                                          join public.appointment_payments pm on pm.appointment_id = ap.id
                                          where ap.expert_id = x.id and pm.status = 'pending'
                                            and ap.status <> 'cancelled'), 0))
             order by p.display_name)
      from unnest(v_experts) x(id)
      join public.profiles p on p.id = x.id
      left join avail av on av.expert_id = x.id), '[]'),
    'weeks', coalesce((
      select jsonb_agg(jsonb_build_object('week', w.wk, 'completed', w.c, 'no_show', w.n, 'cancelled', w.x) order by w.wk)
      from (
        select date_trunc('week', a.starts_at at time zone v_tz)::date wk,
               count(*) filter (where a.status = 'completed') c,
               count(*) filter (where a.status = 'no_show') n,
               count(*) filter (where a.status = 'cancelled') x
        from public.appointments a
        where a.workspace_id = p_workspace_id and a.expert_id = any (v_experts)
          and a.starts_at >= v_start and a.starts_at < v_end
        group by 1) w), '[]'));
end $$;

-- Ölçekte hangi yön iyileşme sayılır (klinik başına; tanımsızsa yalnız ortalamalar gösterilir).
create table public.instrument_outcomes (
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  instrument_id uuid not null references public.instruments (id) on delete cascade,
  better        text not null check (better in ('lower', 'higher')),
  min_change    numeric not null default 0 check (min_change >= 0 and min_change <= 1000),
  updated_at    timestamptz not null default now(),
  primary key (workspace_id, instrument_id)
);
alter table public.instrument_outcomes enable row level security;
create policy staff_read on public.instrument_outcomes for select to authenticated
  using (workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[]));
grant select on public.instrument_outcomes to authenticated;
grant all on public.instrument_outcomes to service_role;

create function public.set_instrument_outcome(p_workspace_id uuid, p_instrument_id uuid, p_better text,
                                              p_min_change numeric default 0)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not internal.has_ws_role(p_workspace_id, internal.manager_roles()) then
    raise exception 'Yalnız yönetici değiştirebilir' using errcode = 'insufficient_privilege';
  end if;
  if p_better is null then
    delete from public.instrument_outcomes where workspace_id = p_workspace_id and instrument_id = p_instrument_id;
    return;
  end if;
  insert into public.instrument_outcomes (workspace_id, instrument_id, better, min_change)
  values (p_workspace_id, p_instrument_id, p_better, coalesce(p_min_change, 0))
  on conflict (workspace_id, instrument_id) do update
    set better = excluded.better, min_change = excluded.min_change, updated_at = now();
end $$;

-- Anonim ölçek eğilimi: aralıkta en az iki kez dolduran danışanların ilk ve son toplam
-- puanı. Danışan sayısı ayardaki eşiğin altındaysa sayılar gizlenir. Kişi bilgisi dönmez.
create function public.scale_report(p_workspace_id uuid, p_from date, p_to date, p_expert_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_experts uuid[] := internal.report_experts(p_workspace_id, p_expert_id);
  v_manager boolean := internal.has_ws_role(p_workspace_id, internal.manager_roles());
  v_clients uuid[];
  v_min integer := greatest(3, (internal.ws_setting(p_workspace_id, 'reports.min_group', '5'))::text::integer);
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 370 then
    raise exception 'Tarih aralığı en çok bir yıl olabilir' using errcode = 'check_violation';
  end if;
  if v_manager and p_expert_id is null then
    v_clients := null; -- tüm danışanlar
  elsif v_manager then
    select coalesce(array_agg(distinct c), '{}') into v_clients from (
      select client_id c from public.enrollments where workspace_id = p_workspace_id and expert_id = p_expert_id
      union select client_id from public.assignments where workspace_id = p_workspace_id and expert_id = p_expert_id
      union select client_id from public.appointments where workspace_id = p_workspace_id and expert_id = p_expert_id) t;
  else
    v_clients := internal.my_clients();
  end if;
  return jsonb_build_object('min_group', v_min, 'instruments', coalesce((
    with r as (
      select ar.instrument_id, ar.client_id, (ar.scores ->> 'total')::numeric total, ar.submitted_at
      from public.assessment_responses ar
      where ar.workspace_id = p_workspace_id and ar.shared and not ar.expert_only
        and ar.submitted_at >= p_from::timestamptz and ar.submitted_at < (p_to + 1)::timestamptz
        and jsonb_typeof(ar.scores -> 'total') = 'number'
        and (v_clients is null or ar.client_id = any (v_clients))),
    pairs as (
      select instrument_id, client_id,
             (array_agg(total order by submitted_at))[1] first_v,
             (array_agg(total order by submitted_at desc))[1] last_v
      from r group by instrument_id, client_id having count(*) >= 2),
    agg as (
      select pr.instrument_id, count(*) n, avg(first_v) f, avg(last_v) l,
             count(*) filter (where o.better = 'lower' and first_v - last_v >= greatest(o.min_change, 0.0001)
                                 or o.better = 'higher' and last_v - first_v >= greatest(o.min_change, 0.0001)) better_n,
             count(*) filter (where o.better = 'lower' and last_v - first_v >= greatest(o.min_change, 0.0001)
                                 or o.better = 'higher' and first_v - last_v >= greatest(o.min_change, 0.0001)) worse_n,
             max(o.better) dir
      from pairs pr
      left join public.instrument_outcomes o on o.workspace_id = p_workspace_id and o.instrument_id = pr.instrument_id
      group by pr.instrument_id)
    select jsonb_agg(case when g.n < v_min
             then jsonb_build_object('instrument_id', g.instrument_id, 'name', i.name, 'hidden', true)
             else jsonb_build_object('instrument_id', g.instrument_id, 'name', i.name, 'hidden', false,
                    'clients', g.n, 'first_avg', round(g.f, 1), 'last_avg', round(g.l, 1), 'better', g.dir,
                    'improved', case when g.dir is not null then g.better_n end,
                    'worsened', case when g.dir is not null then g.worse_n end) end
           order by i.name)
    from agg g join public.instruments i on i.id = g.instrument_id), '[]'));
end $$;

-- ---------------------------------------------------------------------
-- Yetkiler
-- ---------------------------------------------------------------------
revoke all on function
  public.save_time_off(uuid, uuid, timestamptz, timestamptz, text), public.delete_time_off(uuid),
  public.book_series(uuid, uuid, timestamptz, integer, integer, integer, uuid, text, uuid, boolean, text, boolean),
  public.cancel_series(uuid, timestamptz, text),
  public.create_calendar_feed(uuid), public.revoke_calendar_feed(uuid), public.my_calendar_feed(uuid),
  public.calendar_feed(text), public.appointment_reminder(uuid),
  public.set_appointment_payment(uuid, text, bigint, text),
  public.transfer_client(uuid, uuid, uuid, uuid, text, boolean, text),
  public.set_transfer_note_sharing(uuid, boolean), public.transfer_options(uuid, uuid),
  public.report_summary(uuid, date, date, uuid), public.scale_report(uuid, date, date, uuid),
  public.set_instrument_outcome(uuid, uuid, text, numeric)
from public, anon;
grant execute on function
  public.save_time_off(uuid, uuid, timestamptz, timestamptz, text), public.delete_time_off(uuid),
  public.book_series(uuid, uuid, timestamptz, integer, integer, integer, uuid, text, uuid, boolean, text, boolean),
  public.cancel_series(uuid, timestamptz, text),
  public.create_calendar_feed(uuid), public.revoke_calendar_feed(uuid), public.my_calendar_feed(uuid),
  public.appointment_reminder(uuid),
  public.set_appointment_payment(uuid, text, bigint, text),
  public.transfer_client(uuid, uuid, uuid, uuid, text, boolean, text),
  public.set_transfer_note_sharing(uuid, boolean), public.transfer_options(uuid, uuid),
  public.report_summary(uuid, date, date, uuid), public.scale_report(uuid, date, date, uuid),
  public.set_instrument_outcome(uuid, uuid, text, numeric)
to authenticated, service_role;
-- Takvim uygulaması oturumsuz çeker (edge function üzerinden).
grant execute on function public.calendar_feed(text) to anon, service_role;

revoke all on function internal.on_time_off(uuid, timestamptz, timestamptz), internal.feed_hash(text),
  internal.secretary_perm_default(text), internal.notes_shared_with_me(uuid, uuid, uuid),
  internal.transferred_to_me(uuid, uuid, uuid), internal.report_experts(uuid, uuid) from public;
grant execute on function internal.on_time_off(uuid, timestamptz, timestamptz), internal.feed_hash(text),
  internal.secretary_perm_default(text), internal.notes_shared_with_me(uuid, uuid, uuid),
  internal.transferred_to_me(uuid, uuid, uuid), internal.report_experts(uuid, uuid)
to authenticated, service_role;
grant execute on function internal.feed_hash(text) to anon;
