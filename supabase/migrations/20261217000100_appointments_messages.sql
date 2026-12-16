-- =====================================================================
-- Randevular, uzmanın uygun saatleri ve danışan-uzman mesajları.
--
-- * Randevuyu uzman (ya da yönetici) verir; süre listesi ayardan
--   (sessions.durations). Erteleme ve iptal iki taraf için de onaysız;
--   isteğe bağlı not karşı tarafa görünür. Her değişiklik appointment_events'e
--   yazılır (yalnız ekleme).
-- * Danışan ertelerken yalnız uzmanın uygun ve boş saatlerinden seçer.
-- * Çakışma: uzmanın (tamponlu) ve danışanın takvimi, uzman başına kilitle
--   aynı işlemde denetlenir.
-- * Mesajlar yalnız danışan ile kendi uzmanı arasında; kurum yöneticisi ve
--   platform içeriği okuyamaz. Denetim günlüğüne yazılmaz (içerik kopyası olurdu).
-- =====================================================================

-- Çalışma alanı ayarı: uzman > klinik > genel (SQL tarafında kullanılan kısa çözümleyici).
create function internal.ws_setting(p_ws uuid, p_key text, p_default jsonb, p_expert uuid default null)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select s.value from public.settings s
    where s.key = p_key and s.valid_from <= now() and (s.valid_to is null or s.valid_to > now())
      and (s.scope = 'global'
           or (s.scope = 'workspace' and s.workspace_id = p_ws)
           or (s.scope = 'expert' and s.workspace_id = p_ws and s.scope_ref = p_expert))
    order by case s.scope when 'expert' then 0 when 'workspace' then 1 else 2 end, s.valid_from desc
    limit 1
  ), p_default);
$$;

-- Uzman bu danışanla çalışıyor mu (program, atama ya da randevu)?
create function internal.is_my_client(p_ws uuid, p_client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.has_ws_role(p_ws, internal.staff_roles())
     and internal.is_member_as(p_ws, p_client, '{client}')
     and (internal.has_ws_role(p_ws, internal.manager_roles())
          or p_client = any (internal.my_clients()));
$$;

-- ---------------------------------------------------------------------
-- Uygun saatler (haftalık tekrar eden aralıklar, uzmanın yerel saatiyle)
-- ---------------------------------------------------------------------
create table public.expert_availability (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  expert_id    uuid not null references public.profiles (id) on delete cascade,
  weekday      smallint not null check (weekday between 1 and 7), -- 1 = Pazartesi
  start_time   time not null,
  end_time     time not null,
  tz           text not null default 'Europe/Istanbul' check (tz ~ '^[A-Za-z_]+(/[A-Za-z_+-]+)*$'),
  check (end_time > start_time)
);
create index expert_availability_idx on public.expert_availability (expert_id, workspace_id);
alter table public.expert_availability enable row level security;
create policy staff_read on public.expert_availability for select to authenticated
  using (expert_id = (select auth.uid())
         or workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]));
grant select on public.expert_availability to authenticated;
grant all on public.expert_availability to service_role;

-- Uzmanın bir alandaki tüm aralıklarını tek seferde yazar: [{weekday,start,end}].
create function public.set_availability(p_workspace_id uuid, p_slots jsonb, p_tz text default 'Europe/Istanbul',
                                        p_expert_id uuid default null)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_expert uuid := coalesce(p_expert_id, auth.uid());
  v_n integer;
begin
  if not (v_expert = auth.uid() and internal.has_ws_role(p_workspace_id, internal.staff_roles())
          or internal.has_ws_role(p_workspace_id, internal.manager_roles())) then
    raise exception 'Bu uzmanın saatlerini düzenleme yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  if jsonb_typeof(p_slots) <> 'array' or jsonb_array_length(p_slots) > 50 then
    raise exception 'Geçersiz saat listesi' using errcode = 'check_violation';
  end if;
  perform now() at time zone p_tz; -- geçersiz saat dilimi hata verir
  delete from public.expert_availability where expert_id = v_expert and workspace_id = p_workspace_id;
  insert into public.expert_availability (workspace_id, expert_id, weekday, start_time, end_time, tz)
  select p_workspace_id, v_expert, (s ->> 'weekday')::smallint, (s ->> 'start')::time, (s ->> 'end')::time, p_tz
  from jsonb_array_elements(p_slots) s;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ---------------------------------------------------------------------
