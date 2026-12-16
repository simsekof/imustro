-- =====================================================================
-- Danışan ekranı "Tamamladım": yolculuk günlüğüne page.completed yazılır.
-- Hafta tekrarında yeni enrollment_weeks satırı açıldığı için ilerleme
-- o hafta denemesine bağlıdır (payload.ewId). Ayrı tablo yok.
-- =====================================================================
create function public.complete_page(p_page_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_ew  public.enrollment_weeks;
begin
  if v_uid is null then raise exception 'Giriş gerekli' using errcode = 'insufficient_privilege'; end if;
  select ew.* into v_ew
  from public.pages p
  join public.enrollment_weeks ew on ew.week_id = p.week_id and ew.state = 'open'
  join public.enrollments e on e.id = ew.enrollment_id and e.client_id = v_uid
  where p.id = p_page_id
  order by ew.seq desc limit 1;
  if not found then
    raise exception 'Bu ekran açık haftanızda değil' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.journey_events
             where enrollment_id = v_ew.enrollment_id and type = 'page.completed'
               and payload ->> 'ewId' = v_ew.id::text and payload ->> 'pageId' = p_page_id::text) then
    return;
  end if;
  insert into public.journey_events (enrollment_id, type, payload, actor_id)
  values (v_ew.enrollment_id, 'page.completed',
          jsonb_build_object('pageId', p_page_id, 'ewId', v_ew.id), v_uid);
end $$;
revoke all on function public.complete_page(uuid) from public, anon;
grant execute on function public.complete_page(uuid) to authenticated, service_role;

-- Ekrandaki form / ölçek: danışan karta dokununca kendi kaydına bağlı atama
-- yoksa açılır (uzmanın ayrıca atamasına gerek yok). Programa özel
-- hatırlatma (blok props.reminder) varsa atamaya o yazılır.
create function public.open_page_form(p_page_id uuid, p_version_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_e   public.enrollments;
  v_eid uuid;
  v_rem jsonb;
  v_id  uuid;
begin
  if v_uid is null then raise exception 'Giriş gerekli' using errcode = 'insufficient_privilege'; end if;
  select e.id, b.props -> 'reminder' into v_eid, v_rem
  from public.blocks b
  join public.pages p on p.id = b.page_id
  join public.enrollment_weeks ew on ew.week_id = p.week_id and ew.state <> 'locked'
  join public.enrollments e on e.id = ew.enrollment_id and e.client_id = v_uid
  where b.page_id = p_page_id and b.type in ('exercise', 'assessment')
    and b.props ->> 'instrumentVersionId' = p_version_id::text
  limit 1;
  if v_eid is null then
    raise exception 'Bu form açık haftanızda değil' using errcode = 'check_violation';
  end if;
  select * into v_e from public.enrollments where id = v_eid;
  select id into v_id from public.assignments
  where client_id = v_uid and enrollment_id = v_e.id and instrument_version_id = p_version_id
    and status = 'active'
  limit 1;
  if v_id is not null then return v_id; end if;
  insert into public.assignments (workspace_id, client_id, expert_id, instrument_version_id, enrollment_id, created_by)
  values (v_e.workspace_id, v_uid, v_e.expert_id, p_version_id, v_e.id, v_uid)
  returning id into v_id;
  if v_rem is not null then
    update public.assignments set reminder = v_rem where id = v_id;
  end if;
  return v_id;
end $$;
revoke all on function public.open_page_form(uuid, uuid) from public, anon;
grant execute on function public.open_page_form(uuid, uuid) to authenticated, service_role;
