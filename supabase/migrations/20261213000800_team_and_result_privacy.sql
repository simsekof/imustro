-- =====================================================================
-- Imustro v2 · Ekip ekranı ve ölçek sonucunun danışandan gizlenmesi
--
-- 1. Atama başına "puanı danışana göster" (varsayılan kapalı). Uzman
--    bunu sonradan açıp kapatabilir; karar okunurken uygulanır, yanıt
--    satırı değişmez (yanıtlar yalnız eklemeye açıktır).
-- 2. Danışan yanıt tablosunu doğrudan okumaz; kendi sonuçlarını
--    my_assessment_results() ile alır: izin yoksa puan alanı boş gelir.
-- 3. Yolculuk günlüğüne puan yazılmaz (danışan günlüğünü okuyabilir);
--    personel puanı yanıt kaydından okur.
-- 4. team_overview(): yönetici, ekibini e-postasıyla birlikte görür.
-- =====================================================================

alter table public.assignments
  add column show_scores boolean not null default false;
comment on column public.assignments.show_scores is
  'Danışan bu atamadaki ölçek puanını ve aralık etiketini görebilir mi (uzman kararı).';

-- ---------------------------------------------------------------------
-- Yanıt okuma: danışan kendi satırlarını tablodan doğrudan okuyamaz.
-- ---------------------------------------------------------------------
drop policy visible_read on public.assessment_responses;
create policy staff_read on public.assessment_responses for select to authenticated
  using (
    workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[])
    or (client_id = any ((select internal.my_clients())::uuid[])
        and workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[])));

create function public.my_assessment_results(p_workspace_id uuid default null)
returns table (
  id uuid,
  workspace_id uuid,
  instrument_id uuid,
  instrument_version_id uuid,
  assignment_id uuid,
  submitted_at timestamptz,
  scores_visible boolean,
  scores jsonb
)
language sql stable security definer set search_path = '' as $$
  select r.id, r.workspace_id, r.instrument_id, r.instrument_version_id, r.assignment_id, r.submitted_at,
         coalesce(a.show_scores, false),
         case when coalesce(a.show_scores, false) then r.scores end
  from public.assessment_responses r
  left join public.assignments a on a.id = r.assignment_id
  where r.client_id = (select auth.uid())
    and (p_workspace_id is null or r.workspace_id = p_workspace_id)
  order by r.submitted_at desc;
$$;

-- ---------------------------------------------------------------------
-- Gönderim: puan yalnız izin varsa döner; günlükte puan tutulmaz.
-- ---------------------------------------------------------------------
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
  if not internal.instrument_usable_in(p_instrument_version_id, v_ws) then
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

-- ---------------------------------------------------------------------
-- Ekip görünümü: yalnız sahip/yönetici; e-posta auth şemasından gelir.
-- ---------------------------------------------------------------------
create function public.team_overview(p_workspace_id uuid)
returns table (
  user_id uuid,
  display_name text,
  email text,
  role public.workspace_role,
  status public.member_status,
  joined_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not internal.has_ws_role(p_workspace_id, internal.manager_roles()) then
    raise exception 'Bu ekranı yalnız klinik sahibi ve yöneticisi görebilir' using errcode = 'insufficient_privilege';
  end if;
  return query
    select m.user_id, p.display_name, u.email::text, m.role, m.status, m.joined_at
    from public.workspace_members m
    join public.profiles p on p.id = m.user_id
    join auth.users u on u.id = m.user_id
    where m.workspace_id = p_workspace_id
    order by m.role, p.display_name;
end $$;

revoke all on function public.my_assessment_results(uuid) from public, anon;
revoke all on function public.team_overview(uuid) from public, anon;
grant execute on function public.my_assessment_results(uuid) to authenticated, service_role;
grant execute on function public.team_overview(uuid) to authenticated, service_role;
