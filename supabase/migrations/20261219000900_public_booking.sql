-- Herkese açık randevu sayfası: kliniğin sitesinden (bağlantı ya da gömme) gelen kişi
-- boş saat seçer ve İSTEK gönderir. Uzman, yönetici ya da yetkili sekreter onaylayınca
-- "uygulamaya katılmamış" danışan kaydı açılır ve randevu verilir (davet WhatsApp ile).
--
-- Herkese açık yanıtlarda yalnız klinik adı/renkleri, uzman adı/unvanı/kısa tanıtımı ve
-- boş saat var; danışan, doluluk nedeni, oda adı yok. Aynı telefonun kayıtlı olup
-- olmadığı dışarıya söylenmez. IP ham saklanmaz (günlük tuzlu özet).
-- Varsayılan KAPALI (booking.public_enabled); uzman kendini listeden çıkarabilir.

create table public.public_requests (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.workspaces (id) on delete cascade,
  expert_id      uuid not null references public.profiles (id) on delete cascade,
  starts_at      timestamptz not null,
  duration_min   integer not null check (duration_min between 5 and 480),
  mode           text not null check (mode in ('online', 'in_person')),
  name           text not null check (char_length(name) <= 120),
  phone          text not null check (char_length(phone) <= 40),
  note           text not null default '' check (char_length(note) <= 300),
  consent_doc    uuid references public.consent_documents (id) on delete set null,
  status         text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  expires_at     timestamptz not null,
  ip_hash        text,
  created_at     timestamptz not null default now(),
  decided_at     timestamptz,
  decided_by     uuid references public.profiles (id) on delete set null,
  client_id      uuid references public.profiles (id) on delete set null,
  appointment_id uuid references public.appointments (id) on delete set null
);
create index public_requests_ws_idx on public.public_requests (workspace_id, status, starts_at);
create index public_requests_expert_idx on public.public_requests (expert_id, starts_at) where status = 'pending';
create index public_requests_created_idx on public.public_requests (created_at);
alter table public.public_requests enable row level security;
create policy staff_read on public.public_requests for select to authenticated
  using (expert_id = (select auth.uid())
         or internal.has_ws_role(workspace_id, internal.manager_roles())
         or internal.secretary_can(workspace_id, expert_id, 'requests'));
grant select on public.public_requests to authenticated;
grant all on public.public_requests to service_role;

-- Bekleyen herkese açık istek de saati tutar (iki kişi aynı saati alamaz).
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
      union all
      select p.id, p.expert_id, null, p.starts_at, p.duration_min
      from public.public_requests p
      where p.status = 'pending' and p.expires_at > now() and p.starts_at > now()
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

-- Sayfası açık klinik (adres = workspaces.slug).
create function internal.public_ws(p_slug text) returns uuid
language sql stable security definer set search_path = '' as $$
  select w.id from public.workspaces w
  where w.slug = lower(btrim(coalesce(p_slug, ''))) and w.status = 'active' and w.kind <> 'platform'
    and (internal.ws_setting(w.id, 'booking.public_enabled', 'false'))::text::boolean;
$$;

