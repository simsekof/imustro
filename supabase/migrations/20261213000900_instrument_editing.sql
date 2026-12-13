-- =====================================================================
-- Imustro v2 · Ölçek düzenleme akışı
--
-- • copyable: kütüphane ölçeği kliniğe kopyalanıp uyarlanabilir mi?
--   Lisanslı ölçekler (izin yalnız "olduğu gibi kullanım" içinse) false:
--   klinik ölçeği kullanır, atar, puanlar; ama kopyalayıp değiştiremez.
-- • source_version_id: kopyanın kökeni (lisans ve köken izi).
-- • new_instrument_draft: yayındaki sürümden yeni taslak açar.
-- • publish_instrument_version: eski sürümü arşivler, taslağı yayınlar
--   (tek işlemde; aynı anda tek yayındaki sürüm kuralı korunur).
-- =====================================================================

alter table public.instruments
  add column copyable boolean not null default true,
  add column source_version_id uuid references public.instrument_versions (id) on delete set null;

create function public.copy_instrument_to_workspace(p_source_version_id uuid, p_target_workspace_id uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_src  record;
  v_code text;
  v_inst uuid;
  v_ver  uuid;
begin
  select v.id, v.status, v.definition, i.code, i.name, i.description, i.visibility, i.workspace_id,
         i.copyable, i.license_note
    into v_src
  from public.instrument_versions v join public.instruments i on i.id = v.instrument_id
  where v.id = p_source_version_id;
  if not found then raise exception 'Ölçek sürümü bulunamadı' using errcode = 'check_violation'; end if;

  if (select auth.uid()) is not null and not internal.is_platform_admin() then
    if not internal.has_ws_role(p_target_workspace_id, internal.staff_roles()) then
      raise exception 'Hedef çalışma alanında yetkiniz yok' using errcode = 'insufficient_privilege';
    end if;
    if not internal.has_ws_role(v_src.workspace_id, internal.staff_roles()) then
      if not (v_src.visibility = 'library' and v_src.status = 'published') then
        raise exception 'Bu ölçek kopyalanamaz' using errcode = 'insufficient_privilege';
      end if;
      if not v_src.copyable then
        raise exception 'Bu ölçek lisans gereği kopyalanamaz; olduğu gibi kullanabilirsiniz'
          using errcode = 'insufficient_privilege';
      end if;
    end if;
  end if;

  v_code := v_src.code;
  while exists (select 1 from public.instruments where workspace_id = p_target_workspace_id and code = v_code) loop
    v_code := left(v_src.code, 58) || '_' || (coalesce(substring(v_code from '_(\d+)$')::int, 1) + 1);
  end loop;

  insert into public.instruments
    (workspace_id, code, name, description, visibility, license_note, source_version_id, created_by)
  values (p_target_workspace_id, v_code, v_src.name, v_src.description, 'private', v_src.license_note,
          v_src.id, (select auth.uid()))
  returning id into v_inst;
  insert into public.instrument_versions (instrument_id, version, definition)
  values (v_inst, 1, v_src.definition)
  returning id into v_ver;
  return v_ver;
end $$;

-- Yayındaki (yoksa en son) sürümden yeni taslak; taslak zaten varsa onu döndürür.
create function public.new_instrument_draft(p_instrument_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_ws  uuid;
  v_id  uuid;
  v_def jsonb;
  v_n   integer;
begin
  select workspace_id into v_ws from public.instruments where id = p_instrument_id;
  if v_ws is null then raise exception 'Ölçek bulunamadı' using errcode = 'check_violation'; end if;
  if (select auth.uid()) is not null and not internal.has_ws_role(v_ws, internal.staff_roles()) then
    raise exception 'Bu ölçeği düzenleme yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  select id into v_id from public.instrument_versions where instrument_id = p_instrument_id and status = 'draft'
  order by version desc limit 1;
  if v_id is not null then return v_id; end if;
  select definition into v_def from public.instrument_versions where instrument_id = p_instrument_id
  order by (status = 'published') desc, version desc limit 1;
  select coalesce(max(version), 0) + 1 into v_n from public.instrument_versions where instrument_id = p_instrument_id;
  insert into public.instrument_versions (instrument_id, version, definition)
  values (p_instrument_id, v_n, coalesce(v_def, '{"items":[]}'::jsonb))
  returning id into v_id;
  return v_id;
end $$;

create function public.publish_instrument_version(p_version_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_inst uuid;
  v_ws   uuid;
begin
  select v.instrument_id, i.workspace_id into v_inst, v_ws
  from public.instrument_versions v join public.instruments i on i.id = v.instrument_id
  where v.id = p_version_id and v.status = 'draft';
  if v_inst is null then raise exception 'Yayınlanacak taslak bulunamadı' using errcode = 'check_violation'; end if;
  if (select auth.uid()) is not null and not internal.has_ws_role(v_ws, internal.staff_roles()) then
    raise exception 'Bu ölçeği yayınlama yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  -- Eski sürüm arşive: yapılmış ölçümler onunla okunmaya devam eder.
  update public.instrument_versions set status = 'archived'
  where instrument_id = v_inst and status = 'published';
  update public.instrument_versions set status = 'published' where id = p_version_id;
end $$;

-- Yeni sürüm yayınlanınca süren atamalar eski (arşiv) sürümle tamamlanabilir.
create or replace function public.submit_assessment(
  p_instrument_version_id uuid,
  p_answers jsonb,
  p_assignment_id uuid default null,
  p_enrollment_id uuid default null,
  p_workspace_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := (select auth.uid());
  v_ws   uuid := p_workspace_id;
  v_def  jsonb;
  v_inst uuid;
  v_asg  public.assignments;
  v_scores jsonb;
  v_id   uuid;
  v_show boolean := false;
begin
  if v_uid is null then raise exception 'Giriş gerekli' using errcode = 'insufficient_privilege'; end if;

  if p_assignment_id is not null then
    select * into v_asg from public.assignments where id = p_assignment_id;
    if not found or v_asg.client_id <> v_uid or v_asg.status <> 'active'
       or v_asg.instrument_version_id is distinct from p_instrument_version_id then
      raise exception 'Atama bulunamadı ya da bu ölçeğe ait değil' using errcode = 'check_violation';
    end if;
    v_ws := v_asg.workspace_id;
    v_show := v_asg.show_scores;
    p_enrollment_id := coalesce(p_enrollment_id, v_asg.enrollment_id);
  end if;
  if p_enrollment_id is not null then
    select workspace_id into v_ws from public.enrollments
    where id = p_enrollment_id and client_id = v_uid and (v_ws is null or workspace_id = v_ws);
    if not found then raise exception 'Kayıt bulunamadı' using errcode = 'check_violation'; end if;
  end if;
  if v_ws is null or not internal.is_member_as(v_ws, v_uid, '{client}') then
    raise exception 'Bu çalışma alanında danışan değilsiniz' using errcode = 'insufficient_privilege';
  end if;
  -- Atamalı ölçüm, atamadaki sürümle sürer (sonradan yeni sürüm yayınlansa da
  -- seri aynı sorularla tamamlanır; atama açılırken sürüm yayındaydı).
  if v_asg.id is null and not internal.instrument_usable_in(p_instrument_version_id, v_ws) then
    raise exception 'Ölçek bu çalışma alanında kullanılamaz' using errcode = 'check_violation';
  end if;

  select v.definition, v.instrument_id into v_def, v_inst
  from public.instrument_versions v where v.id = p_instrument_version_id;
  v_scores := internal.score_response(v_def, p_answers);

  insert into public.assessment_responses
    (workspace_id, client_id, instrument_version_id, instrument_id, assignment_id, enrollment_id, answers, scores)
  values (v_ws, v_uid, p_instrument_version_id, v_inst, p_assignment_id, p_enrollment_id, p_answers, v_scores)
  returning id into v_id;

  if v_asg.id is not null and (v_asg.schedule ->> 'type' = 'once'
      or (select count(*) from public.assessment_responses where assignment_id = v_asg.id)
         >= (v_asg.schedule ->> 'times')::int) then
    update public.assignments set status = 'completed' where id = v_asg.id;
  end if;

  if p_enrollment_id is not null then
    insert into public.journey_events (enrollment_id, type, payload, actor_id)
    values (p_enrollment_id, 'assessment.completed',
            jsonb_build_object('responseId', v_id, 'instrumentId', v_inst), v_uid);
  end if;

  return jsonb_build_object('responseId', v_id, 'scoresVisible', v_show,
                            'scores', case when v_show then v_scores end);
end $$;

revoke all on function public.copy_instrument_to_workspace(uuid, uuid) from public, anon;
revoke all on function public.new_instrument_draft(uuid) from public, anon;
revoke all on function public.publish_instrument_version(uuid) from public, anon;
grant execute on function public.copy_instrument_to_workspace(uuid, uuid) to authenticated, service_role;
grant execute on function public.new_instrument_draft(uuid) to authenticated, service_role;
grant execute on function public.publish_instrument_version(uuid) to authenticated, service_role;
