-- =====================================================================
-- İlk görüşme öncesi bilgi formu + danışanın randevu istemesi
--
-- 1) "Yalnız danışanın uzmanı görür" formlar (instruments.expert_only):
--    yanıt kaydedilirken bayrak yanıta yazılır ve donar. Bu yanıtları kurum
--    yöneticisi de okuyamaz; yalnız danışanla çalışan uzman (my_clients).
--    Kopyalanan form bayrağı korur. Diğer ölçeklerin kuralı değişmez.
-- 2) Örnek "Danışan Öyküsü Formu" platform kütüphanesine konur
--    (internal.ensure_intake_form). Puansız bir formdur; klinik kopyalayıp değiştirir.
-- 3) İlk randevu (bu danışanın bu uzmanla iptal edilmemiş başka randevusu yok)
--    oluşunca: intake.mode = 'auto' ise uzmanın listesindeki formlar aynı işlemde
--    atanır; 'ask' ise panel / uygulama intake_prompt ile pencereyi açar.
--    Atama assignments.appointment_id ile randevuya bağlanır ("Bekliyor / Geldi").
-- 4) Randevu isteği ayrı tabloda (appointment_requests): kabul edilene kadar
--    randevu sayılmaz, böylece hatırlatma, görüşme, "ilk randevu" ve doluluk
--    sorguları etkilenmez. Bekleyen istek saati tutar (çakışma denetimi sayar);
--    süresi dolan istek sorguda yok sayılır (zamanlanmış iş yok).
--    Kim istedi (danışan / uzman) ise karşı taraf yanıtlar. Uzmanın "başka
--    saat öner"i, danışanın isteğini kapatıp danışana yeni bir istek açar.
-- Sunucu bildirimi yok: istek, uygulama ya da panel açılınca tek sorguyla görünür.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Yalnız uzmanın gördüğü formlar
-- ---------------------------------------------------------------------
alter table public.instruments add column expert_only boolean not null default false;
comment on column public.instruments.expert_only is
  'Yanıtları yalnız danışanın kendi uzmanı okur (kurum yöneticisi dahil başka kimse okuyamaz).';

-- Kopya (source_version_id dolu) kaynağın bayrağını alır.
create function internal.instrument_copy_flags() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.source_version_id is not null and not new.expert_only then
    select i.expert_only into new.expert_only
    from public.instrument_versions v join public.instruments i on i.id = v.instrument_id
    where v.id = new.source_version_id;
    new.expert_only := coalesce(new.expert_only, false);
  end if;
  return new;
end $$;
create trigger instruments_copy_flags before insert on public.instruments
  for each row execute function internal.instrument_copy_flags();

alter table public.assessment_responses add column expert_only boolean not null default false;

create function internal.response_expert_only() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select i.expert_only into new.expert_only from public.instruments i where i.id = new.instrument_id;
  new.expert_only := coalesce(new.expert_only, false);
  return new;
end $$;
create trigger assessment_responses_expert_only before insert on public.assessment_responses
  for each row execute function internal.response_expert_only();

drop policy staff_read on public.assessment_responses;
create policy staff_read on public.assessment_responses for select to authenticated
  using (
    shared and (
      (not expert_only and workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]))
      or (client_id = any ((select internal.my_clients())::uuid[])
          and workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[]))));

-- ---------------------------------------------------------------------
-- 2) Örnek form (platform kütüphanesi). Platform alanı yoksa bir şey yapmaz.
-- ---------------------------------------------------------------------
create function internal.ensure_intake_form() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_ws uuid := (select id from public.workspaces where kind = 'platform');
  v_inst uuid;
  v_ver uuid;
