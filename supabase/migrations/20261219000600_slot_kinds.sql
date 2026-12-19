-- Uygun saat türü (çevrim içi / yüz yüze / ikisi de), klinik çalışma saatleri,
-- uygulamaya katılmamış danışanın adını düzeltme ve yanlış kaydı silme.

-- ---------------------------------------------------------------------
-- 1) Uygun saat aralığına tür
-- ---------------------------------------------------------------------
alter table public.expert_availability
  add column kind text not null default 'both' check (kind in ('online', 'in_person', 'both'));

create or replace function public.set_availability(p_workspace_id uuid, p_slots jsonb, p_tz text default 'Europe/Istanbul',
                                                   p_expert_id uuid default null)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_expert uuid := coalesce(p_expert_id, auth.uid());
  v_n integer;
begin
  if not (v_expert = auth.uid() and internal.has_ws_role(p_workspace_id, internal.staff_roles())
          or internal.has_ws_role(p_workspace_id, internal.manager_roles())
          or internal.secretary_can(p_workspace_id, v_expert, 'availability')) then
    raise exception 'Bu uzmanın saatlerini düzenleme yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  if jsonb_typeof(p_slots) <> 'array' or jsonb_array_length(p_slots) > 50 then
    raise exception 'Geçersiz saat listesi' using errcode = 'check_violation';
  end if;
  if exists (select 1 from jsonb_array_elements(p_slots) s
             where coalesce(s ->> 'kind', 'both') not in ('online', 'in_person', 'both')) then
    raise exception 'Geçersiz saat türü' using errcode = 'check_violation';
  end if;
  perform now() at time zone p_tz;
  delete from public.expert_availability where expert_id = v_expert and workspace_id = p_workspace_id;
  insert into public.expert_availability (workspace_id, expert_id, weekday, start_time, end_time, tz, kind)
  select p_workspace_id, v_expert, (s ->> 'weekday')::smallint, (s ->> 'start')::time, (s ->> 'end')::time, p_tz,
         coalesce(s ->> 'kind', 'both')
  from jsonb_array_elements(p_slots) s;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ---------------------------------------------------------------------
-- 2) Klinik çalışma saatleri (boş liste = sınır yok)
-- ---------------------------------------------------------------------
create table public.workspace_hours (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  hours        jsonb not null default '[]' check (jsonb_typeof(hours) = 'array'),
  tz           text not null default 'Europe/Istanbul' check (tz ~ '^[A-Za-z_]+(/[A-Za-z_+-]+)*$'),
  updated_by   uuid references public.profiles (id) on delete set null,
  updated_at   timestamptz not null default now()
);
alter table public.workspace_hours enable row level security;
create policy member_read on public.workspace_hours for select to authenticated
  using (workspace_id = any ((select internal.my_ws('{owner,admin,expert,secretary}'))::uuid[]));
grant select on public.workspace_hours to authenticated;
grant all on public.workspace_hours to service_role;

-- Görüşme klinikte mi geçiyor: yüz yüze ya da uzman klinikten bağlanıyor.
create function internal.at_clinic(p_mode text, p_onsite boolean) returns boolean
language sql immutable as $$
  select p_mode = 'in_person' or coalesce(p_onsite, false);
$$;

-- Klinik bu aralıkta açık mı (saat girilmediyse her zaman açık)?
create function internal.clinic_open(p_ws uuid, p_start timestamptz, p_minutes integer) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.workspace_hours w
                     where w.workspace_id = p_ws and jsonb_array_length(w.hours) > 0)
      or exists (
        select 1 from public.workspace_hours w, jsonb_array_elements(w.hours) h
        where w.workspace_id = p_ws
          and (h ->> 'weekday')::integer = extract(isodow from (p_start at time zone w.tz))
          and (h ->> 'start')::time <= (p_start at time zone w.tz)::time
          and (h ->> 'end')::time >= ((p_start + make_interval(mins => p_minutes)) at time zone w.tz)::time
          and ((p_start + make_interval(mins => p_minutes)) at time zone w.tz)::date
              = (p_start at time zone w.tz)::date);
$$;

