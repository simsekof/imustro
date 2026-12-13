-- =====================================================================
-- Imustro v2 · İçerik: Program → Sürüm → Modül → Hafta → Gün → Sayfa → Blok
--
-- Sahiplik: her program bir çalışma alanına aittir. Platform çalışma alanının
-- `library` programları ortak kütüphanedir; klinik bunları kopyalayıp düzenler.
-- Sürümleme: her içerik satırı program_version_id taşır (denormalize).
--  * Bileşik yabancı anahtarlar, çocuğun ebeveyniyle AYNI sürümde olmasını garanti eder.
--  * Yayınlanan sürüm dondurulur: altındaki hiçbir satır değişemez.
--  * Devam eden danışan kayıt olduğu sürümde kalır; yeni sürüm kopyayla açılır.
-- =====================================================================

create type public.program_kind as enum ('course', 'exercise');

create table public.programs (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null references public.workspaces (id) on delete cascade,
  code              text not null check (code ~ '^[a-z][a-z0-9_]{1,63}$'),
  name              text not null check (length(name) between 1 and 200),
  description       text not null default '' check (length(description) <= 2000),
  -- course: haftalık, seansla açılan program; exercise: tek seferlik, doğrudan atanır.
  kind              public.program_kind not null default 'course',
  visibility        public.visibility not null default 'private',
  -- Kütüphaneden kopyalandıysa kaynağı (köken ve lisans izi).
  source_version_id uuid,
  created_by        uuid references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now(),
  unique (workspace_id, code)
);
create index programs_library_idx on public.programs (visibility) where visibility = 'library';

-- Kütüphaneye yalnız platform çalışma alanı yayın yapar.
create function internal.assert_library_owner() returns trigger
language plpgsql as $$
begin
  if new.visibility = 'library'
     and not exists (select 1 from public.workspaces where id = new.workspace_id and kind = 'platform') then
    raise exception 'Ortak kütüphaneye yalnız platform çalışma alanı içerik koyabilir' using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' and new.workspace_id <> old.workspace_id then
    raise exception 'İçerik çalışma alanları arasında taşınamaz; kopyalayın' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger programs_library_owner before insert or update on public.programs
  for each row execute function internal.assert_library_owner();

create table public.program_versions (
  id           uuid primary key default gen_random_uuid(),
  program_id   uuid not null references public.programs (id) on delete cascade,
  version      integer not null check (version > 0),
  status       public.publish_state not null default 'draft',
  published_at timestamptz,
  created_at   timestamptz not null default now(),
  unique (program_id, version),
  check ((status = 'draft') = (published_at is null))
);
create index program_versions_program_idx on public.program_versions (program_id);
-- Bir programın aynı anda en fazla bir yayındaki sürümü olur.
create unique index program_versions_one_published
  on public.program_versions (program_id) where status = 'published';

alter table public.programs
  add foreign key (source_version_id) references public.program_versions (id) on delete set null;

create table public.modules (
  id                 uuid primary key default gen_random_uuid(),
  program_version_id uuid not null references public.program_versions (id) on delete cascade,
  position           integer not null check (position > 0),
  code               text not null check (code ~ '^[a-z][a-z0-9_]{1,63}$'),
  title              text not null,
  unique (program_version_id, position) deferrable initially deferred,
  unique (program_version_id, code),
  unique (id, program_version_id)
);

create table public.weeks (
  id                 uuid primary key default gen_random_uuid(),
  program_version_id uuid not null,
  module_id          uuid not null,
  position           integer not null check (position > 0),
  title              text not null,
  foreign key (module_id, program_version_id)
    references public.modules (id, program_version_id) on delete cascade,
  unique (module_id, position) deferrable initially deferred,
  unique (id, program_version_id)
);
create index weeks_version_idx on public.weeks (program_version_id);