begin
  if v_ws is null then return null; end if;
  select id into v_inst from public.instruments where workspace_id = v_ws and code = 'danisan_oykusu';
  if v_inst is not null then
    return (select id from public.instrument_versions where instrument_id = v_inst and status = 'published'
            order by version desc limit 1);
  end if;
  insert into public.instruments (workspace_id, code, name, description, visibility, purpose,
                                  exercise_settings, expert_only)
  values (v_ws, 'danisan_oykusu', 'Danışan Öyküsü Formu',
          'İlk görüşmeden önce danışanı tanımak için kısa bilgi formu. Yanıtları yalnız danışanın uzmanı görür.',
          'library', 'exercise', '{"reminder":{"mode":"none"},"shareWithExpert":true}', true)
  returning id into v_inst;
  insert into public.instrument_versions (instrument_id, version, definition)
  values (v_inst, 1, $json${
    "instructions": "Bu form ilk görüşmene hazırlık için. Yanıtların yalnız uzmanına gider. Soruların çoğu isteğe bağlı; istemediğin soruyu boş bırakabilirsin. Kendini şu an güvende hissetmiyorsan 112'yi ara.",
    "items": [
      {"id": "reason", "section": "Seni buraya getiren ne?", "type": "text", "multiline": true, "required": true,
       "text": "Destek almak istemenin nedeni ne? Kısaca anlatır mısın?"},
      {"id": "since", "type": "single_choice", "required": false, "text": "Bu durum ne zamandır sürüyor?",
       "options": [{"value": 1, "label": "Son bir ay içinde"}, {"value": 2, "label": "1–6 ay"},
                   {"value": 3, "label": "6 ay – 1 yıl"}, {"value": 4, "label": "1 yıldan uzun"}]},
      {"id": "expect", "type": "text", "multiline": true, "required": false,
       "text": "Görüşmelerden beklentin ne? Neyin değişmesini istersin?"},
      {"id": "prev_support", "section": "Önceki destek ve sağlık", "type": "single_choice", "required": false,
       "text": "Daha önce psikolojik destek aldın mı?",
       "options": [{"value": 1, "label": "Evet"}, {"value": 0, "label": "Hayır"}, {"value": 9, "label": "Söylemek istemem"}]},
      {"id": "prev_detail", "type": "text", "multiline": true, "required": false,
       "text": "Aldıysan ne zaman ve nasıl bir destekti?"},
      {"id": "meds", "type": "text", "multiline": true, "required": false,
       "text": "Düzenli kullandığın ilaçlar var mı? Varsa yazabilirsin."},
      {"id": "health", "type": "text", "multiline": true, "required": false,
       "text": "Uzmanının bilmesini istediğin bir sağlık durumun var mı?"},
      {"id": "sleep", "section": "Günlük yaşam", "type": "single_choice", "required": false,
       "text": "Son zamanlarda uykun nasıl?",
       "options": [{"value": 1, "label": "İyi"}, {"value": 2, "label": "Biraz bozuk"}, {"value": 3, "label": "Çok bozuk"}]},
      {"id": "work", "type": "single_choice", "required": false, "text": "Şu sıralar en çok neyle meşgulsün?",
       "options": [{"value": 1, "label": "Çalışıyorum"}, {"value": 2, "label": "Okuyorum"}, {"value": 3, "label": "İş arıyorum"},
                   {"value": 4, "label": "Evdeyim / diğer"}, {"value": 9, "label": "Söylemek istemem"}]},
      {"id": "daily", "type": "text", "multiline": true, "required": false,
       "text": "Gün içinde seni en çok ne zorluyor?"},
      {"id": "living", "section": "Aile ve destek", "type": "single_choice", "required": false,
       "text": "Kiminle yaşıyorsun?",
       "options": [{"value": 1, "label": "Yalnız"}, {"value": 2, "label": "Ailemle"}, {"value": 3, "label": "Eşim / partnerimle"},
                   {"value": 4, "label": "Arkadaşlarımla"}, {"value": 5, "label": "Diğer"}, {"value": 9, "label": "Söylemek istemem"}]},
      {"id": "support", "type": "text", "multiline": true, "required": false,
       "text": "Zor zamanlarda kime güvenebilirsin?"},
      {"id": "emer_name", "section": "Acil durumda aranacak kişi", "type": "text", "required": false,
       "text": "Adı ve sana yakınlığı (ör. annem, arkadaşım)"},
      {"id": "emer_phone", "type": "text", "required": false, "text": "Telefon numarası"}
    ]
  }$json$::jsonb)
  returning id into v_ver;
  update public.instrument_versions set status = 'published', published_at = now() where id = v_ver;
  return v_ver;
end $$;
select internal.ensure_intake_form();

-- ---------------------------------------------------------------------
-- 3) İlk randevuda form
-- ---------------------------------------------------------------------
alter table public.assignments
  add column appointment_id uuid references public.appointments (id) on delete set null;
create index assignments_appointment_idx on public.assignments (appointment_id) where appointment_id is not null;