-- Sayfada görünen uzman: alanın uzmanı, listelenmeyi kapatmamış, en az bir uygun saati var.
create function internal.public_expert_ok(p_ws uuid, p_expert uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.is_member_as(p_ws, p_expert, internal.staff_roles())
     and (internal.ws_setting(p_ws, 'booking.public_listed', 'true', p_expert))::text::boolean
     and exists (select 1 from public.expert_availability a where a.workspace_id = p_ws and a.expert_id = p_expert);
$$;

create function public.public_booking_info(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_ws uuid := internal.public_ws(p_slug);
  v_doc uuid;
begin
  if v_ws is null then return null; end if;
  v_doc := internal.current_consent_doc(v_ws, 'kvkk');
  return jsonb_build_object(
    'name', coalesce((select b.display_name from public.workspace_branding b where b.workspace_id = v_ws),
                     (select w.name from public.workspaces w where w.id = v_ws)),
    'primary', coalesce((select b.primary_color from public.workspace_branding b where b.workspace_id = v_ws), '#3d6b5a'),
    'accent', coalesce((select b.accent_color from public.workspace_branding b where b.workspace_id = v_ws), '#e0a458'),
    'days', (internal.ws_setting(v_ws, 'booking.public_days', '30'))::text::integer,
    'min_hours', (internal.ws_setting(v_ws, 'booking.public_min_hours', '24'))::text::integer,
    'embed_sites', internal.ws_setting(v_ws, 'booking.embed_sites', '""') #>> '{}',
    'rooms', internal.rooms_enabled(v_ws),
    'kvkk', (select jsonb_build_object('id', d.id, 'title', d.title, 'body', d.body)
             from public.consent_documents d where d.id = v_doc),
    'experts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.user_id,
               'name', p.display_name,
               'title', t.name,
               'bio', left(coalesce(e.bio, ''), 400),
               'durations', internal.allowed_durations(v_ws, m.user_id),
               'kinds', (select coalesce(jsonb_agg(distinct a.kind), '[]') from public.expert_availability a
                         where a.workspace_id = v_ws and a.expert_id = m.user_id))
             order by p.display_name)
      from public.workspace_members m
      join public.profiles p on p.id = m.user_id
      left join public.experts e on e.user_id = m.user_id
      left join public.expert_titles t on t.code = e.title_code
      where m.workspace_id = v_ws and m.status = 'active' and m.role::text in ('owner', 'admin', 'expert')
        and internal.public_expert_ok(v_ws, m.user_id)), '[]'));
end $$;

-- Boş saatler (danışan kurallarıyla: yalnız uzmanın uygun saatleri, türe göre, klinik
-- saatleri, izin, oda, boşluk payı; en erken/en geç sayfa ayarından). En çok 14 gün.
create function public.public_slots(p_slug text, p_expert uuid, p_duration integer, p_mode text,
                                    p_from date default current_date, p_days integer default 7)
returns setof timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare
  v_ws uuid := internal.public_ws(p_slug);
  v_buffer integer;
  v_tz text;
  v_earliest timestamptz;
  v_latest timestamptz;
  v_onsite boolean;
  v_room boolean;
  v_clinic boolean;
  d date;
  r record;
  t timestamptz;
begin
  if v_ws is null or not internal.public_expert_ok(v_ws, p_expert)
     or p_mode not in ('online', 'in_person')
     or not (p_duration = any (internal.allowed_durations(v_ws, p_expert))) then
    return;
  end if;
  v_buffer := (internal.ws_setting(v_ws, 'sessions.expert_buffer_minutes', '10', p_expert))::text::integer;
  v_tz := coalesce((select a.tz from public.expert_availability a where a.expert_id = p_expert
                    and a.workspace_id = v_ws limit 1), 'Europe/Istanbul');
  v_earliest := now() + make_interval(hours => (internal.ws_setting(v_ws, 'booking.public_min_hours', '24'))::text::integer);
  v_latest := now() + make_interval(days => (internal.ws_setting(v_ws, 'booking.public_days', '30'))::text::integer);
  v_onsite := internal.normalize_onsite(v_ws, p_expert, p_mode, null);
  v_room := internal.room_needed(v_ws, p_mode, v_onsite);
  v_clinic := internal.at_clinic(p_mode, v_onsite);
  if p_days < 1 or p_days > 14 then p_days := 7; end if;
  for d in select generate_series(greatest(p_from, current_date), greatest(p_from, current_date) + (p_days - 1),
                                  interval '1 day')::date loop
    for r in
      select a.start_time, a.end_time from public.expert_availability a
      where a.expert_id = p_expert and a.workspace_id = v_ws and a.weekday = extract(isodow from d)
        and (a.kind = 'both' or a.kind = p_mode)
      order by 1
    loop
      t := (d + r.start_time) at time zone v_tz;
      while t + make_interval(mins => p_duration) <= (d + r.end_time) at time zone v_tz loop
        if t >= v_earliest and t <= v_latest
           and not internal.appointment_conflict(p_expert, null, t, p_duration, v_buffer, null)
           and (not v_clinic or internal.clinic_open(v_ws, t, p_duration))
           and (not v_room or internal.pick_room(v_ws, p_expert, t, p_duration, null, null) is not null) then
          return next t;
        end if;
        t := t + interval '15 minutes';
      end loop;
    end loop;
  end loop;