-- Randevular
-- ---------------------------------------------------------------------
create type public.appointment_status as enum ('scheduled', 'cancelled', 'completed', 'no_show');

create table public.appointments (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  expert_id    uuid not null references public.profiles (id) on delete restrict,
  client_id    uuid not null references public.profiles (id) on delete cascade,
  starts_at    timestamptz not null,
  duration_min integer not null check (duration_min between 10 and 180),
  status       public.appointment_status not null default 'scheduled',
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index appointments_expert_idx on public.appointments (expert_id, starts_at);
create index appointments_client_idx on public.appointments (client_id, starts_at);
create index appointments_ws_idx on public.appointments (workspace_id, starts_at);

create table public.appointment_events (
  id             uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments (id) on delete cascade,
  workspace_id   uuid not null references public.workspaces (id) on delete cascade,
  actor_id       uuid references public.profiles (id) on delete set null,
  kind           text not null check (kind in ('created', 'rescheduled', 'cancelled', 'completed', 'no_show')),
  old_starts_at  timestamptz,
  new_starts_at  timestamptz,
  note           text not null default '' check (char_length(note) <= 1000),
  created_at     timestamptz not null default now()
);
create index appointment_events_idx on public.appointment_events (appointment_id, created_at);
create index appointment_events_ws_idx on public.appointment_events (workspace_id, created_at desc);
create trigger appointment_events_append_only before update or delete on public.appointment_events
  for each row execute function internal.forbid_change();

alter table public.appointments enable row level security;
alter table public.appointment_events enable row level security;

create function internal.can_read_appointment(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.appointments a
    where a.id = p_id and (
      a.client_id = (select auth.uid()) or a.expert_id = (select auth.uid())
      or a.workspace_id = any (internal.my_ws(internal.manager_roles())))
  );
$$;

create policy participant_read on public.appointments for select to authenticated
  using (client_id = (select auth.uid()) or expert_id = (select auth.uid())
         or workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]));
create policy participant_read on public.appointment_events for select to authenticated
  using (internal.can_read_appointment(appointment_id));

grant select on public.appointments, public.appointment_events to authenticated;
grant all on public.appointments, public.appointment_events to service_role;

create trigger appointments_audit after insert or update or delete on public.appointments
  for each row execute function internal.audit();

-- Uzmanın (tamponlu) ya da danışanın takviminde çakışma var mı?
create function internal.appointment_conflict(p_expert uuid, p_client uuid, p_start timestamptz,
                                              p_minutes integer, p_buffer integer, p_except uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.appointments a
    where a.status = 'scheduled' and a.id is distinct from p_except
      and (
        (a.expert_id = p_expert
         and a.starts_at < p_start + make_interval(mins => p_minutes + p_buffer)
         and a.starts_at + make_interval(mins => a.duration_min + p_buffer) > p_start)
        or (a.client_id = p_client
         and a.starts_at < p_start + make_interval(mins => p_minutes)
         and a.starts_at + make_interval(mins => a.duration_min) > p_start))
  );
$$;

create function internal.allowed_durations(p_ws uuid, p_expert uuid) returns integer[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(x::integer order by x::integer), '{20,30,50}')
  from jsonb_array_elements_text(internal.ws_setting(p_ws, 'sessions.durations', '[20,30,50]', p_expert)) x;
$$;

