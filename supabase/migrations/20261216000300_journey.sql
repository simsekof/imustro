-- =====================================================================
-- Danışan yolculuğu: hafta ilerletme (seansa bağlı / takvim), hafta
-- tekrarı, ölçek sonrası kurallar, egzersiz içeriği, örnek veri düzeltmesi.
--
-- Maliyet: zamanlayıcı yok. Takvimle açılan haftalar danışan ya da uzman
-- ekranı açtığında (sync_weeks) tembel olarak ilerletilir.
-- =====================================================================

-- Programdaki bir sonraki hafta (modül sırası, sonra hafta sırası).
create function internal.next_week(p_version uuid, p_week uuid) returns uuid
language sql stable set search_path = '' as $$
  with o as (
    select w.id, row_number() over (order by m.position, w.position) as n
    from public.weeks w join public.modules m on m.id = w.module_id
    where w.program_version_id = p_version)
  select o2.id from o o1 join o o2 on o2.n = o1.n + 1 where o1.id = p_week;
$$;

-- Açık haftayı kapatır; tekrar ise aynı haftayı, değilse sonrakini açar.
-- Son hafta bittiyse kayıt tamamlanır. Yetki kontrolü çağıranda.
create function internal.advance_week(p_enrollment uuid, p_repeat boolean, p_actor uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_e    public.enrollments;
  v_ew   public.enrollment_weeks;
  v_next uuid;
  v_free int;
begin
  select * into v_e from public.enrollments where id = p_enrollment for update;
  select * into v_ew from public.enrollment_weeks
  where enrollment_id = p_enrollment and state = 'open' order by seq desc limit 1;
  if v_ew.id is null then raise exception 'Açık hafta yok' using errcode = 'check_violation'; end if;

  if p_repeat then
    v_free := coalesce(
      (select (value #>> '{}')::int from public.settings
       where key = 'enrollment.free_week_repeats' and valid_from <= now()
         and (valid_to is null or valid_to > now())
         and ((scope = 'workspace' and workspace_id = v_e.workspace_id) or scope = 'global')
       order by (scope = 'workspace') desc, valid_from desc limit 1), 1);
    update public.enrollment_weeks set state = 'repeat', closed_at = now() where id = v_ew.id;
    insert into public.enrollment_weeks
      (enrollment_id, program_version_id, week_id, seq, attempt, state, repeat_paid, opened_at)
    values (p_enrollment, v_ew.program_version_id, v_ew.week_id, v_ew.seq + 1, v_ew.attempt + 1,
            'open', v_e.repeats_used >= v_free, now());
    update public.enrollments set repeats_used = repeats_used + 1 where id = p_enrollment;
    insert into public.journey_events (enrollment_id, type, payload, actor_id)
    values (p_enrollment, 'week.repeated', jsonb_build_object('weekId', v_ew.week_id), p_actor);
    return 'repeated';
  end if;

  update public.enrollment_weeks set state = 'goals_met', closed_at = now() where id = v_ew.id;
  v_next := internal.next_week(v_ew.program_version_id, v_ew.week_id);
  if v_next is null then
    update public.enrollments set status = 'completed' where id = p_enrollment;
    insert into public.journey_events (enrollment_id, type, actor_id)
    values (p_enrollment, 'enrollment.completed', p_actor);
    return 'completed';
  end if;
  insert into public.enrollment_weeks (enrollment_id, program_version_id, week_id, seq, state, opened_at)
  values (p_enrollment, v_ew.program_version_id, v_next, v_ew.seq + 1, 'open', now());
  insert into public.journey_events (enrollment_id, type, payload, actor_id)
  values (p_enrollment, 'week.opened', jsonb_build_object('weekId', v_next), p_actor);
  return 'opened';
end $$;

-- Uzman / yönetici: seans sonrası "sonraki haftayı aç" ya da "haftayı tekrarla".
create function public.advance_week(p_enrollment_id uuid, p_repeat boolean default false)
returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.enrollments e where e.id = p_enrollment_id and e.status = 'active'
                 and (internal.has_ws_role(e.workspace_id, internal.manager_roles())
                      or e.expert_id = (select auth.uid()))) then
    raise exception 'Bu kaydı ilerletme yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  return internal.advance_week(p_enrollment_id, p_repeat, (select auth.uid()));
end $$;

-- Takvimle açılan programlar: süresi gelen haftaları açar (tembel, tekrarsız).
-- p_enrollment_id boşsa çağıranın danışan olduğu tüm kayıtlar.
create function public.sync_weeks(p_enrollment_id uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  r record;
  v_every int;
  v_opened timestamptz;
  v_n int := 0;
begin
  if v_uid is null then raise exception 'Giriş gerekli' using errcode = 'insufficient_privilege'; end if;
  for r in
    select e.id, v.unlock from public.enrollments e
    join public.program_versions v on v.id = e.program_version_id
    where e.status = 'active' and v.unlock ->> 'mode' = 'calendar'
      and ((p_enrollment_id is null and e.client_id = v_uid)
           or (e.id = p_enrollment_id and internal.can_read_enrollment(e.id)))
  loop
    v_every := (r.unlock ->> 'everyDays')::int;
    loop
      select opened_at into v_opened from public.enrollment_weeks
      where enrollment_id = r.id and state = 'open' order by seq desc limit 1;
      exit when v_opened is null or v_opened + make_interval(days => v_every) > now();
      perform internal.advance_week(r.id, false, null);
      -- Gecikmeli açılışta haftalar takvim gününe hizalı kalsın.
      update public.enrollment_weeks set opened_at = v_opened + make_interval(days => v_every)
      where enrollment_id = r.id and state = 'open';
      v_n := v_n + 1;
      exit when v_n > 60;
    end loop;
  end loop;
  return v_n;
end $$;

-- ---------------------------------------------------------------------
-- Kurallar: ölçek kaydedilince programın kuralları sunucuda değerlendirilir.
-- Olgular: assessment.<kod>.score (toplam) ve assessment.<kod>.<alt ölçek>.
-- ---------------------------------------------------------------------
create function internal.eval_condition(c jsonb, f jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  v jsonb;
  x jsonb;
begin
  if c ? 'all' then
    for x in select jsonb_array_elements(c -> 'all') loop
      if not internal.eval_condition(x, f) then return false; end if;
    end loop;
    return true;
  elsif c ? 'any' then
    for x in select jsonb_array_elements(c -> 'any') loop
      if internal.eval_condition(x, f) then return true; end if;
    end loop;
    return false;
  elsif c ? 'not' then
    return not internal.eval_condition(c -> 'not', f);
  end if;
  v := f -> (c ->> 'fact');
  if c ->> 'op' = 'exists' then return v is not null; end if;
  if v is null then return false; end if;
  return case c ->> 'op'
    when 'eq'  then v = c -> 'value'
    when 'neq' then v <> c -> 'value'
    when 'in'  then (c -> 'value') @> jsonb_build_array(v)
    when 'gt'  then jsonb_typeof(v) = 'number' and v::numeric >  (c ->> 'value')::numeric
    when 'gte' then jsonb_typeof(v) = 'number' and v::numeric >= (c ->> 'value')::numeric
    when 'lt'  then jsonb_typeof(v) = 'number' and v::numeric <  (c ->> 'value')::numeric
    when 'lte' then jsonb_typeof(v) = 'number' and v::numeric <= (c ->> 'value')::numeric
    else false end;
end $$;

create function internal.apply_assessment_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_code text;
  v_ver  uuid;
  f jsonb := '{}';
  k text;
  r record;
  a jsonb;
begin
  if new.enrollment_id is null then return new; end if;
  select code into v_code from public.instruments where id = new.instrument_id;
  select program_version_id into v_ver from public.enrollments where id = new.enrollment_id;
  if new.scores ? 'total' then
    f := f || jsonb_build_object('assessment.' || v_code || '.score', new.scores -> 'total');
  end if;
  for k in select jsonb_object_keys(coalesce(new.scores -> 'subscales', '{}')) loop
    f := f || jsonb_build_object('assessment.' || v_code || '.' || k, new.scores #> array['subscales', k]);
  end loop;
  for r in select * from public.rules
           where program_version_id = v_ver and enabled and trigger_event = 'assessment_completed'
             and (trigger_ref is null or trigger_ref = v_code)
           order by priority, id loop
    continue when not internal.eval_condition(r.condition, f);
    for a in select jsonb_array_elements(r.actions) loop
      insert into public.journey_events (enrollment_id, type, payload)
      values (new.enrollment_id,
              case a ->> 'type'
                when 'show_page' then 'page.shown' when 'skip_page' then 'page.skipped'
                when 'alert_expert' then 'expert.alert' when 'set_flag' then 'flag.set'
                else 'rule.action' end,
              a || jsonb_build_object('ruleId', r.id, 'responseId', new.id));
    end loop;
  end loop;
  return new;
end $$;
create trigger assessment_responses_rules after insert on public.assessment_responses
  for each row execute function internal.apply_assessment_rules();

-- ---------------------------------------------------------------------
-- Egzersiz içeriği: haftasındaki ekranda egzersiz bloğu olan danışan,
-- o egzersizin ekranlarını okur (doğrudan tablo erişimi açılmaz).
-- ---------------------------------------------------------------------
create function internal.my_practice_enrollment(p_version uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select e.id from public.blocks b
  join public.pages p on p.id = b.page_id
  join public.enrollment_weeks ew on ew.week_id = p.week_id and ew.state <> 'locked'
  join public.enrollments e on e.id = ew.enrollment_id and e.client_id = (select auth.uid())
  where b.type = 'practice' and b.props ->> 'programVersionId' = p_version::text
  limit 1;
$$;

create function public.practice_content(p_program_version_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if internal.my_practice_enrollment(p_program_version_id) is null then
    raise exception 'Bu egzersiz programınızda değil' using errcode = 'check_violation';
  end if;
  return (
    select jsonb_build_object('title', pr.name, 'pages', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'blocks', coalesce((
               select jsonb_agg(jsonb_build_object('type', b.type, 'position', b.position, 'props', b.props)
                                order by b.position)
               from public.blocks b where b.page_id = p.id), '[]'))
             order by m.position, w.position, d.position nulls last, p.position)
      from public.pages p
      join public.weeks w on w.id = p.week_id
      join public.modules m on m.id = w.module_id
      left join public.days d on d.id = p.day_id
      where p.program_version_id = v.id), '[]'))
    from public.program_versions v join public.programs pr on pr.id = v.program_id
    where v.id = p_program_version_id);
end $$;

-- Ekrandaki form: haftadaki ekranda ya da haftadaki bir egzersizin ekranında olabilir.
create or replace function public.open_page_form(p_page_id uuid, p_version_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_e   public.enrollments;
  v_eid uuid;
  v_rem jsonb;
  v_pv  uuid;
  v_id  uuid;
begin
  if v_uid is null then raise exception 'Giriş gerekli' using errcode = 'insufficient_privilege'; end if;
  select b.props -> 'reminder', b.program_version_id into v_rem, v_pv
  from public.blocks b
  where b.page_id = p_page_id and b.type in ('exercise', 'assessment')
    and b.props ->> 'instrumentVersionId' = p_version_id::text
  limit 1;
  if v_pv is not null then
    select e.id into v_eid
    from public.pages p
    join public.enrollment_weeks ew on ew.week_id = p.week_id and ew.state <> 'locked'
    join public.enrollments e on e.id = ew.enrollment_id and e.client_id = v_uid
    where p.id = p_page_id limit 1;
    v_eid := coalesce(v_eid, internal.my_practice_enrollment(v_pv));
  end if;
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

revoke all on function public.advance_week(uuid, boolean) from public, anon;
revoke all on function public.sync_weeks(uuid) from public, anon;
revoke all on function public.practice_content(uuid) from public, anon;
grant execute on function public.advance_week(uuid, boolean) to authenticated, service_role;
grant execute on function public.sync_weeks(uuid) to authenticated, service_role;
grant execute on function public.practice_content(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Örnek veri düzeltmesi (yalnız test verisinde eşleşme olur; gerçek içerik
-- "test/" anahtarı ya da eski exerciseCode taşımaz). Yayınlanmış sürüm
-- kilidi bu tek seferlik düzeltme için kısa süre kapatılır.
-- ---------------------------------------------------------------------
alter table public.blocks disable trigger user;
update public.blocks b
set props = (b.props - 'exerciseCode') || jsonb_build_object('instrumentVersionId', (
  select v.id from public.instrument_versions v join public.instruments i on i.id = v.instrument_id
  where i.code = b.props ->> 'exerciseCode' and v.status = 'published'
  order by v.version desc limit 1))
where b.type = 'exercise' and b.props ? 'exerciseCode' and not b.props ? 'instrumentVersionId'
  and exists (select 1 from public.instruments i join public.instrument_versions v on v.instrument_id = i.id
              where i.code = b.props ->> 'exerciseCode' and v.status = 'published');
update public.blocks
set type = 'text',
    props = jsonb_build_object('md', case type when 'video' then 'Örnek ekran: buraya panelden bir video eklenecek.'
                                               else 'Örnek ekran: buraya panelden bir ses kaydı eklenecek.' end)
where type in ('video', 'audio') and props ->> 'assetKey' like 'test/%';
alter table public.blocks enable trigger user;
