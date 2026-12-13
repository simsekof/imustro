-- =====================================================================
-- Imustro v2 · Danışan süreci: program kaydı, haftalar, yolculuk günlüğü,
-- tekil atamalar (egzersiz / ölçek), ölçek yanıtları ve puanlar.
-- =====================================================================

create type public.enrollment_status as enum
  ('pending_intake', 'pending_payment', 'active', 'frozen', 'completed', 'cancelled');
create type public.enrollment_week_state as enum
  ('locked', 'open', 'session_done', 'goals_met', 'repeat');
create type public.assignment_status as enum ('active', 'completed', 'cancelled');

-- İçerik bir çalışma alanında kullanılabilir mi: kendi içeriği ya da yayındaki kütüphane içeriği.
create function internal.version_usable_in(p_version uuid, p_ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.program_versions v join public.programs p on p.id = v.program_id
    where v.id = p_version and v.status = 'published'
      and (p.workspace_id = p_ws or p.visibility = 'library')
  );
$$;

create function internal.instrument_usable_in(p_version uuid, p_ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.instrument_versions v join public.instruments i on i.id = v.instrument_id
    where v.id = p_version and v.status = 'published'
      and (i.workspace_id = p_ws or i.visibility = 'library')
  );
$$;

-- ---------------------------------------------------------------------
-- Program kaydı (course türü, haftalık ilerleme)
-- ---------------------------------------------------------------------
create table public.enrollments (
  id                 uuid primary key default gen_random_uuid(),
  workspace_id       uuid not null references public.workspaces (id) on delete cascade,
  client_id          uuid not null references public.profiles (id) on delete restrict,
  -- Danışan seçer ya da yönetici atar (o zamana kadar boş).
  expert_id          uuid references public.profiles (id) on delete restrict,
  program_version_id uuid not null references public.program_versions (id) on delete restrict,
  track_id           uuid not null references public.tracks (id) on delete restrict,
  -- Varsayılan ilk modül; dönen danışan ileri modülden başlayabilir.
  start_module_id    uuid not null,
  project_id         uuid,
  status             public.enrollment_status not null default 'pending_intake',
  repeats_used       integer not null default 0 check (repeats_used >= 0),
  started_at         timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  foreign key (start_module_id, program_version_id)
    references public.modules (id, program_version_id),
  foreign key (project_id, workspace_id) references public.projects (id, workspace_id) on delete restrict
);
-- RLS kuralları bu sütunlarla süzer: indeksler sorgu maliyetini düşük tutar.
create index enrollments_ws_idx on public.enrollments (workspace_id);
create index enrollments_client_idx on public.enrollments (client_id);
create index enrollments_expert_idx on public.enrollments (expert_id) where expert_id is not null;
-- Bir danışanın bir çalışma alanında aynı anda tek bir sürmekte olan programı olur.
create unique index enrollments_one_running on public.enrollments (workspace_id, client_id)
  where status in ('pending_intake', 'pending_payment', 'active', 'frozen');
create trigger enrollments_touch before update on public.enrollments
  for each row execute function internal.touch_updated_at();

-- Kayıt bütünlüğü: kişiler o çalışma alanının üyesi, içerik orada kullanılabilir.
create function internal.assert_enrollment_valid() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.workspace_id <> old.workspace_id or new.client_id <> old.client_id) then
    raise exception 'Kaydın çalışma alanı ve danışanı değiştirilemez' using errcode = 'check_violation';
  end if;
  if not internal.is_member_as(new.workspace_id, new.client_id, '{client}') then
    raise exception 'Danışan bu çalışma alanının üyesi değil' using errcode = 'check_violation';
  end if;
  if new.expert_id is not null and (tg_op = 'INSERT' or new.expert_id is distinct from old.expert_id)
     and not internal.is_member_as(new.workspace_id, new.expert_id, '{expert}') then
    raise exception 'Uzman bu çalışma alanında çalışmıyor' using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' or new.program_version_id <> old.program_version_id then
    if not internal.version_usable_in(new.program_version_id, new.workspace_id) then
      raise exception 'Kayıt yalnız bu çalışma alanında kullanılabilen, yayındaki bir sürüme yapılabilir'
        using errcode = 'check_violation';
    end if;
    if not exists (select 1 from public.program_versions v join public.programs p on p.id = v.program_id
                   where v.id = new.program_version_id and p.kind = 'course') then
      raise exception 'Tek seferlik egzersiz program kaydıyla değil, atamayla verilir' using errcode = 'check_violation';
    end if;
  end if;
  if not exists (select 1 from public.tracks where id = new.track_id
                 and (workspace_id is null or workspace_id = new.workspace_id)) then
    raise exception 'Seans türü bu çalışma alanına ait değil' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger enrollments_valid before insert or update on public.enrollments
  for each row execute function internal.assert_enrollment_valid();