end $$;

-- İstemcinin IP'si (Supabase ağ geçidi başlıkları); ham hali saklanmaz.
create function internal.request_ip() returns text
language plpgsql stable set search_path = '' as $$
declare
  h jsonb;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    return null;
  end;
  return coalesce(h ->> 'cf-connecting-ip', h ->> 'x-real-ip',
                  btrim(split_part(h ->> 'x-forwarded-for', ',', 1)));
end $$;

-- Herkese açık istek. Her geçerli istekte aynı yanıt döner (kayıtlı telefon sızmaz).
-- p_hp: görünmez alan; dolu gelirse (bot) sessizce yok sayılır.
create function public.public_request(p_slug text, p_expert uuid, p_starts_at timestamptz, p_duration integer,
                                      p_mode text, p_name text, p_phone text, p_note text default '',
                                      p_consent uuid default null, p_hp text default '')
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_ws uuid := internal.public_ws(p_slug);
  v_name text := btrim(coalesce(p_name, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_ip text := internal.request_ip();
  v_hash text;
  v_doc uuid;
  v_id uuid;
begin
  if v_ws is null then
    raise exception 'Bu sayfa şu an randevu almıyor' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(p_hp, '') <> '' then
    return jsonb_build_object('ok', true);
  end if;
  if char_length(v_name) not between 2 and 120 then
    raise exception 'Adınızı ve soyadınızı yazın' using errcode = 'check_violation';
  end if;
  if char_length(v_digits) not between 10 and 15 then
    raise exception 'Telefon numaranızı yazın (ör. 0555 123 45 67)' using errcode = 'check_violation';
  end if;
  if char_length(coalesce(p_note, '')) > 300 then
    raise exception 'Not en çok 300 karakter olabilir' using errcode = 'check_violation';
  end if;
  v_doc := internal.current_consent_doc(v_ws, 'kvkk');
  if v_doc is not null and p_consent is distinct from v_doc then
    raise exception 'Aydınlatma metnini okuyup onaylayın' using errcode = 'check_violation';
  end if;

  perform pg_advisory_xact_lock(hashtext('appt:' || coalesce(p_expert::text, '')));
  -- Kötüye kullanım sınırları: klinik günlük üst sınırı, IP başına günde 5, telefon başına bekleyen 2.
  if (select count(*) from public.public_requests q
      where q.workspace_id = v_ws and q.created_at > now() - interval '1 day')
     >= (internal.ws_setting(v_ws, 'booking.public_daily_cap', '50'))::text::integer then
    raise exception 'Şu an çok fazla istek var; lütfen daha sonra deneyin ya da kliniği arayın'
      using errcode = 'check_violation';
  end if;
  if v_ip is not null then
    v_hash := encode(sha256(convert_to(v_ip || '|' || v_ws::text || '|' || current_date::text, 'UTF8')), 'hex');
    if (select count(*) from public.public_requests q
        where q.workspace_id = v_ws and q.ip_hash = v_hash and q.created_at > now() - interval '1 day') >= 5 then
      raise exception 'Çok fazla istek gönderildi; lütfen daha sonra deneyin' using errcode = 'check_violation';
    end if;
  end if;
  if (select count(*) from public.public_requests q
      where q.workspace_id = v_ws and q.status = 'pending' and q.expires_at > now()
        and regexp_replace(q.phone, '\D', '', 'g') = v_digits) >= 2 then
    raise exception 'Bu numarayla bekleyen istekleriniz var; klinik size dönecek' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.public_slots(p_slug, p_expert, p_duration, p_mode,
                   ((p_starts_at at time zone 'UTC')::date - 1), 3) s where s = p_starts_at) then
    raise exception 'Bu saat artık boş değil; başka bir saat seçin' using errcode = 'exclusion_violation';
  end if;
  insert into public.public_requests (workspace_id, expert_id, starts_at, duration_min, mode, name, phone, note,
                                      consent_doc, expires_at, ip_hash)
  values (v_ws, p_expert, p_starts_at, p_duration, p_mode, v_name, v_phone, btrim(coalesce(p_note, '')), v_doc,
          least(p_starts_at, now() + make_interval(hours =>
            (internal.ws_setting(v_ws, 'booking.request_hours', '24', p_expert))::text::integer)),
          v_hash)
  returning id into v_id;
  perform internal.enqueue_push(p_expert, v_ws, 'appointment', 'Randevu',
    'Web sitesinden randevu isteği: ' || internal.push_when(p_starts_at), '/randevu');
  return jsonb_build_object('ok', true);
end $$;

-- İsteği görebilen ve yanıtlayabilen: isteğin uzmanı, yönetici ya da istek yetkili sekreter.
create function internal.lock_public_request(p_id uuid) returns public.public_requests
language plpgsql security definer set search_path = '' as $$
declare
  r public.public_requests;
begin
  select * into r from public.public_requests where id = p_id for update;
  if r.id is null or not (r.expert_id = auth.uid() or internal.has_ws_role(r.workspace_id, internal.manager_roles())
                          or internal.secretary_can(r.workspace_id, r.expert_id, 'requests')) then
    raise exception 'İstek bulunamadı' using errcode = 'no_data_found';
  end if;
  if r.status <> 'pending' then
    raise exception 'Bu istek artık yanıtlanamaz' using errcode = 'check_violation';
  end if;
  return r;
end $$;

-- Onay: aynı telefonla danışan varsa ona bağlanır, yoksa hesapsız danışan kaydı açılır;
-- randevu verilir. Döner: davet metni (WhatsApp) + client_id + appointment_id + existing.
create function public.accept_public_request(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.public_requests := internal.lock_public_request(p_id);
  v_client uuid;
  v_existing boolean;
  v_onsite boolean;
  v_room uuid;
  v_appt uuid;
begin
  if r.expires_at <= now() or r.starts_at <= now() then
    raise exception 'Bu isteğin süresi doldu' using errcode = 'check_violation';
  end if;
  select cc.client_id into v_client from public.client_contacts cc
  join public.workspace_members m on m.workspace_id = cc.workspace_id and m.user_id = cc.client_id
                                 and m.role = 'client' and m.status = 'active'
  where cc.workspace_id = r.workspace_id
    and regexp_replace(cc.phone, '\D', '', 'g') = regexp_replace(r.phone, '\D', '', 'g')
  limit 1;
  v_existing := v_client is not null;
  if not v_existing then
    v_client := internal.create_placeholder_client(r.workspace_id, r.name, r.phone, r.expert_id);
  elsif not exists (select 1 from public.client_links l where l.workspace_id = r.workspace_id
                    and l.client_id = v_client and l.expert_id = r.expert_id) then
    insert into public.client_links (workspace_id, client_id, expert_id, created_by)
    values (r.workspace_id, v_client, r.expert_id, auth.uid());
  end if;
  perform pg_advisory_xact_lock(hashtext('appt:' || r.expert_id::text));
  perform pg_advisory_xact_lock(hashtext('appt:' || v_client::text));
  if internal.appointment_conflict(r.expert_id, v_client, r.starts_at, r.duration_min, 0, r.id) then
    raise exception 'Bu saat artık dolu; kişiyi arayıp başka saat önerin' using errcode = 'exclusion_violation';
  end if;
  v_onsite := internal.normalize_onsite(r.workspace_id, r.expert_id, r.mode, null);
  v_room := internal.resolve_room(r.workspace_id, r.expert_id, internal.room_needed(r.workspace_id, r.mode, v_onsite),
                                  null, r.starts_at, r.duration_min, null, null);
  v_appt := internal.insert_appointment(r.workspace_id, r.expert_id, v_client, r.starts_at, r.duration_min,
                                        r.note, auth.uid(), r.mode, v_onsite, v_room);
  -- Kişisel veri artık danışan kaydında; istekte yalnız iz kalır.
  update public.public_requests
  set status = 'accepted', decided_at = now(), decided_by = auth.uid(), client_id = v_client,
      appointment_id = v_appt, name = '', phone = '', note = '', ip_hash = null
  where id = r.id;
  -- Davet kodu yalnız uygulamaya katılmamış kayıt için (kayıtlı danışan zaten uygulamada).
  return case when exists (select 1 from public.placeholder_clients pc where pc.user_id = v_client)
              then internal.claim_message(r.workspace_id, v_client) else '{}'::jsonb end
         || jsonb_build_object('client_id', v_client, 'appointment_id', v_appt, 'existing', v_existing);
end $$;

create function public.decline_public_request(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.public_requests := internal.lock_public_request(p_id);
begin
  update public.public_requests set status = 'declined', decided_at = now(), decided_by = auth.uid(), ip_hash = null
  where id = r.id;
end $$;

-- Hesapsız danışan kaydı (quick_add_client ile aynı adımlar; yetkiyi çağıran denetler).
create function internal.create_placeholder_client(p_ws uuid, p_name text, p_phone text, p_expert uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := gen_random_uuid();
  v_name text := left(btrim(p_name), 120);
begin
  insert into auth.users (id, raw_user_meta_data, banned_until)
  values (v_id, jsonb_build_object('display_name', v_name, 'placeholder', true), 'infinity');
  perform internal.fill_auth_defaults(v_id);
  update public.profiles set display_name = v_name where id = v_id;
  insert into public.placeholder_clients (user_id, workspace_id, created_by) values (v_id, p_ws, auth.uid());
  insert into public.workspace_members (workspace_id, user_id, role) values (p_ws, v_id, 'client');
  insert into public.client_contacts (workspace_id, client_id, phone, updated_by)
  values (p_ws, v_id, internal.clean_phone(p_phone), auth.uid());
  if p_expert is not null then
    insert into public.client_links (workspace_id, client_id, expert_id, created_by)
    values (p_ws, v_id, p_expert, auth.uid());
  end if;
  return v_id;
end $$;

-- Saklama: onaylanmayan (reddedilen / süresi geçen) isteklerin kişisel verisi ayar süresi
-- sonunda silinir. push_tick her dakika çağırır; iş küçük (dizinli).
create function internal.purge_public_requests() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  delete from public.public_requests q
  where q.status <> 'accepted'
    and (q.status = 'declined' or q.expires_at < now())
    and q.created_at < now() - make_interval(days =>
          (internal.ws_setting(q.workspace_id, 'booking.public_keep_days', '30'))::text::integer);
  get diagnostics n = row_count;
  return n;
end $$;

-- Uzmanın değiştirebileceği ayarlar: + booking.public_listed (packages/shared EXPERT_EDITABLE_KEYS ile aynı).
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
    "booking.request_hours":{"type":"int","min":1,"max":168},
    "booking.public_listed":{"type":"boolean"}
  }'::jsonb) -> p_key;
$$;

revoke all on function public.public_booking_info(text), public.public_slots(text, uuid, integer, text, date, integer),
  public.public_request(text, uuid, timestamptz, integer, text, text, text, text, uuid, text),
  public.accept_public_request(uuid), public.decline_public_request(uuid) from public;
grant execute on function public.public_booking_info(text), public.public_slots(text, uuid, integer, text, date, integer),
  public.public_request(text, uuid, timestamptz, integer, text, text, text, text, uuid, text)
  to anon, authenticated, service_role;
grant execute on function public.accept_public_request(uuid), public.decline_public_request(uuid)
  to authenticated, service_role;
revoke all on function internal.create_placeholder_client(uuid, text, text, uuid),
  internal.purge_public_requests(), internal.lock_public_request(uuid) from public;

-- Günlük saklama işi (Supabase'te pg_cron var; yerelde atlanır).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('imustro-public-purge', '17 3 * * *', 'select internal.purge_public_requests()');
  end if;
end $$;