create function public.set_clinic_hours(p_workspace_id uuid, p_hours jsonb,
                                        p_tz text default 'Europe/Istanbul')
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not internal.has_ws_role(p_workspace_id, internal.manager_roles()) then
    raise exception 'Yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  if jsonb_typeof(coalesce(p_hours, '[]')) <> 'array' or jsonb_array_length(coalesce(p_hours, '[]')) > 50
     or exists (select 1 from jsonb_array_elements(coalesce(p_hours, '[]')) h
                where (h ->> 'weekday')::integer not between 1 and 7
                   or (h ->> 'end')::time <= (h ->> 'start')::time) then
    raise exception 'Geçersiz çalışma saati' using errcode = 'check_violation';
  end if;
  perform now() at time zone p_tz;
  insert into public.workspace_hours (workspace_id, hours, tz, updated_by)
  values (p_workspace_id, coalesce(p_hours, '[]'), p_tz, auth.uid())
  on conflict (workspace_id) do update
    set hours = excluded.hours, tz = excluded.tz, updated_by = excluded.updated_by, updated_at = now();
end $$;

-- Tek denetim noktası: klinikte geçen randevu ve istek klinik saatleri içinde olmalı.
-- (Klinik dışından çevrim içi görüşme etkilenmez.)
create function internal.check_clinic_hours() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'appointments' and new.status::text <> 'scheduled' then return new; end if;
  if tg_table_name = 'appointment_requests' and new.status::text <> 'pending' then return new; end if;
  if tg_op = 'UPDATE' and (new.starts_at, new.duration_min, new.mode, new.onsite)
       is not distinct from (old.starts_at, old.duration_min, old.mode, old.onsite) then
    return new;
  end if;
  if internal.at_clinic(new.mode, new.onsite)
     and not internal.clinic_open(new.workspace_id, new.starts_at, new.duration_min) then
    raise exception 'Klinik bu saatte kapalı' using errcode = 'exclusion_violation';
  end if;
  return new;
end $$;
create trigger appointments_clinic_hours before insert or update on public.appointments
  for each row execute function internal.check_clinic_hours();
create trigger appointment_requests_clinic_hours before insert or update on public.appointment_requests
  for each row execute function internal.check_clinic_hours();

-- ---------------------------------------------------------------------
-- 3) Boş saatler: tür ve klinik saatleri; danışan isterken / ertelerken türe göre
-- ---------------------------------------------------------------------
create or replace function public.available_slots(p_expert_id uuid, p_workspace_id uuid, p_duration integer,
                                       p_from date default current_date, p_days integer default 14,
                                       p_except uuid default null, p_any boolean default false,
                                       p_mode text default null, p_onsite boolean default null)