-- Uzmanın "hep gönderilecekler" listesi. Satır yoksa platformun örnek formu.
create table public.intake_lists (
  workspace_id   uuid not null references public.workspaces (id) on delete cascade,
  expert_id      uuid not null references public.profiles (id) on delete cascade,
  instrument_ids uuid[] not null default '{}' check (cardinality(instrument_ids) <= 10),
  updated_at     timestamptz not null default now(),
  primary key (workspace_id, expert_id)
);
alter table public.intake_lists enable row level security;
create policy own_read on public.intake_lists for select to authenticated
  using (expert_id = (select auth.uid()));
grant select on public.intake_lists to authenticated;
grant all on public.intake_lists to service_role;

-- Formun alanda kullanılabilir en son yayınlanmış sürümü.
create function internal.latest_usable_version(p_instrument uuid, p_ws uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select v.id from public.instrument_versions v join public.instruments i on i.id = v.instrument_id
  where v.instrument_id = p_instrument and v.status = 'published' and i.archived_at is null
    and (i.workspace_id = p_ws or i.visibility = 'library')
  order by v.version desc limit 1;
$$;

-- Uzmanın listesi (ad ve sürümle). Liste hiç kaydedilmediyse örnek form.
create function public.intake_items(p_workspace_id uuid, p_expert_id uuid default null)
returns table (instrument_id uuid, version_id uuid, name text, purpose public.instrument_purpose)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_expert uuid := coalesce(p_expert_id, auth.uid());
  v_ids uuid[];
begin
  if not (v_expert = auth.uid() and internal.has_ws_role(p_workspace_id, internal.staff_roles())
          or internal.has_ws_role(p_workspace_id, internal.manager_roles())) then
    raise exception 'Yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  select l.instrument_ids into v_ids from public.intake_lists l
  where l.workspace_id = p_workspace_id and l.expert_id = v_expert;
  if not found then
    v_ids := array(select i.id from public.instruments i join public.workspaces w on w.id = i.workspace_id
                   where w.kind = 'platform' and i.code = 'danisan_oykusu');
  end if;
  return query
    select i.id, internal.latest_usable_version(i.id, p_workspace_id), i.name, i.purpose
    from unnest(v_ids) with ordinality u(id, n) join public.instruments i on i.id = u.id
    where internal.latest_usable_version(i.id, p_workspace_id) is not null
    order by u.n;
end $$;

create function public.set_my_intake_items(p_workspace_id uuid, p_instrument_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not internal.has_ws_role(p_workspace_id, internal.staff_roles()) then
    raise exception 'Yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from unnest(coalesce(p_instrument_ids, '{}')) x
             where internal.latest_usable_version(x, p_workspace_id) is null) then
    raise exception 'Listede kullanılamayan bir form var' using errcode = 'check_violation';
  end if;
  insert into public.intake_lists (workspace_id, expert_id, instrument_ids)
  values (p_workspace_id, auth.uid(), array(select distinct on (x) x from unnest(coalesce(p_instrument_ids, '{}')) x))
  on conflict (workspace_id, expert_id)
    do update set instrument_ids = excluded.instrument_ids, updated_at = now();
end $$;

-- Bu danışanın bu uzmanla iptal edilmemiş başka randevusu var mı?
create function internal.is_first_appointment(a public.appointments) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.appointments o
    where o.expert_id = a.expert_id and o.client_id = a.client_id and o.workspace_id = a.workspace_id
      and o.id <> a.id and o.status <> 'cancelled');
$$;

