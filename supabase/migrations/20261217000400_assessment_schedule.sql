-- =====================================================================
-- Tekrarlı ölçek takvimi (kullanıcı kararı 2026-12-17).
--
-- "14 günde bir, 6 kez" atamasında aralık artık uygulanır:
--  * Sonraki ölçüm günü = son doldurma günü + aralık (ilk ölçüm atandığı gün açık).
--    Günler danışanın saat dilimindeki takvim günüdür. TS karşılığı:
--    packages/shared/src/assessments/schedule.ts nextDueDay (aynı test örnekleri).
--  * Günü gelmeden doldurma sunucuda reddedilir; aynı anda iki gönderim tek kayıt olur.
--  * Danışan ve uzman sonraki günü ve yapılan sayısını atama satırından okur
--    (PostgREST hesaplanan alanları: next_due, done_count).
--  * Günü geçip N gün (assessments.overdue_days) doldurulmayan ölçek uzmana
--    sorgu anında gösterilir; zamanlanmış görev yok (maliyet).
-- Yalnız ölçekler (purpose = 'assessment'); egzersiz/form atamaları eskisi gibi serbest.
-- =====================================================================

create function internal.next_due_day(p_schedule jsonb, p_created date, p_last date, p_done integer)
returns date
language sql immutable set search_path = '' as $$
  select case
    when p_schedule ->> 'type' = 'once' then case when p_done >= 1 then null else p_created end
    when p_done >= (p_schedule ->> 'times')::int then null
    when p_done = 0 or p_last is null then p_created
    else p_last + (p_schedule ->> 'everyDays')::int
  end
$$;

-- Gün sınırı danışanın saat dilimine göre (profiles.timezone; ölçek onun gününde açılır).
create function internal.user_tz(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select timezone from public.profiles where id = p_user), 'Europe/Istanbul')
$$;
create function internal.user_today(p_user uuid) returns date
language sql stable security definer set search_path = '' as $$
  select (now() at time zone internal.user_tz(p_user))::date
$$;

-- Ölçek atamasının sonraki günü ve yapılan sayısı (yetki denetimi çağırana ait).
create function internal.assignment_progress(a public.assignments,
  out next_due date, out done integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz   text;
  v_last timestamptz;
  v_purpose text;
begin
  select i.purpose into v_purpose
  from public.instrument_versions v join public.instruments i on i.id = v.instrument_id
  where v.id = a.instrument_version_id;
  select count(*), max(submitted_at) into done, v_last
  from public.assessment_responses where assignment_id = a.id;
  if a.status <> 'active' or v_purpose is distinct from 'assessment' then
    next_due := null;
    return;
  end if;
  v_tz := internal.user_tz(a.client_id);
  next_due := internal.next_due_day(a.schedule, (a.created_at at time zone v_tz)::date,
                                    (v_last at time zone v_tz)::date, done);
end $$;

create function internal.can_see_assignment(a public.assignments) returns boolean
language sql stable security definer set search_path = '' as $$
  select a.client_id = auth.uid() or a.expert_id = auth.uid()
      or a.workspace_id = any (internal.my_ws(internal.manager_roles()))
$$;

-- PostgREST hesaplanan alanları: select=...,next_due,done_count
create function public.next_due(a public.assignments) returns date
language sql stable security definer set search_path = '' as $$
  select case when internal.can_see_assignment(a)
              then (internal.assignment_progress(a)).next_due end
$$;
create function public.done_count(a public.assignments) returns integer
language sql stable security definer set search_path = '' as $$
  select case when internal.can_see_assignment(a)
              then (internal.assignment_progress(a)).done end
$$;
grant execute on function public.next_due(public.assignments), public.done_count(public.assignments)
  to authenticated;

-- Uzmanın geciken ölçekleri (kendi atamaları). Sorgu anında hesaplanır.
create function public.overdue_assessments(p_workspace_id uuid)
returns table (assignment_id uuid, client_id uuid, client_name text, instrument_name text,
               due date, days_late integer)
language sql stable security definer set search_path = '' as $$
  select a.id, a.client_id, coalesce(p.display_name, ''), i.name, x.next_due,
         internal.user_today(a.client_id) - x.next_due
  from public.assignments a
  join public.instrument_versions v on v.id = a.instrument_version_id
  join public.instruments i on i.id = v.instrument_id and i.purpose = 'assessment'
  left join public.profiles p on p.id = a.client_id
  cross join lateral internal.assignment_progress(a) x
  where a.workspace_id = p_workspace_id
    and a.status = 'active'
    and a.expert_id = auth.uid()
    and p_workspace_id = any (internal.my_ws(internal.staff_roles()))
    and x.next_due is not null
    and internal.user_today(a.client_id) - x.next_due
        >= (internal.ws_setting(a.workspace_id, 'assessments.overdue_days', '3', a.expert_id))::text::int
  order by x.next_due
$$;
grant execute on function public.overdue_assessments(uuid) to authenticated;

-- Doldurma: günü gelmeden ölçek kabul edilmez; atama satırı kilitlenir (çift gönderim).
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
  v_due  date;
begin
  if v_uid is null then raise exception 'Giriş gerekli' using errcode = 'insufficient_privilege'; end if;

  if p_assignment_id is not null then
    select * into v_asg from public.assignments where id = p_assignment_id for update;
    if not found or v_asg.client_id <> v_uid or v_asg.status <> 'active'
       or v_asg.instrument_version_id is distinct from p_instrument_version_id then
      raise exception 'Atama bulunamadı ya da bu ölçeğe ait değil' using errcode = 'check_violation';
    end if;
    v_ws := v_asg.workspace_id;
    v_show := v_asg.show_scores;
    p_enrollment_id := coalesce(p_enrollment_id, v_asg.enrollment_id);
    v_due := (internal.assignment_progress(v_asg)).next_due;
    if v_due is not null and v_due > internal.user_today(v_uid) then
      raise exception 'Bu ölçeğin sırası % tarihinde gelecek.', to_char(v_due, 'DD.MM.YYYY')
        using errcode = 'check_violation';
    end if;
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

revoke all on function public.next_due(public.assignments), public.done_count(public.assignments),
  public.overdue_assessments(uuid) from public, anon;