-- Boş saatler. Danışan için yalnız uzmanın uygun aralıkları; uzman için
-- (p_any = true) sessiz saatlerin dışındaki her çeyrek saat.
create function public.available_slots(p_expert_id uuid, p_workspace_id uuid, p_duration integer,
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
  -- Yalnız bu uzmanın danışanı ya da kliniğin personeli sorabilir.
  v_is_client := internal.is_member_as(p_workspace_id, auth.uid(), '{client}')
                 and not internal.has_ws_role(p_workspace_id, internal.staff_roles());
  if not (internal.has_ws_role(p_workspace_id, internal.staff_roles())
          or (v_is_client and exists (
                select 1 from public.appointments a where a.client_id = auth.uid()
                  and a.expert_id = p_expert_id and a.workspace_id = p_workspace_id))) then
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

create function public.book_appointment(p_workspace_id uuid, p_client_id uuid, p_starts_at timestamptz,
                                        p_duration integer, p_note text default '',
                                        p_expert_id uuid default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_expert uuid := coalesce(p_expert_id, auth.uid());
  v_id uuid;
begin
  if not (internal.is_my_client(p_workspace_id, p_client_id)
          and (v_expert = auth.uid() or internal.has_ws_role(p_workspace_id, internal.manager_roles()))
          and internal.is_member_as(p_workspace_id, v_expert, internal.staff_roles())) then
    raise exception 'Bu danışana randevu verme yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  if not (p_duration = any (internal.allowed_durations(p_workspace_id, v_expert))) then
    raise exception 'Bu görüşme süresi kullanılamaz' using errcode = 'check_violation';
  end if;
  if p_starts_at < now() then
    raise exception 'Geçmiş bir zamana randevu verilemez' using errcode = 'check_violation';
  end if;
  perform pg_advisory_xact_lock(hashtext('appt:' || v_expert::text));
  perform pg_advisory_xact_lock(hashtext('appt:' || p_client_id::text));
  if internal.appointment_conflict(v_expert, p_client_id, p_starts_at, p_duration,
       (internal.ws_setting(p_workspace_id, 'sessions.expert_buffer_minutes', '10', v_expert))::text::integer, null) then
    raise exception 'Bu saat dolu' using errcode = 'exclusion_violation';
  end if;
  insert into public.appointments (workspace_id, expert_id, client_id, starts_at, duration_min, created_by)
  values (p_workspace_id, v_expert, p_client_id, p_starts_at, p_duration, auth.uid())
  returning id into v_id;
  insert into public.appointment_events (appointment_id, workspace_id, actor_id, kind, new_starts_at, note)
  values (v_id, p_workspace_id, auth.uid(), 'created', p_starts_at, left(coalesce(p_note, ''), 1000));
  return v_id;
end $$;

-- Ortak denetim: kim değiştiriyor, hâlâ değiştirilebilir mi?
create function internal.lock_appointment(p_id uuid) returns public.appointments
language plpgsql security definer set search_path = '' as $$
declare
  a public.appointments;
  by_client boolean;
begin
  select * into a from public.appointments where id = p_id for update;
  if a.id is null or not (a.client_id = auth.uid() or a.expert_id = auth.uid()
                          or internal.has_ws_role(a.workspace_id, internal.manager_roles())) then
    raise exception 'Randevu bulunamadı' using errcode = 'no_data_found';
  end if;
  by_client := a.client_id = auth.uid() and a.expert_id <> auth.uid();
  if a.status <> 'scheduled' then
    raise exception 'Bu randevu artık değiştirilemez' using errcode = 'check_violation';
  end if;
  if by_client and a.starts_at < now() + make_interval(hours =>
       (internal.ws_setting(a.workspace_id, 'sessions.client_change_min_hours', '0'))::text::integer) then
    raise exception 'Bu randevu için değişiklik süresi geçti; uzmanına mesaj yazabilirsin' using errcode = 'check_violation';
  end if;
  return a;
end $$;

create function public.reschedule_appointment(p_id uuid, p_starts_at timestamptz, p_note text default '')
returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.appointments;
  v_client boolean;
begin
  a := internal.lock_appointment(p_id);
  v_client := a.client_id = auth.uid() and a.expert_id <> auth.uid();
  perform pg_advisory_xact_lock(hashtext('appt:' || a.expert_id::text));
  perform pg_advisory_xact_lock(hashtext('appt:' || a.client_id::text));
  if p_starts_at < now() then
    raise exception 'Geçmiş bir zaman seçilemez' using errcode = 'check_violation';
  end if;
  if v_client then
    if not exists (select 1 from public.available_slots(a.expert_id, a.workspace_id, a.duration_min,
                     (p_starts_at at time zone 'UTC')::date - 1, 3, a.id) s where s = p_starts_at)
       or internal.appointment_conflict(a.expert_id, a.client_id, p_starts_at, a.duration_min, 0, a.id) then
      raise exception 'Bu saat uygun değil' using errcode = 'exclusion_violation';
    end if;
  elsif internal.appointment_conflict(a.expert_id, a.client_id, p_starts_at, a.duration_min,
          (internal.ws_setting(a.workspace_id, 'sessions.expert_buffer_minutes', '10', a.expert_id))::text::integer, a.id) then
    raise exception 'Bu saat dolu' using errcode = 'exclusion_violation';
  end if;
  update public.appointments set starts_at = p_starts_at, updated_at = now() where id = a.id;
  insert into public.appointment_events (appointment_id, workspace_id, actor_id, kind, old_starts_at, new_starts_at, note)
  values (a.id, a.workspace_id, auth.uid(), 'rescheduled', a.starts_at, p_starts_at, left(coalesce(p_note, ''), 1000));
end $$;

create function public.cancel_appointment(p_id uuid, p_note text default '')
returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.appointments;
  v_client boolean;
begin
  a := internal.lock_appointment(p_id);
  v_client := a.client_id = auth.uid() and a.expert_id <> auth.uid();
  update public.appointments set status = 'cancelled', updated_at = now() where id = a.id;
  insert into public.appointment_events (appointment_id, workspace_id, actor_id, kind, old_starts_at, note)
  values (a.id, a.workspace_id, auth.uid(), 'cancelled', a.starts_at, left(coalesce(p_note, ''), 1000));
end $$;

-- Uzman görüşmeyi "yapıldı" ya da "gelmedi" olarak kapatır.
create function public.close_appointment(p_id uuid, p_status public.appointment_status)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.appointments;
begin
  select * into a from public.appointments where id = p_id for update;
  if a.id is null or not (a.expert_id = auth.uid() or internal.has_ws_role(a.workspace_id, internal.manager_roles())) then
    raise exception 'Randevu bulunamadı' using errcode = 'no_data_found';
  end if;
  if p_status not in ('completed', 'no_show') or a.status <> 'scheduled' then
    raise exception 'Bu randevu kapatılamaz' using errcode = 'check_violation';
  end if;
  update public.appointments set status = p_status, updated_at = now() where id = a.id;
  insert into public.appointment_events (appointment_id, workspace_id, actor_id, kind)
  values (a.id, a.workspace_id, auth.uid(), p_status::text);
end $$;

-- ---------------------------------------------------------------------
-- Mesajlar
-- ---------------------------------------------------------------------
create table public.messages (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id    uuid not null references public.profiles (id) on delete cascade,
  expert_id    uuid not null references public.profiles (id) on delete cascade,
  sender_id    uuid not null references public.profiles (id) on delete cascade,
  body         text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at   timestamptz not null default now(),
  read_at      timestamptz,
  check (sender_id in (client_id, expert_id))
);
create index messages_pair_idx on public.messages (client_id, expert_id, created_at desc);
create index messages_unread_idx on public.messages (expert_id, client_id) where read_at is null;
alter table public.messages enable row level security;
create policy participant_read on public.messages for select to authenticated
  using (client_id = (select auth.uid()) or expert_id = (select auth.uid()));
grant select on public.messages to authenticated;
grant all on public.messages to service_role;

-- Danışanın uzmanları: program, atama ya da randevu üzerinden.
create function public.my_experts()
returns table (workspace_id uuid, expert_id uuid, display_name text)
language sql stable security definer set search_path = '' as $$
  select distinct on (x.workspace_id, x.expert_id) x.workspace_id, x.expert_id, p.display_name
  from (
    select e.workspace_id, e.expert_id from public.enrollments e
      where e.client_id = (select auth.uid()) and e.expert_id is not null
    union select a.workspace_id, a.expert_id from public.assignments a
      where a.client_id = (select auth.uid()) and a.expert_id is not null
    union select a.workspace_id, a.expert_id from public.appointments a
      where a.client_id = (select auth.uid())
  ) x
  join public.profiles p on p.id = x.expert_id
  where internal.is_member_as(x.workspace_id, x.expert_id, internal.staff_roles());
$$;

create function public.send_message(p_workspace_id uuid, p_other_id uuid, p_body text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_client uuid;
  v_expert uuid;
  v_id uuid;
begin
  if not (internal.ws_setting(p_workspace_id, 'messages.enabled', 'true'))::text::boolean then
    raise exception 'Mesajlaşma bu klinikte kapalı' using errcode = 'insufficient_privilege';
  end if;
  if internal.is_my_client(p_workspace_id, p_other_id) then
    v_expert := auth.uid();
    v_client := p_other_id;
  elsif exists (select 1 from public.my_experts() m
                where m.workspace_id = p_workspace_id and m.expert_id = p_other_id) then
    if not (internal.ws_setting(p_workspace_id, 'messages.client_can_write', 'true'))::text::boolean then
      raise exception 'Bu klinikte danışanlar mesaj yazamıyor' using errcode = 'insufficient_privilege';
    end if;
    v_expert := p_other_id;
    v_client := auth.uid();
  else
    raise exception 'Bu kişiye mesaj gönderemezsiniz' using errcode = 'insufficient_privilege';
  end if;
  insert into public.messages (workspace_id, client_id, expert_id, sender_id, body)
  values (p_workspace_id, v_client, v_expert, auth.uid(), btrim(p_body))
  returning id into v_id;
  return v_id;
end $$;

-- Karşı taraftan gelen okunmamış mesajları okundu yapar.
create function public.mark_messages_read(p_other_id uuid)
returns integer
language sql security definer set search_path = '' as $$
  with u as (
    update public.messages set read_at = now()
    where read_at is null and sender_id = p_other_id
      and ((client_id = auth.uid() and expert_id = p_other_id)
           or (expert_id = auth.uid() and client_id = p_other_id))
    returning 1)
  select count(*)::integer from u;
$$;

-- ---------------------------------------------------------------------
-- Ölçek geçmişi (danışan): tarih her zaman; puan ve yanıtlar yalnız izinle.
-- ---------------------------------------------------------------------
create function public.my_assessment_history()
returns table (
  id uuid,
  instrument_id uuid,
  instrument_name text,
  instrument_version_id uuid,
  submitted_at timestamptz,
  visible boolean,
  scores jsonb,
  answers jsonb,
  definition jsonb
)
language sql stable security definer set search_path = '' as $$
  select r.id, r.instrument_id, i.name, r.instrument_version_id, r.submitted_at,
         coalesce(a.show_scores, false),
         case when coalesce(a.show_scores, false) then r.scores end,
         case when coalesce(a.show_scores, false) then r.answers end,
         case when coalesce(a.show_scores, false) then v.definition end
  from public.assessment_responses r
  join public.instruments i on i.id = r.instrument_id
  join public.instrument_versions v on v.id = r.instrument_version_id
  left join public.assignments a on a.id = r.assignment_id
  where r.client_id = (select auth.uid()) and i.purpose = 'assessment'
  order by r.submitted_at desc
  limit 200;
$$;

grant execute on function
  internal.ws_setting(uuid, text, jsonb, uuid), internal.is_my_client(uuid, uuid),
  internal.can_read_appointment(uuid), internal.appointment_conflict(uuid, uuid, timestamptz, integer, integer, uuid),
  internal.allowed_durations(uuid, uuid), internal.lock_appointment(uuid),
  public.set_availability(uuid, jsonb, text, uuid),
  public.available_slots(uuid, uuid, integer, date, integer, uuid, boolean),
  public.book_appointment(uuid, uuid, timestamptz, integer, text, uuid),
  public.reschedule_appointment(uuid, timestamptz, text), public.cancel_appointment(uuid, text),
  public.close_appointment(uuid, public.appointment_status),
  public.my_experts(), public.send_message(uuid, uuid, text), public.mark_messages_read(uuid),
  public.my_assessment_history()
to authenticated, service_role;
