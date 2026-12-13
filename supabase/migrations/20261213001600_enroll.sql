-- =====================================================================
-- Imustro v2 · Kütüphaneden haftalık programa kayıt
--
-- Personel danışanı yayındaki bir haftalık programa kaydeder: kayıt
-- "sürüyor" açılır, ilk modülün ilk haftası açık olur (danışan "Bu hafta"
-- ekranında görür). Sonraki haftalar seans akışıyla açılır.
-- Yetki: alan yöneticisi ya da kaydı kendi adına açan uzman (RLS ile aynı).
-- Tutarlılık (üyelik, yayındaki sürüm, haftalık program, seans türü,
-- danışanın tek sürmekte olan programı) mevcut tetikleyici ve indekslerde.
-- =====================================================================

create function public.enroll_in_program(
  p_workspace_id       uuid,
  p_client_id          uuid,
  p_program_version_id uuid,
  p_track_id           uuid,
  p_expert_id          uuid default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_module uuid;
  v_week   uuid;
  v_id     uuid;
begin
  if not (internal.has_ws_role(p_workspace_id, internal.manager_roles())
          or (internal.has_ws_role(p_workspace_id, '{expert}') and p_expert_id = v_uid)) then
    raise exception 'Bu danışanı programa kaydetme yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;

  select m.id into v_module from public.modules m
  where m.program_version_id = p_program_version_id order by m.position limit 1;
  select w.id into v_week from public.weeks w
  where w.module_id = v_module order by w.position limit 1;
  if v_week is null then
    raise exception 'Programda hafta yok' using errcode = 'check_violation';
  end if;

  begin
    insert into public.enrollments
      (workspace_id, client_id, expert_id, program_version_id, track_id, start_module_id, status, started_at)
    values (p_workspace_id, p_client_id, p_expert_id, p_program_version_id, p_track_id, v_module, 'active', now())
    returning id into v_id;
  exception when unique_violation then
    raise exception 'Danışanın bu alanda sürmekte olan bir programı var' using errcode = 'check_violation';
  end;

  insert into public.enrollment_weeks (enrollment_id, program_version_id, week_id, seq, state, opened_at)
  values (v_id, p_program_version_id, v_week, 1, 'open', now());
  insert into public.journey_events (enrollment_id, type, actor_id)
  values (v_id, 'enrollment.started', v_uid), (v_id, 'week.opened', v_uid);
  return v_id;
end $$;

revoke all on function public.enroll_in_program(uuid, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.enroll_in_program(uuid, uuid, uuid, uuid, uuid) to authenticated, service_role;