returns setof timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare
  v_buffer integer := (internal.ws_setting(p_workspace_id, 'sessions.expert_buffer_minutes', '10', p_expert_id))::text::integer;
  v_notice integer := (internal.ws_setting(p_workspace_id, 'sessions.client_change_min_hours', '0'))::text::integer;
  v_staff boolean;
  v_is_client boolean;
  v_room boolean;
  v_clinic boolean;
  v_tz text := coalesce((select tz from public.expert_availability where expert_id = p_expert_id
                         and workspace_id = p_workspace_id limit 1), 'Europe/Istanbul');
  v_qs time := (internal.ws_setting(p_workspace_id, 'notifications.quiet_end', '"08:00"') #>> '{}')::time;
  v_qe time := (internal.ws_setting(p_workspace_id, 'notifications.quiet_start', '"22:00"') #>> '{}')::time;
  v_earliest timestamptz;
  d date;
  r record;
  t timestamptz;
begin
  v_staff := internal.has_ws_role(p_workspace_id, internal.staff_roles())
             or internal.secretary_covers(p_workspace_id, p_expert_id);
  v_is_client := not v_staff and internal.is_member_as(p_workspace_id, auth.uid(), '{client}');
  if not (v_staff or (v_is_client and internal.is_my_expert(p_workspace_id, p_expert_id))) then
    raise exception 'Bu uzmanın takvimini görme yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  if p_days < 1 or p_days > 60 then p_days := 14; end if;
  v_room := p_mode is not null and internal.room_needed(p_workspace_id, p_mode,
              internal.normalize_onsite(p_workspace_id, p_expert_id, p_mode, p_onsite));
  -- Klinikte geçecek görüşme (yüz yüze ya da klinikten çevrim içi) klinik saatlerine uyar.
  v_clinic := p_mode is not null and internal.at_clinic(p_mode,
              internal.normalize_onsite(p_workspace_id, p_expert_id, p_mode, p_onsite));
  v_earliest := now() + make_interval(hours => case when v_is_client then v_notice else 0 end);
  for d in select generate_series(p_from, p_from + (p_days - 1), interval '1 day')::date loop
    for r in
      select a.start_time, a.end_time from public.expert_availability a
      where a.expert_id = p_expert_id and a.workspace_id = p_workspace_id
        and a.weekday = extract(isodow from d) and not (p_any and not v_is_client)
        -- Saat türü: tür sorulmadıysa hepsi; sorulduysa o tür ya da "ikisi de".
        and (p_mode is null or a.kind = 'both' or a.kind = p_mode)
      union all
      select v_qs, v_qe where p_any and not v_is_client
      order by 1
    loop
      t := (d + r.start_time) at time zone v_tz;
      while t + make_interval(mins => p_duration) <= (d + r.end_time) at time zone v_tz loop
        if t >= v_earliest and not internal.appointment_conflict(p_expert_id, null, t, p_duration, v_buffer, p_except)
           and (not v_clinic or internal.clinic_open(p_workspace_id, t, p_duration))
           and (not v_room or internal.pick_room(p_workspace_id, p_expert_id, t, p_duration, p_except, null) is not null) then
          return next t;
        end if;
        t := t + interval '15 minutes';
      end loop;
    end loop;
  end loop;
end $$;

create or replace function public.reschedule_appointment(p_id uuid, p_starts_at timestamptz, p_note text default '')
returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.appointments;
  v_client boolean;
  v_room uuid;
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
                     (p_starts_at at time zone 'UTC')::date - 1, 3, a.id, false, a.mode, a.onsite) s
                   where s = p_starts_at)
       or internal.appointment_conflict(a.expert_id, a.client_id, p_starts_at, a.duration_min, 0, a.id) then
      raise exception 'Bu saat uygun değil' using errcode = 'exclusion_violation';
    end if;
  elsif internal.appointment_conflict(a.expert_id, a.client_id, p_starts_at, a.duration_min,
          (internal.ws_setting(a.workspace_id, 'sessions.expert_buffer_minutes', '10', a.expert_id))::text::integer, a.id) then
    raise exception 'Bu saat dolu' using errcode = 'exclusion_violation';
  end if;
  -- Oda yeniden denetlenir: şimdiki oda boşsa kalır, değilse başka boş oda.
  v_room := internal.resolve_room(a.workspace_id, a.expert_id, internal.room_needed(a.workspace_id, a.mode, a.onsite),
                                  null, p_starts_at, a.duration_min, a.id, null, a.room_id);
  update public.appointments set starts_at = p_starts_at, room_id = v_room, updated_at = now() where id = a.id;
  insert into public.appointment_events (appointment_id, workspace_id, actor_id, kind, old_starts_at, new_starts_at, note)
  values (a.id, a.workspace_id, auth.uid(), 'rescheduled', a.starts_at, p_starts_at, left(coalesce(p_note, ''), 1000));
end $$;

create or replace function public.request_appointment(p_workspace_id uuid, p_expert_id uuid, p_starts_at timestamptz,
                                           p_duration integer, p_note text default '',
                                           p_mode text default 'online')
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_rules jsonb;
  v_me uuid := auth.uid();
  v_mode text := internal.ensure_mode(coalesce(p_mode, 'online'));
  v_onsite boolean;
  v_room uuid;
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
                   ((p_starts_at at time zone 'UTC')::date - 1), 3, null, false, v_mode) s
                 where s = p_starts_at)
     or internal.appointment_conflict(p_expert_id, v_me, p_starts_at, p_duration, 0, null) then
    raise exception 'Bu saat uygun değil' using errcode = 'exclusion_violation';
  end if;
  v_onsite := internal.normalize_onsite(p_workspace_id, p_expert_id, v_mode, null);
  v_room := internal.resolve_room(p_workspace_id, p_expert_id, internal.room_needed(p_workspace_id, v_mode, v_onsite),
                                  null, p_starts_at, p_duration, null, null);
  if v_rules ->> 'mode' = 'direct' then
    v_id := internal.insert_appointment(p_workspace_id, p_expert_id, v_me, p_starts_at, p_duration, p_note, v_me,
                                        v_mode, v_onsite, v_room);
    return jsonb_build_object('kind', 'appointment', 'id', v_id);
  end if;
  insert into public.appointment_requests (workspace_id, expert_id, client_id, starts_at, duration_min,
                                           requested_by, note, expires_at, mode, onsite, room_id)
  values (p_workspace_id, p_expert_id, v_me, p_starts_at, p_duration, 'client', left(coalesce(p_note, ''), 1000),
          least(p_starts_at, now() + make_interval(hours => (v_rules ->> 'requestHours')::integer)),
          v_mode, v_onsite, v_room)
  returning id into v_id;
  return jsonb_build_object('kind', 'request', 'id', v_id);