-- Danışanın yaşadığı haftalar, sırayla. Tekrar edilen hafta yeni bir satırdır
-- (aynı week_id, attempt + 1); program böylece uzar ve geçmiş kaybolmaz.
create table public.enrollment_weeks (
  id                 uuid primary key default gen_random_uuid(),
  enrollment_id      uuid not null references public.enrollments (id) on delete cascade,
  program_version_id uuid not null,
  week_id            uuid not null,
  seq                integer not null check (seq > 0),
  attempt            integer not null default 1 check (attempt > 0),
  state              public.enrollment_week_state not null default 'locked',
  repeat_paid        boolean not null default false,
  opened_at          timestamptz,
  closed_at          timestamptz,
  foreign key (week_id, program_version_id)
    references public.weeks (id, program_version_id),
  unique (enrollment_id, seq),
  unique (enrollment_id, week_id, attempt)
);
create index enrollment_weeks_open_idx on public.enrollment_weeks (enrollment_id) where state = 'open';

create function internal.assert_week_matches_enrollment() returns trigger
language plpgsql as $$
begin
  if not exists (select 1 from public.enrollments
                 where id = new.enrollment_id and program_version_id = new.program_version_id) then
    raise exception 'Hafta, kaydın program sürümüne ait değil' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger enrollment_weeks_version_check before insert or update on public.enrollment_weeks
  for each row execute function internal.assert_week_matches_enrollment();

-- Yolculuk günlüğü: hafta açıldı, tekrar, ölçek tamamlandı, kural tetiklendi...
-- Sadece eklenir; raporlama ve denetim buradan beslenir.
create table public.journey_events (
  id            bigint generated always as identity primary key,
  enrollment_id uuid not null references public.enrollments (id) on delete cascade,
  type          text not null check (type ~ '^[a-z][a-z0-9_.]{1,63}$'),
  payload       jsonb not null default '{}' check (jsonb_typeof(payload) = 'object'),
  actor_id      uuid,
  at            timestamptz not null default now()
);
create index journey_events_enrollment_idx on public.journey_events (enrollment_id, at);
create trigger journey_events_append_only before update or delete on public.journey_events
  for each row execute function internal.forbid_change();
-- Not: KVKK silme talebi Aşama 8'de ayrı yetkili fonksiyonla yapılacak.

-- ---------------------------------------------------------------------
-- Tekil atama: tek seferlik egzersiz (exercise türü program) ya da ölçek.
-- Takvim: {"type":"once","dueAt":"..."} | {"type":"recurring","everyDays":7,"times":4}
-- ---------------------------------------------------------------------
create table public.assignments (
  id                    uuid primary key default gen_random_uuid(),
  workspace_id          uuid not null references public.workspaces (id) on delete cascade,
  client_id             uuid not null references public.profiles (id) on delete restrict,
  expert_id             uuid references public.profiles (id) on delete set null,
  program_version_id    uuid references public.program_versions (id) on delete restrict,
  instrument_version_id uuid references public.instrument_versions (id) on delete restrict,
  -- Bir program kaydının parçasıysa (ör. 6. haftada ara ölçüm).
  enrollment_id         uuid references public.enrollments (id) on delete cascade,
  schedule              jsonb not null default '{"type":"once"}' check (
                          jsonb_typeof(schedule) = 'object' and schedule ->> 'type' in ('once', 'recurring')
                          and (schedule ->> 'type' = 'once' or (
                            jsonb_typeof(schedule -> 'everyDays') = 'number' and (schedule ->> 'everyDays')::int between 1 and 90
                            and jsonb_typeof(schedule -> 'times') = 'number' and (schedule ->> 'times')::int between 1 and 52))),
  note                  text not null default '' check (length(note) <= 1000),
  status                public.assignment_status not null default 'active',
  created_by            uuid references public.profiles (id) on delete set null,
  created_at            timestamptz not null default now(),
  check (num_nonnulls(program_version_id, instrument_version_id) = 1)
);
create index assignments_client_idx on public.assignments (client_id, status);
create index assignments_ws_idx on public.assignments (workspace_id);
create index assignments_expert_idx on public.assignments (expert_id) where expert_id is not null;

create function internal.assert_assignment_valid() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.workspace_id <> old.workspace_id or new.client_id <> old.client_id
      or new.program_version_id is distinct from old.program_version_id
      or new.instrument_version_id is distinct from old.instrument_version_id) then
    raise exception 'Atamanın hedefi değiştirilemez; iptal edip yenisini açın' using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' then
    if not internal.is_member_as(new.workspace_id, new.client_id, '{client}') then
      raise exception 'Danışan bu çalışma alanının üyesi değil' using errcode = 'check_violation';
    end if;
    if new.expert_id is not null and not internal.is_member_as(new.workspace_id, new.expert_id, internal.staff_roles()) then
      raise exception 'Uzman bu çalışma alanında çalışmıyor' using errcode = 'check_violation';
    end if;
    if new.program_version_id is not null and not internal.version_usable_in(new.program_version_id, new.workspace_id) then
      raise exception 'İçerik bu çalışma alanında kullanılamaz' using errcode = 'check_violation';
    end if;
    if new.instrument_version_id is not null and not internal.instrument_usable_in(new.instrument_version_id, new.workspace_id) then
      raise exception 'Ölçek bu çalışma alanında kullanılamaz' using errcode = 'check_violation';
    end if;
    if new.enrollment_id is not null and not exists (
         select 1 from public.enrollments where id = new.enrollment_id
         and workspace_id = new.workspace_id and client_id = new.client_id) then
      raise exception 'Kayıt bu danışana ait değil' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger assignments_valid before insert or update on public.assignments
  for each row execute function internal.assert_assignment_valid();

