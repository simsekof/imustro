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