create table public.days (
  id                 uuid primary key default gen_random_uuid(),
  program_version_id uuid not null,
  week_id            uuid not null,
  position           integer not null check (position > 0),
  -- Seans gününe göre kaçıncı gün açılır (0 = seans günü). Boş = sıraya göre.
  offset_days        integer check (offset_days between 0 and 13),
  title              text not null default '',
  foreign key (week_id, program_version_id)
    references public.weeks (id, program_version_id) on delete cascade,
  unique (week_id, position) deferrable initially deferred,
  unique (id, program_version_id)
);
create index days_version_idx on public.days (program_version_id);

create table public.pages (
  id                 uuid primary key default gen_random_uuid(),
  program_version_id uuid not null,
  week_id            uuid not null,
  day_id             uuid,
  position           integer not null check (position > 0),
  title              text not null,
  required           boolean not null default true,
  -- Kural motorunun "show_page" ile açabileceği, varsayılanda gizli sayfa.
  hidden_by_default  boolean not null default false,
  foreign key (week_id, program_version_id)
    references public.weeks (id, program_version_id) on delete cascade,
  foreign key (day_id, program_version_id)
    references public.days (id, program_version_id) on delete cascade,
  unique (id, program_version_id)
);
create index pages_week_idx on public.pages (week_id, position);
create index pages_day_idx on public.pages (day_id) where day_id is not null;
create index pages_version_idx on public.pages (program_version_id);

create table public.blocks (
  id                 uuid primary key default gen_random_uuid(),
  program_version_id uuid not null,
  page_id            uuid not null,
  position           integer not null check (position > 0),
  -- Blok türü ve özellikleri (metin, görsel, video, ses, ölçek...) ortak
  -- paketteki şemayla doğrulanır; yeni tür eklemek migration gerektirmez.
  type               text not null check (type ~ '^[a-z][a-z0-9_]{1,31}$'),
  props              jsonb not null default '{}' check (jsonb_typeof(props) = 'object'),
  foreign key (page_id, program_version_id)
    references public.pages (id, program_version_id) on delete cascade,
  unique (page_id, position) deferrable initially deferred
);
create index blocks_version_idx on public.blocks (program_version_id);

-- Dallanma kuralları: koşul + eylem (JSON), sürüme bağlı.
create table public.rules (
  id                 uuid primary key default gen_random_uuid(),
  program_version_id uuid not null references public.program_versions (id) on delete cascade,
  name               text not null check (length(name) between 1 and 200),
  enabled            boolean not null default true,
  priority           integer not null default 100 check (priority between 0 and 1000),
  trigger_event      text not null check (trigger_event in
                       ('assessment_completed', 'week_opened', 'session_completed', 'enrollment_started')),
  trigger_ref        text check (length(trigger_ref) <= 64),
  condition          jsonb not null check (jsonb_typeof(condition) = 'object'),
  actions            jsonb not null check (jsonb_typeof(actions) = 'array' and jsonb_array_length(actions) between 1 and 10)
);
create index rules_version_event_idx on public.rules (program_version_id, trigger_event) where enabled;

-- ---------------------------------------------------------------------
-- Yetki yardımcıları (RLS ve fonksiyonlar ortak kullanır)
-- ---------------------------------------------------------------------
-- Uzman, yönetici ve sahip içerik üretebilir; danışan üretemez.
create function internal.staff_roles() returns public.workspace_role[]
language sql immutable as $$ select '{owner,admin,expert}'::public.workspace_role[] $$;
create function internal.manager_roles() returns public.workspace_role[]
language sql immutable as $$ select '{owner,admin}'::public.workspace_role[] $$;