-- ---------------------------------------------------------------------
-- Ölçek yanıtları: yalnız eklenir. Puan sunucuda hesaplanıp yanıtla saklanır.
-- Gelişim = aynı ölçeğin (instrument) zaman içindeki puanları.
-- ---------------------------------------------------------------------
create table public.assessment_responses (
  id                    uuid primary key default gen_random_uuid(),
  workspace_id          uuid not null references public.workspaces (id) on delete cascade,
  client_id             uuid not null references public.profiles (id) on delete cascade,
  instrument_version_id uuid not null references public.instrument_versions (id) on delete restrict,
  -- Sürümler arası gelişim grafiği için ölçeğin kendisi (denormalize).
  instrument_id         uuid not null references public.instruments (id) on delete restrict,
  assignment_id         uuid references public.assignments (id) on delete set null,
  enrollment_id         uuid references public.enrollments (id) on delete set null,
  answers               jsonb not null check (jsonb_typeof(answers) = 'object'),
  scores                jsonb not null check (jsonb_typeof(scores) = 'object'),
  submitted_at          timestamptz not null default now()
);
create index assessment_responses_client_idx on public.assessment_responses (client_id, instrument_id, submitted_at);
create index assessment_responses_ws_idx on public.assessment_responses (workspace_id, submitted_at desc);
create trigger assessment_responses_append_only before update on public.assessment_responses
  for each row execute function internal.forbid_change();

-- Danışan ölçeği doldurur: doğrulama, puanlama, kayıt ve yolculuk günlüğü tek işlemde.
create function public.submit_assessment(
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
begin
  if v_uid is null then raise exception 'Giriş gerekli' using errcode = 'insufficient_privilege'; end if;

  if p_assignment_id is not null then
    select * into v_asg from public.assignments where id = p_assignment_id;
    if not found or v_asg.client_id <> v_uid or v_asg.status <> 'active'
       or v_asg.instrument_version_id is distinct from p_instrument_version_id then
      raise exception 'Atama bulunamadı ya da bu ölçeğe ait değil' using errcode = 'check_violation';
    end if;
    v_ws := v_asg.workspace_id;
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

  -- Tek seferlik atama tamamlanır; tekrarlı atama, istenen sayıya ulaşınca.
  if v_asg.id is not null and (v_asg.schedule ->> 'type' = 'once'
      or (select count(*) from public.assessment_responses where assignment_id = v_asg.id)
         >= (v_asg.schedule ->> 'times')::int) then
    update public.assignments set status = 'completed' where id = v_asg.id;
  end if;

  if p_enrollment_id is not null then
    insert into public.journey_events (enrollment_id, type, payload, actor_id)
    values (p_enrollment_id, 'assessment.completed',
            jsonb_build_object('responseId', v_id, 'instrumentId', v_inst, 'scores', v_scores), v_uid);
  end if;

  return jsonb_build_object('responseId', v_id, 'scores', v_scores);
end $$;
revoke all on function public.submit_assessment(uuid, jsonb, uuid, uuid, uuid) from public, anon;
grant execute on function public.submit_assessment(uuid, jsonb, uuid, uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Uzman–danışan bağı (RLS'te kullanılır): kayıt ya da atama üzerinden.
-- ---------------------------------------------------------------------
create function internal.my_clients() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct c), '{}') from (
    select client_id as c from public.enrollments where expert_id = (select auth.uid())
    union
    select client_id from public.assignments where expert_id = (select auth.uid())
  ) x;
$$;

-- ---------------------------------------------------------------------
-- Denetim tetikleyicileri (tüm tablolar oluştuktan sonra)
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['workspaces', 'workspace_branding', 'workspace_members', 'workspace_invites',
                           'platform_admins', 'experts', 'expert_titles', 'projects', 'tracks',
                           'programs', 'program_versions', 'instruments', 'instrument_versions',
                           'settings', 'price_items', 'price_lists', 'revenue_splits',
                           'enrollments', 'assignments'] loop
    execute format(
      'create trigger %1$s_audit after insert or update or delete on public.%1$s
         for each row execute function internal.audit()', t);
  end loop;
end $$;