-- Formları atar; aynı formun bekleyen ataması varsa ikinci kez açmaz. Atanan sayıyı döndürür.
create function internal.assign_intake(a public.appointments, p_versions uuid[], p_actor uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
  n integer := 0;
begin
  foreach v in array coalesce(p_versions, '{}') loop
    if not internal.instrument_usable_in(v, a.workspace_id) then
      raise exception 'Bu form bu klinikte kullanılamaz' using errcode = 'check_violation';
    end if;
    if exists (select 1 from public.assignments x
               where x.client_id = a.client_id and x.workspace_id = a.workspace_id
                 and x.status = 'active' and x.instrument_version_id = v
                 and not exists (select 1 from public.assessment_responses r where r.assignment_id = x.id)) then
      continue;
    end if;
    insert into public.assignments (workspace_id, client_id, expert_id, instrument_version_id, created_by,
                                    appointment_id, note)
    values (a.workspace_id, a.client_id, a.expert_id, v, p_actor, a.id, 'Görüşmeden önce doldur');
    n := n + 1;
  end loop;
  return n;
end $$;

-- Randevu oluşunca: "kendiliğinden gönder" seçiliyse ilk randevuda listeyi ata.
create function internal.appointment_auto_intake() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'scheduled'
     and internal.ws_setting(new.workspace_id, 'intake.mode', '"ask"', new.expert_id) #>> '{}' = 'auto'
     and internal.is_first_appointment(new) then
    perform internal.assign_intake(new,
      array(select version_id from public.intake_items_for(new.workspace_id, new.expert_id)), new.created_by);
  end if;
  return new;
end $$;

-- Yetki denetimsiz iç liste (tetikleyici ve intake_prompt için).
create function public.intake_items_for(p_workspace_id uuid, p_expert_id uuid)
returns table (instrument_id uuid, version_id uuid, name text, purpose public.instrument_purpose)
language sql stable security definer set search_path = '' as $$
  with ids as (
    select coalesce(
      (select l.instrument_ids from public.intake_lists l
       where l.workspace_id = p_workspace_id and l.expert_id = p_expert_id),
      array(select i.id from public.instruments i join public.workspaces w on w.id = i.workspace_id
            where w.kind = 'platform' and i.code = 'danisan_oykusu')) a)
  select i.id, internal.latest_usable_version(i.id, p_workspace_id), i.name, i.purpose
  from ids, unnest(ids.a) with ordinality u(id, n) join public.instruments i on i.id = u.id
  where internal.latest_usable_version(i.id, p_workspace_id) is not null
  order by u.n;
$$;
revoke all on function public.intake_items_for(uuid, uuid) from public, anon, authenticated;

create trigger appointments_auto_intake after insert on public.appointments
  for each row execute function internal.appointment_auto_intake();

-- Panel / uygulama: randevu verildikten (ya da istek onaylandıktan) sonra pencere açılsın mı?
create function public.intake_prompt(p_appointment_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  a public.appointments;
  v_mode text;
begin
  select * into a from public.appointments where id = p_appointment_id;
  if a.id is null or not (a.expert_id = auth.uid() or internal.has_ws_role(a.workspace_id, internal.manager_roles())) then
    raise exception 'Randevu bulunamadı' using errcode = 'no_data_found';
  end if;
  v_mode := internal.ws_setting(a.workspace_id, 'intake.mode', '"ask"', a.expert_id) #>> '{}';
  return jsonb_build_object(
    'show', v_mode = 'ask' and a.status = 'scheduled' and internal.is_first_appointment(a)
            and not exists (select 1 from public.assignments x where x.appointment_id = a.id),
    'mode', v_mode,
    'items', coalesce((select jsonb_agg(jsonb_build_object('instrumentId', t.instrument_id, 'versionId', t.version_id,
                                                          'name', t.name, 'purpose', t.purpose))
                       from public.intake_items_for(a.workspace_id, a.expert_id) t), '[]'));
end $$;

create function public.send_intake(p_appointment_id uuid, p_version_ids uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  a public.appointments;
begin
  select * into a from public.appointments where id = p_appointment_id for update;
  if a.id is null or not (a.expert_id = auth.uid() or internal.has_ws_role(a.workspace_id, internal.manager_roles())) then
    raise exception 'Randevu bulunamadı' using errcode = 'no_data_found';
  end if;
  if a.status <> 'scheduled' then
    raise exception 'Bu randevu için form gönderilemez' using errcode = 'check_violation';
  end if;
  if cardinality(coalesce(p_version_ids, '{}')) > 10 then
    raise exception 'En fazla 10 form gönderilebilir' using errcode = 'check_violation';
  end if;
  return internal.assign_intake(a, p_version_ids, auth.uid());
end $$;

-- Görüşme öncesi form bir kez doldurulur: ilk yanıtla atama tamamlanır
-- (danışanın listelerinden düşer, uzman kartında "Dolduruldu" görünür).
create function internal.intake_done() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.assignments set status = 'completed'
  where id = new.assignment_id and appointment_id is not null and status = 'active';
  return new;
end $$;
create trigger assessment_responses_intake_done after insert on public.assessment_responses
  for each row when (new.assignment_id is not null) execute function internal.intake_done();

-- ---------------------------------------------------------------------
-- 4) Randevu istekleri
-- ---------------------------------------------------------------------
create table public.appointment_requests (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.workspaces (id) on delete cascade,
  expert_id      uuid not null references public.profiles (id) on delete cascade,
  client_id      uuid not null references public.profiles (id) on delete cascade,
  starts_at      timestamptz not null,
  duration_min   integer not null check (duration_min between 10 and 180),
  requested_by   text not null check (requested_by in ('client', 'expert')),
  note           text not null default '' check (char_length(note) <= 1000),
  status         text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'withdrawn')),
  expires_at     timestamptz not null,
  reply_note     text not null default '' check (char_length(reply_note) <= 1000),
  replaces_id    uuid references public.appointment_requests (id) on delete set null,
  appointment_id uuid references public.appointments (id) on delete set null,
  created_at     timestamptz not null default now(),
  decided_at     timestamptz
);
create index appointment_requests_expert_idx on public.appointment_requests (expert_id, status, starts_at);
create index appointment_requests_client_idx on public.appointment_requests (client_id, status, starts_at);
alter table public.appointment_requests enable row level security;
create policy participant_read on public.appointment_requests for select to authenticated
  using (client_id = (select auth.uid()) or expert_id = (select auth.uid())
         or workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]));