create function internal.version_workspace(p_version uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select p.workspace_id from public.program_versions v join public.programs p on p.id = v.program_id
  where v.id = p_version;
$$;

create function internal.can_edit_version(p_version uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.is_platform_admin()
      or internal.has_ws_role(internal.version_workspace(p_version), internal.staff_roles());
$$;

-- ---------------------------------------------------------------------
-- Yayınlanmış sürüm dondurma
-- ---------------------------------------------------------------------
create function internal.assert_version_is_draft() returns trigger
language plpgsql as $$
declare
  v_id uuid := coalesce(new.program_version_id, old.program_version_id);
  v_status public.publish_state;
begin
  -- Sürümün kendisi siliniyorsa (cascade) izin ver: o kontrol sürüm tablosunda.
  select status into v_status from public.program_versions where id = v_id;
  if v_status is not null and v_status <> 'draft' then
    raise exception 'Yayınlanmış içerik değiştirilemez (sürüm %). Yeni sürüm açın.', v_id
      using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' and new.program_version_id <> old.program_version_id then
    raise exception 'İçerik sürümler arasında taşınamaz' using errcode = 'check_violation';
  end if;
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['modules', 'weeks', 'days', 'pages', 'blocks', 'rules'] loop
    execute format(
      'create trigger %1$s_frozen before insert or update or delete on public.%1$s
         for each row execute function internal.assert_version_is_draft()', t);
  end loop;
end $$;

-- Sürüm durumu yalnız ileri gider: draft → published → archived.
create function internal.guard_version_status() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft'
       and exists (select 1 from public.programs where id = old.program_id) then
      raise exception 'Yayınlanmış sürüm silinemez' using errcode = 'check_violation';
    end if;
    return old;
  end if;
  if new.program_id <> old.program_id or new.version <> old.version then
    raise exception 'Sürüm kimliği değiştirilemez' using errcode = 'check_violation';
  end if;
  if old.status = 'published' and new.status = 'draft'
     or old.status = 'archived' and new.status <> 'archived' then
    raise exception 'Sürüm durumu geri alınamaz (% → %)', old.status, new.status
      using errcode = 'check_violation';
  end if;
  if old.status = 'draft' and new.status = 'published' then
    new.published_at := now();
  end if;
  return new;
end $$;
create trigger program_versions_guard before update or delete on public.program_versions
  for each row execute function internal.guard_version_status();

-- ---------------------------------------------------------------------
-- Sürüm ağacını kopyalama (yeni taslak sürüm ya da kütüphaneden kopya).
-- Kimlik eşlemeleri geçici tabloda tutulur; tek işlem, tek transaction.
-- ---------------------------------------------------------------------
create function internal.copy_version_tree(p_src uuid, p_dst uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  drop table if exists pg_temp._map;
  create temp table _map (old_id uuid primary key, new_id uuid not null) on commit drop;

  insert into _map select id, gen_random_uuid() from public.modules where program_version_id = p_src;
  insert into _map select id, gen_random_uuid() from public.weeks   where program_version_id = p_src;
  insert into _map select id, gen_random_uuid() from public.days    where program_version_id = p_src;
  insert into _map select id, gen_random_uuid() from public.pages   where program_version_id = p_src;

  insert into public.modules (id, program_version_id, position, code, title)
  select m.new_id, p_dst, x.position, x.code, x.title
  from public.modules x join _map m on m.old_id = x.id where x.program_version_id = p_src;

  insert into public.weeks (id, program_version_id, module_id, position, title)
  select m.new_id, p_dst, p.new_id, x.position, x.title
  from public.weeks x join _map m on m.old_id = x.id join _map p on p.old_id = x.module_id
  where x.program_version_id = p_src;

  insert into public.days (id, program_version_id, week_id, position, offset_days, title)
  select m.new_id, p_dst, p.new_id, x.position, x.offset_days, x.title
  from public.days x join _map m on m.old_id = x.id join _map p on p.old_id = x.week_id
  where x.program_version_id = p_src;

  insert into public.pages (id, program_version_id, week_id, day_id, position, title, required, hidden_by_default)
  select m.new_id, p_dst, w.new_id, d.new_id, x.position, x.title, x.required, x.hidden_by_default
  from public.pages x join _map m on m.old_id = x.id join _map w on w.old_id = x.week_id
  left join _map d on d.old_id = x.day_id
  where x.program_version_id = p_src;

  insert into public.blocks (program_version_id, page_id, position, type, props)
  select p_dst, p.new_id, x.position, x.type, x.props
  from public.blocks x join _map p on p.old_id = x.page_id where x.program_version_id = p_src;

  -- Kurallardaki sayfa/modül kimlikleri yeni sürümünkilerle değiştirilir.
  insert into public.rules (program_version_id, name, enabled, priority, trigger_event, trigger_ref, condition, actions)
  select p_dst, r.name, r.enabled, r.priority, r.trigger_event, r.trigger_ref, r.condition,
    coalesce((
      select jsonb_agg(
        case
          when a ? 'pageId' then jsonb_set(a, '{pageId}', to_jsonb(coalesce(
            (select new_id from _map where old_id = (a->>'pageId')::uuid), (a->>'pageId')::uuid)))
          when a ? 'moduleId' then jsonb_set(a, '{moduleId}', to_jsonb(coalesce(
            (select new_id from _map where old_id = (a->>'moduleId')::uuid), (a->>'moduleId')::uuid)))
          else a
        end order by ord)
      from jsonb_array_elements(r.actions) with ordinality as e(a, ord)
    ), r.actions)
  from public.rules r where r.program_version_id = p_src;
end $$;

-- Aynı programda yeni taslak sürüm.
create function public.clone_program_version(source_version_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_src public.program_versions;
  v_new uuid;
begin
  -- security definer içinde current_user sahibi gösterir; kimlik JWT'den okunur.
  -- Oturumsuz çağrı (service_role / migration) serbest; oturumlu çağrı içeriğin sahibi olmalı.
  if (select auth.uid()) is not null and not internal.can_edit_version(source_version_id) then
    raise exception 'Yetkisiz' using errcode = 'insufficient_privilege';
  end if;
  select * into v_src from public.program_versions where id = source_version_id;
  if not found then raise exception 'Sürüm bulunamadı'; end if;

  insert into public.program_versions (program_id, version)
  select v_src.program_id, max(version) + 1 from public.program_versions where program_id = v_src.program_id
  returning id into v_new;
  perform internal.copy_version_tree(v_src.id, v_new);
  return v_new;
end $$;

-- Kütüphaneden (ya da kendi programından) başka bir çalışma alanına düzenlenebilir kopya.
create function public.copy_program_to_workspace(p_source_version_id uuid, p_target_workspace_id uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_src  record;
  v_code text;
  v_prog uuid;
  v_ver  uuid;
begin
  select v.id, v.status, p.code, p.name, p.description, p.kind, p.visibility, p.workspace_id
    into v_src
  from public.program_versions v join public.programs p on p.id = v.program_id
  where v.id = p_source_version_id;
  if not found then raise exception 'Sürüm bulunamadı'; end if;

  if (select auth.uid()) is not null and not internal.is_platform_admin() then
    if not internal.has_ws_role(p_target_workspace_id, internal.staff_roles()) then
      raise exception 'Hedef çalışma alanında yetkiniz yok' using errcode = 'insufficient_privilege';
    end if;
    if not (internal.has_ws_role(v_src.workspace_id, internal.staff_roles())
            or (v_src.visibility = 'library' and v_src.status = 'published')) then
      raise exception 'Bu içerik kopyalanamaz' using errcode = 'insufficient_privilege';
    end if;
  end if;

  -- Kod çakışırsa sonuna sayı eklenir: temel, temel_2, temel_3...
  v_code := v_src.code;
  while exists (select 1 from public.programs where workspace_id = p_target_workspace_id and code = v_code) loop
    v_code := left(v_src.code, 58) || '_' || (coalesce(substring(v_code from '_(\d+)$')::int, 1) + 1);
  end loop;

  insert into public.programs (workspace_id, code, name, description, kind, visibility, source_version_id, created_by)
  values (p_target_workspace_id, v_code, v_src.name, v_src.description, v_src.kind, 'private', v_src.id, (select auth.uid()))
  returning id into v_prog;
  insert into public.program_versions (program_id, version) values (v_prog, 1) returning id into v_ver;
  perform internal.copy_version_tree(v_src.id, v_ver);
  return v_ver;
end $$;

revoke all on function public.clone_program_version(uuid) from public, anon;
revoke all on function public.copy_program_to_workspace(uuid, uuid) from public, anon;
grant execute on function public.clone_program_version(uuid) to authenticated, service_role;
grant execute on function public.copy_program_to_workspace(uuid, uuid) to authenticated, service_role;