end $$;

-- ---------------------------------------------------------------------
-- 4) Uygulamaya katılmamış danışan: adı düzelt, yanlış kaydı sil
-- ---------------------------------------------------------------------
-- Yönetici, danışanın uzmanı ya da danışan ekleyebilen ve bu danışana bakan sekreter.
create function internal.placeholder_manage_ok(p_ws uuid, p_client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.placeholder_clients p where p.user_id = p_client and p.workspace_id = p_ws)
     and (internal.has_ws_role(p_ws, internal.manager_roles())
          or (internal.has_ws_role(p_ws, internal.staff_roles())
              and (select auth.uid()) = any (internal.client_experts(p_ws, p_client)))
          or (internal.secretary_ws_can(p_ws, 'clients') and internal.secretary_client_ok(p_ws, p_client)));
$$;

create function public.rename_placeholder_client(p_workspace_id uuid, p_client_id uuid, p_name text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
begin
  if not internal.placeholder_manage_ok(p_workspace_id, p_client_id) then
    raise exception 'Bu kaydı düzenleyemezsiniz (danışan uygulamaya katılmışsa adını kendisi değiştirir)'
      using errcode = 'insufficient_privilege';
  end if;
  if char_length(v_name) not between 2 and 120 then
    raise exception 'Ad soyad yazın' using errcode = 'check_violation';
  end if;
  update public.profiles set display_name = v_name where id = p_client_id;
  update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}') || jsonb_build_object('display_name', v_name)
  where id = p_client_id;
end $$;

-- Geçmiş görüşmesi (yapıldı / gelmedi) olan kayıt silinmez; ileri randevular, atamalar ve davet kodu
-- kayıtla birlikte silinir. Döner: silinen ileri randevu sayısı.
create function public.delete_placeholder_client(p_workspace_id uuid, p_client_id uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
begin
  if not internal.placeholder_manage_ok(p_workspace_id, p_client_id) then
    raise exception 'Bu kaydı silemezsiniz' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from public.appointments a
             where a.client_id = p_client_id and a.status in ('completed', 'no_show')) then
    raise exception 'Bu danışanla yapılmış görüşme var; kayıt silinemez' using errcode = 'check_violation';
  end if;
  select count(*) into v_n from public.appointments a
  where a.client_id = p_client_id and a.status = 'scheduled' and a.starts_at > now();
  -- Randevu geçmişi (yalnız eklemeye açık) bu yanlış kayıtla birlikte gider.
  perform set_config('imustro.purge', 'on', true);
  delete from public.appointments where client_id = p_client_id;
  delete from public.appointment_requests where client_id = p_client_id;
  delete from public.assignments where client_id = p_client_id;
  delete from public.enrollments where client_id = p_client_id;
  delete from auth.users where id = p_client_id;
  perform set_config('imustro.purge', 'off', true);
  return v_n;
end $$;

revoke all on function public.set_clinic_hours(uuid, jsonb, text), public.rename_placeholder_client(uuid, uuid, text),
  public.delete_placeholder_client(uuid, uuid) from public, anon;
grant execute on function public.set_clinic_hours(uuid, jsonb, text), public.rename_placeholder_client(uuid, uuid, text),
  public.delete_placeholder_client(uuid, uuid) to authenticated, service_role;
revoke all on function internal.check_clinic_hours(), internal.placeholder_manage_ok(uuid, uuid) from public;
grant execute on function internal.at_clinic(text, boolean), internal.clinic_open(uuid, timestamptz, integer),
  internal.placeholder_manage_ok(uuid, uuid) to authenticated, service_role;