grant select on public.appointment_requests to authenticated;
grant all on public.appointment_requests to service_role;

-- Çakışma: randevulara ek olarak bekleyen ve süresi dolmamış istekler de saati tutar.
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
  );
$$;

-- Danışan bu uzmanın danışanı mı (kayıt, atama ya da randevu)?
create function internal.is_my_expert(p_ws uuid, p_expert uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.my_experts() m where m.workspace_id = p_ws and m.expert_id = p_expert);
$$;

-- Boş saatler: danışan, bağlı olduğu uzmanın saatlerini de görebilir (ilk randevu için).
create or replace function public.available_slots(p_expert_id uuid, p_workspace_id uuid, p_duration integer,
                                                  p_from date default current_date, p_days integer default 14,
                                                  p_except uuid default null, p_any boolean default false)
returns setof timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare
  v_buffer integer := (internal.ws_setting(p_workspace_id, 'sessions.expert_buffer_minutes', '10', p_expert_id))::text::integer;
  v_notice integer := (internal.ws_setting(p_workspace_id, 'sessions.client_change_min_hours', '0'))::text::integer;
  v_is_client boolean;
  v_tz text := coalesce((select tz from public.expert_availability where expert_id = p_expert_id
                         and workspace_id = p_workspace_id limit 1), 'Europe/Istanbul');
  v_qs time := (internal.ws_setting(p_workspace_id, 'notifications.quiet_end', '"08:00"') #>> '{}')::time;
  v_qe time := (internal.ws_setting(p_workspace_id, 'notifications.quiet_start', '"22:00"') #>> '{}')::time;
  v_earliest timestamptz;
  d date;
  r record;
  t timestamptz;
begin
  v_is_client := internal.is_member_as(p_workspace_id, auth.uid(), '{client}')
                 and not internal.has_ws_role(p_workspace_id, internal.staff_roles());
  if not (internal.has_ws_role(p_workspace_id, internal.staff_roles())
          or (v_is_client and internal.is_my_expert(p_workspace_id, p_expert_id))) then
    raise exception 'Bu uzmanın takvimini görme yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  if p_days < 1 or p_days > 60 then p_days := 14; end if;
  v_earliest := now() + make_interval(hours => case when v_is_client then v_notice else 0 end);
  for d in select generate_series(p_from, p_from + (p_days - 1), interval '1 day')::date loop
    for r in
      select a.start_time, a.end_time from public.expert_availability a
      where a.expert_id = p_expert_id and a.workspace_id = p_workspace_id
        and a.weekday = extract(isodow from d) and not (p_any and not v_is_client)
      union all
      select v_qs, v_qe where p_any and not v_is_client
      order by 1
    loop
      t := (d + r.start_time) at time zone v_tz;
      while t + make_interval(mins => p_duration) <= (d + r.end_time) at time zone v_tz loop
        if t >= v_earliest and not internal.appointment_conflict(p_expert_id, null, t, p_duration, v_buffer, p_except) then
          return next t;
        end if;
        t := t + interval '15 minutes';
      end loop;
    end loop;
  end loop;
end $$;

-- Danışanın randevu alma kuralları (uzman > klinik > genel).
create function internal.booking_rules(p_ws uuid, p_expert uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'mode', internal.ws_setting(p_ws, 'booking.client_mode', '"approval"', p_expert) #>> '{}',
    'minHours', (internal.ws_setting(p_ws, 'booking.client_min_hours', '24', p_expert))::text::integer,
    'maxDays', (internal.ws_setting(p_ws, 'booking.client_max_days', '30', p_expert))::text::integer,
    'maxOpen', (internal.ws_setting(p_ws, 'booking.client_max_open', '1', p_expert))::text::integer,
    'requestHours', (internal.ws_setting(p_ws, 'booking.request_hours', '24', p_expert))::text::integer,
    'durations', to_jsonb(internal.allowed_durations(p_ws, p_expert)),
    'hasHours', exists (select 1 from public.expert_availability a
                        where a.workspace_id = p_ws and a.expert_id = p_expert));
$$;

-- Danışan: bağlı olduğu uzmanların randevu kuralları (ekranı çizmek için tek sorgu).
create function public.my_booking_options()
returns table (workspace_id uuid, expert_id uuid, display_name text, rules jsonb)
language sql stable security definer set search_path = '' as $$
  select m.workspace_id, m.expert_id, m.display_name, internal.booking_rules(m.workspace_id, m.expert_id)
  from public.my_experts() m;
$$;

-- Randevu oluşturan ortak iç adım (çakışma denetimi çağırandan).
create function internal.insert_appointment(p_ws uuid, p_expert uuid, p_client uuid, p_start timestamptz,
                                            p_minutes integer, p_note text, p_actor uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  insert into public.appointments (workspace_id, expert_id, client_id, starts_at, duration_min, created_by)
  values (p_ws, p_expert, p_client, p_start, p_minutes, p_actor)
  returning id into v_id;
  insert into public.appointment_events (appointment_id, workspace_id, actor_id, kind, new_starts_at, note)
  values (v_id, p_ws, p_actor, 'created', p_start, left(coalesce(p_note, ''), 1000));
  return v_id;
end $$;

-- Danışan randevu ister (uzman "Doğrudan" seçtiyse randevu hemen oluşur).
-- Döner: {kind: 'request' | 'appointment', id}
create function public.request_appointment(p_workspace_id uuid, p_expert_id uuid, p_starts_at timestamptz,
                                           p_duration integer, p_note text default '')
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_rules jsonb;
  v_me uuid := auth.uid();
  v_open integer;
  v_id uuid;
begin
  if not (internal.is_member_as(p_workspace_id, v_me, '{client}')
          and not internal.has_ws_role(p_workspace_id, internal.staff_roles())
          and internal.is_my_expert(p_workspace_id, p_expert_id)) then
    raise exception 'Bu uzmandan randevu alamazsın' using errcode = 'insufficient_privilege';
  end if;
  v_rules := internal.booking_rules(p_workspace_id, p_expert_id);
  if v_rules ->> 'mode' = 'off' then
    raise exception 'Uzmanın şu an uygulamadan randevu almıyor' using errcode = 'insufficient_privilege';
  end if;
  if not (p_duration = any (internal.allowed_durations(p_workspace_id, p_expert_id))) then
    raise exception 'Bu görüşme süresi kullanılamaz' using errcode = 'check_violation';
  end if;
  if p_starts_at < now() + make_interval(hours => (v_rules ->> 'minHours')::integer) then
    raise exception 'Bu saat için çok geç; en az % saat önceden alınabilir', v_rules ->> 'minHours'
      using errcode = 'check_violation';
  end if;
  if p_starts_at > now() + make_interval(days => (v_rules ->> 'maxDays')::integer) then
    raise exception 'En çok % gün sonrasına randevu alınabilir', v_rules ->> 'maxDays' using errcode = 'check_violation';
  end if;
  perform pg_advisory_xact_lock(hashtext('appt:' || p_expert_id::text));
  perform pg_advisory_xact_lock(hashtext('appt:' || v_me::text));
  select (select count(*) from public.appointment_requests r
          where r.client_id = v_me and r.expert_id = p_expert_id and r.status = 'pending'
            and r.expires_at > now() and r.starts_at > now())
       + (select count(*) from public.appointments a
          where a.client_id = v_me and a.expert_id = p_expert_id and a.status = 'scheduled' and a.starts_at > now())
    into v_open;
  if v_open >= (v_rules ->> 'maxOpen')::integer then
    raise exception 'Bu uzmanla zaten bekleyen ya da yaklaşan randevun var' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.available_slots(p_expert_id, p_workspace_id, p_duration,
                   ((p_starts_at at time zone 'UTC')::date - 1), 3) s where s = p_starts_at)
     or internal.appointment_conflict(p_expert_id, v_me, p_starts_at, p_duration, 0, null) then
    raise exception 'Bu saat uygun değil' using errcode = 'exclusion_violation';
  end if;
  if v_rules ->> 'mode' = 'direct' then
    v_id := internal.insert_appointment(p_workspace_id, p_expert_id, v_me, p_starts_at, p_duration, p_note, v_me);
    return jsonb_build_object('kind', 'appointment', 'id', v_id);
  end if;
  insert into public.appointment_requests (workspace_id, expert_id, client_id, starts_at, duration_min,
                                           requested_by, note, expires_at)
  values (p_workspace_id, p_expert_id, v_me, p_starts_at, p_duration, 'client', left(coalesce(p_note, ''), 1000),
          least(p_starts_at, now() + make_interval(hours => (v_rules ->> 'requestHours')::integer)))
  returning id into v_id;
  return jsonb_build_object('kind', 'request', 'id', v_id);
end $$;

-- İsteği yanıtlayabilecek kişi için kilitler (karşı taraf; danışanın isteğini yönetici de yanıtlar).
create function internal.lock_request(p_id uuid, p_as_requester boolean default false)
returns public.appointment_requests
language plpgsql security definer set search_path = '' as $$
declare
  r public.appointment_requests;
  v_ok boolean;
begin
  select * into r from public.appointment_requests where id = p_id for update;
  if r.id is null then
    raise exception 'İstek bulunamadı' using errcode = 'no_data_found';
  end if;
  if p_as_requester then
    v_ok := (r.requested_by = 'client' and r.client_id = auth.uid())
         or (r.requested_by = 'expert' and (r.expert_id = auth.uid()
             or internal.has_ws_role(r.workspace_id, internal.manager_roles())));
  else
    v_ok := (r.requested_by = 'client' and (r.expert_id = auth.uid()
             or internal.has_ws_role(r.workspace_id, internal.manager_roles())))
         or (r.requested_by = 'expert' and r.client_id = auth.uid());
  end if;
  if not v_ok then
    raise exception 'İstek bulunamadı' using errcode = 'no_data_found';
  end if;
  if r.status <> 'pending' then
    raise exception 'Bu istek artık yanıtlanamaz' using errcode = 'check_violation';
  end if;
  if r.expires_at <= now() or r.starts_at <= now() then
    raise exception 'Bu isteğin süresi doldu' using errcode = 'check_violation';
  end if;
  return r;
end $$;

-- Kabul ya da ret. Kabulde randevu oluşur ve kimliği döner.
create function public.respond_appointment_request(p_id uuid, p_accept boolean, p_note text default '')
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r public.appointment_requests := internal.lock_request(p_id);
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('appt:' || r.expert_id::text));
  perform pg_advisory_xact_lock(hashtext('appt:' || r.client_id::text));
  if not p_accept then
    update public.appointment_requests
    set status = 'declined', reply_note = left(coalesce(p_note, ''), 1000), decided_at = now() where id = r.id;
    return null;
  end if;
  if internal.appointment_conflict(r.expert_id, r.client_id, r.starts_at, r.duration_min, 0, r.id) then
    raise exception 'Bu saat artık dolu' using errcode = 'exclusion_violation';
  end if;
  v_id := internal.insert_appointment(r.workspace_id, r.expert_id, r.client_id, r.starts_at, r.duration_min,
                                      case when r.note <> '' then r.note else p_note end, auth.uid());
  update public.appointment_requests
  set status = 'accepted', reply_note = left(coalesce(p_note, ''), 1000), decided_at = now(), appointment_id = v_id
  where id = r.id;
  return v_id;
end $$;

-- Uzman danışanın isteği yerine başka saat önerir: eski istek kapanır, danışana yeni istek açılır.
create function public.propose_other_time(p_id uuid, p_starts_at timestamptz, p_note text default '')
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r public.appointment_requests := internal.lock_request(p_id);
  v_id uuid;
begin
  if r.requested_by <> 'client' then
    raise exception 'Bu istek için başka saat önerilemez' using errcode = 'check_violation';
  end if;
  if p_starts_at < now() then
    raise exception 'Geçmiş bir zaman seçilemez' using errcode = 'check_violation';
  end if;
  perform pg_advisory_xact_lock(hashtext('appt:' || r.expert_id::text));
  perform pg_advisory_xact_lock(hashtext('appt:' || r.client_id::text));
  update public.appointment_requests set status = 'declined', reply_note = left(coalesce(p_note, ''), 1000),
    decided_at = now() where id = r.id;
  if internal.appointment_conflict(r.expert_id, r.client_id, p_starts_at, r.duration_min,
       (internal.ws_setting(r.workspace_id, 'sessions.expert_buffer_minutes', '10', r.expert_id))::text::integer, null) then
    raise exception 'Bu saat dolu' using errcode = 'exclusion_violation';
  end if;
  insert into public.appointment_requests (workspace_id, expert_id, client_id, starts_at, duration_min,
                                           requested_by, note, expires_at, replaces_id)
  values (r.workspace_id, r.expert_id, r.client_id, p_starts_at, r.duration_min, 'expert',
          left(coalesce(p_note, ''), 1000),
          least(p_starts_at, now() + make_interval(hours =>
            (internal.ws_setting(r.workspace_id, 'booking.request_hours', '24', r.expert_id))::text::integer)), r.id)
  returning id into v_id;
  return v_id;
end $$;

-- İsteyen taraf isteğini geri çeker.
create function public.withdraw_appointment_request(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.appointment_requests := internal.lock_request(p_id, true);
begin
  update public.appointment_requests set status = 'withdrawn', decided_at = now() where id = r.id;
end $$;

-- ---------------------------------------------------------------------
-- Uzmanın değiştirebileceği yeni ayarlar (packages/shared EXPERT_EDITABLE_KEYS ile aynı).
-- ---------------------------------------------------------------------
create or replace function internal.expert_setting_rule(p_key text) returns jsonb
language sql immutable set search_path = '' as $$
  select ('{
    "sessions.durations":{"type":"int_list","min":10,"max":180,"minItems":1,"maxItems":6},
    "sessions.expert_buffer_minutes":{"type":"int","min":0,"max":60},
    "sessions.offers_intake":{"type":"boolean"},
    "sessions.intake_minutes":{"type":"int","min":10,"max":90},
    "sessions.video_join_before_minutes":{"type":"int","min":0,"max":60},
    "sessions.reminder_offsets_minutes":{"type":"int_list","min":5,"max":10080,"minItems":0,"maxItems":4},
    "reminders.exercise_mode":{"type":"enum","options":["none","daily","after_session"]},
    "reminders.exercise_after_days":{"type":"int","min":0,"max":14},
    "reminders.exercise_time":{"type":"time"},
    "reminders.form_mode":{"type":"enum","options":["none","daily","after_session"]},
    "reminders.form_after_days":{"type":"int","min":0,"max":14},
    "reminders.form_time":{"type":"time"},
    "reminders.assessment_mode":{"type":"enum","options":["none","daily","after_session"]},
    "reminders.assessment_after_days":{"type":"int","min":0,"max":14},
    "reminders.assessment_time":{"type":"time"},
    "assessments.show_scores_to_client":{"type":"boolean"},
    "assessments.overdue_days":{"type":"int","min":1,"max":30},
    "intake.mode":{"type":"enum","options":["ask","auto","off"]},
    "booking.client_mode":{"type":"enum","options":["approval","direct","off"]},
    "booking.client_min_hours":{"type":"int","min":0,"max":168},
    "booking.client_max_days":{"type":"int","min":1,"max":180},
    "booking.client_max_open":{"type":"int","min":1,"max":5},
    "booking.request_hours":{"type":"int","min":1,"max":168}
  }'::jsonb) -> p_key;
$$;

-- ---------------------------------------------------------------------
-- Yetkiler
-- ---------------------------------------------------------------------
revoke all on function
  public.intake_items(uuid, uuid), public.set_my_intake_items(uuid, uuid[]), public.intake_prompt(uuid),
  public.send_intake(uuid, uuid[]), public.my_booking_options(),
  public.request_appointment(uuid, uuid, timestamptz, integer, text),
  public.respond_appointment_request(uuid, boolean, text), public.propose_other_time(uuid, timestamptz, text),
  public.withdraw_appointment_request(uuid)
from public, anon;
grant execute on function
  public.intake_items(uuid, uuid), public.set_my_intake_items(uuid, uuid[]), public.intake_prompt(uuid),
  public.send_intake(uuid, uuid[]), public.my_booking_options(),
  public.request_appointment(uuid, uuid, timestamptz, integer, text),
  public.respond_appointment_request(uuid, boolean, text), public.propose_other_time(uuid, timestamptz, text),
  public.withdraw_appointment_request(uuid),
  internal.is_my_expert(uuid, uuid), internal.booking_rules(uuid, uuid),
  internal.latest_usable_version(uuid, uuid), internal.is_first_appointment(public.appointments)
to authenticated, service_role;
grant execute on function public.intake_items_for(uuid, uuid) to service_role;
