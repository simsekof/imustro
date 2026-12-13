-- =====================================================================
-- Imustro v2 · Çekirdek: çalışma alanları (kiracılar), üyelik, marka,
-- davet, uzman profili, proje, seans türü.  (ADR 0004)
-- Düz SQL; yalnız açık kaynak Supabase'te de bulunan özellikler.
-- =====================================================================

-- gen_random_uuid() Postgres 13+ çekirdeğinde; eklenti gerekmez.

-- İstemciye (PostgREST) AÇILMAYAN yardımcı fonksiyonlar burada.
create schema if not exists internal;
revoke all on schema internal from public;
grant usage on schema internal to authenticated, service_role;

-- Kapalı kümeler (kodun dallandığı durumlar). İşletme verisi tablo olarak durur.
create type public.workspace_kind  as enum ('platform', 'clinic', 'solo');
create type public.workspace_role  as enum ('owner', 'admin', 'expert', 'client');
create type public.member_status   as enum ('active', 'suspended');
create type public.publish_state   as enum ('draft', 'published', 'archived');
create type public.expert_status   as enum ('unverified', 'verified', 'suspended');
create type public.visibility      as enum ('private', 'library');

create function internal.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Kimlik
-- ---------------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (length(display_name) <= 120),
  locale       text not null default 'tr' check (locale ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  timezone     text not null default 'Europe/Istanbul',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create trigger profiles_touch before update on public.profiles
  for each row execute function internal.touch_updated_at();

-- Yeni kullanıcı yalnız profil alır; rolü katıldığı çalışma alanında doğar.
create function internal.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function internal.handle_new_user();

-- Imustro ekibi (tüm platformu yöneten süper yönetici). Kliniklerden ayrı.
create table public.platform_admins (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  granted_at timestamptz not null default now()
);

create function internal.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins where user_id = (select auth.uid()));
$$;

-- ---------------------------------------------------------------------
-- Çalışma alanı (klinik / tek uzman / platform)
-- ---------------------------------------------------------------------
create table public.workspaces (
  id         uuid primary key default gen_random_uuid(),
  kind       public.workspace_kind not null,
  -- Markalı web adresi: <slug>.imustro.app ve davet bağlantıları.
  slug       text not null unique check (
               slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'
               and slug not in ('www', 'app', 'api', 'admin', 'panel', 'mail', 'static', 'cdn', 'imustro')),
  name       text not null check (length(name) between 1 and 200),
  -- Abonelik paketi (kota ve fiyat panelden; kodda sabit değil).
  plan_code  text not null default 'trial' check (plan_code ~ '^[a-z][a-z0-9_]{1,31}$'),
  status     text not null default 'active' check (status in ('active', 'suspended', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Tek bir platform çalışma alanı olur (ortak kütüphanenin sahibi).
create unique index workspaces_one_platform on public.workspaces (kind) where kind = 'platform';
create trigger workspaces_touch before update on public.workspaces
  for each row execute function internal.touch_updated_at();

create table public.workspace_branding (
  workspace_id   uuid primary key references public.workspaces (id) on delete cascade,
  display_name   text not null check (length(display_name) between 1 and 80),
  -- Depodaki dosya anahtarı (R2); URL değil: alan adı değişse de kırılmaz.
  logo_asset_key text check (logo_asset_key ~ '^[A-Za-z0-9/_.-]{1,200}$'),
  primary_color  text not null default '#3d6b5a' check (primary_color ~ '^#[0-9a-f]{6}$'),
  accent_color   text not null default '#e0a458' check (accent_color ~ '^#[0-9a-f]{6}$'),
  welcome_text   text not null default '' check (length(welcome_text) <= 500),
  updated_at     timestamptz not null default now()
);
create trigger workspace_branding_touch before update on public.workspace_branding
  for each row execute function internal.touch_updated_at();

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  role         public.workspace_role not null,
  status       public.member_status not null default 'active',
  joined_at    timestamptz not null default now(),
  primary key (workspace_id, user_id, role)
);
-- RLS yardımcıları kullanıcıdan başlar: bu indeks her isteğin ilk adımı.
create index workspace_members_user_idx on public.workspace_members (user_id) where status = 'active';

-- Kullanıcının belirli rollerle üyesi olduğu çalışma alanları.
-- RLS'te `workspace_id = any ((select internal.my_ws(...)))` olarak kullanılır:
-- (select ...) sarmalı sayesinde sorgu başına BİR kez hesaplanır (satır başına değil).
create function internal.my_ws(p_roles public.workspace_role[]) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct workspace_id), '{}')
  from public.workspace_members
  where user_id = (select auth.uid()) and status = 'active' and role = any (p_roles);
$$;

create function internal.has_ws_role(p_ws uuid, p_roles public.workspace_role[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members
    where workspace_id = p_ws and user_id = (select auth.uid()) and status = 'active' and role = any (p_roles)
  );
$$;

-- Hedef kullanıcı o çalışma alanında bu rollerden biriyle aktif üye mi?
create function internal.is_member_as(p_ws uuid, p_user uuid, p_roles public.workspace_role[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members
    where workspace_id = p_ws and user_id = p_user and status = 'active' and role = any (p_roles)
  );
$$;

-- Sahip satırlarını yalnız bir sahip (ya da platform) değiştirebilir; son sahip silinemez.
create function internal.guard_member_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_ws uuid := coalesce(new.workspace_id, old.workspace_id);
begin
  if (select auth.uid()) is not null and not internal.is_platform_admin()
     and ((tg_op <> 'INSERT' and old.role = 'owner') or (tg_op <> 'DELETE' and new.role = 'owner'))
     and not internal.has_ws_role(v_ws, '{owner}')
     -- Yeni açılan alanın ilk sahibi (create_workspace) serbest.
     and exists (select 1 from public.workspace_members where workspace_id = v_ws and role = 'owner') then
    raise exception 'Sahiplik yalnız bir sahip tarafından değiştirilebilir' using errcode = 'insufficient_privilege';
  end if;
  if tg_op <> 'INSERT' and old.role = 'owner' and old.status = 'active'
     and (tg_op = 'DELETE' or new.role <> 'owner' or new.status <> 'active')
     and not exists (select 1 from public.workspace_members
                     where workspace_id = old.workspace_id and role = 'owner' and status = 'active'
                       and user_id <> old.user_id)
     and exists (select 1 from public.workspaces where id = old.workspace_id) then
    raise exception 'Çalışma alanının son sahibi kaldırılamaz' using errcode = 'check_violation';
  end if;
  return coalesce(new, old);
end $$;
create trigger workspace_members_guard before insert or update or delete on public.workspace_members
  for each row execute function internal.guard_member_change();

-- Klinik kendini açar: çağıran kişi sahibi olur. Platform türü yalnız platform yöneticisine.
create function public.create_workspace(p_kind public.workspace_kind, p_slug text, p_name text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
begin
  if v_uid is null then raise exception 'Giriş gerekli' using errcode = 'insufficient_privilege'; end if;
  if p_kind = 'platform' and not internal.is_platform_admin() then
    raise exception 'Platform çalışma alanı açılamaz' using errcode = 'insufficient_privilege';
  end if;
  insert into public.workspaces (kind, slug, name) values (p_kind, lower(p_slug), p_name) returning id into v_id;
  insert into public.workspace_branding (workspace_id, display_name) values (v_id, left(p_name, 80));
  insert into public.workspace_members (workspace_id, user_id, role) values (v_id, v_uid, 'owner');
  if p_kind = 'solo' then
    insert into public.workspace_members (workspace_id, user_id, role) values (v_id, v_uid, 'expert');
  end if;
  return v_id;
end $$;

-- Davet bağlantısı / giriş ekranı için giriş yapmadan okunabilen asgari marka bilgisi.
create function public.workspace_public_info(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', w.slug, 'name', b.display_name, 'logoAssetKey', b.logo_asset_key,
    'primaryColor', b.primary_color, 'accentColor', b.accent_color, 'welcomeText', b.welcome_text)
  from public.workspaces w join public.workspace_branding b on b.workspace_id = w.id
  where w.slug = lower(p_slug) and w.status = 'active';
$$;

-- ---------------------------------------------------------------------
-- Davet kodları (danışan, uzman ya da yönetici olarak katılım)
-- ---------------------------------------------------------------------
-- Rastgele kod: pgcrypto'ya bağlı kalmamak için (Supabase onu ayrı şemaya kurar)
-- gen_random_uuid'in tamamen rastgele 14 baytı kullanılır (sürüm bitleri hariç).
create function internal.random_code(p_len integer default 10) returns text
language sql volatile set search_path = '' as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + (get_byte(b, pos) % 32), 1), '' order by i)
  from (select uuid_send(gen_random_uuid()) as b) r,
       unnest(array[0, 1, 2, 3, 4, 5, 7, 9, 10, 11, 12, 13, 14, 15]) with ordinality as x(pos, i)
  where i <= least(greatest(p_len, 6), 14);
$$;

create table public.workspace_invites (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- Tahmin edilemez, okunaklı kod (0/O, 1/I yok). Varsayılan: 10 karakter.
  code         text not null unique default internal.random_code(),
  role         public.workspace_role not null check (role <> 'owner'),
  -- İsteğe bağlı: sponsorlu proje kontenjanı (projects tablosu aşağıda).
  project_id   uuid,
  max_uses     integer check (max_uses is null or max_uses > 0),
  uses         integer not null default 0 check (uses >= 0),
  expires_at   timestamptz,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  check (max_uses is null or uses <= max_uses)
);
create index workspace_invites_ws_idx on public.workspace_invites (workspace_id);

-- ---------------------------------------------------------------------
-- Uzman mesleki profili (kişiye ait, çalışma alanlarından bağımsız).
-- Hangi klinikte çalıştığı workspace_members'ta (role = expert).
-- ---------------------------------------------------------------------
create table public.expert_titles (
  code               text primary key check (code ~ '^[a-z][a-z0-9_]{1,63}$'),
  name               text not null,
  -- Unvana göre istenen belgeler: [{ "code": "diploma", "label": "Diploma", "required": true }]
  required_documents jsonb not null default '[]' check (jsonb_typeof(required_documents) = 'array'),
  active             boolean not null default true
);

create table public.experts (
  user_id     uuid primary key references public.profiles (id) on delete cascade,
  title_code  text not null references public.expert_titles (code),
  -- Imustro'nun belge doğrulaması (rozet). Klinik kendi uzmanına ayrıca kefildir.
  status      public.expert_status not null default 'unverified',
  bio         text not null default '' check (length(bio) <= 4000),
  verified_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index experts_title_idx on public.experts (title_code);
create trigger experts_touch before update on public.experts
  for each row execute function internal.touch_updated_at();

-- ---------------------------------------------------------------------
-- Proje: bir çalışma alanı içinde sponsorlu katılım (ör. kurum, sosyal destek)
-- ---------------------------------------------------------------------
create table public.projects (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  name          text not null check (length(name) between 1 and 200),
  sponsor_name  text not null default '' check (length(sponsor_name) <= 200),
  sponsor_pays  boolean not null default true,
  seat_limit    integer check (seat_limit is null or seat_limit > 0),
  join_deadline date,
  status        public.publish_state not null default 'draft',
  created_at    timestamptz not null default now(),
  unique (id, workspace_id)
);
create index projects_ws_idx on public.projects (workspace_id);

alter table public.workspace_invites
  add foreign key (project_id, workspace_id) references public.projects (id, workspace_id) on delete cascade;

-- Davet kodunu kullanma: giriş yapmış kişi o çalışma alanına koddaki rolle katılır.
create function public.redeem_invite(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_inv public.workspace_invites;
begin
  if v_uid is null then raise exception 'Giriş gerekli' using errcode = 'insufficient_privilege'; end if;
  select * into v_inv from public.workspace_invites where code = upper(trim(p_code)) for update;
  if not found
     or (v_inv.expires_at is not null and v_inv.expires_at <= now())
     or (v_inv.max_uses is not null and v_inv.uses >= v_inv.max_uses)
     or not exists (select 1 from public.workspaces where id = v_inv.workspace_id and status = 'active') then
    raise exception 'Davet kodu geçersiz ya da süresi dolmuş' using errcode = 'check_violation';
  end if;
  if v_inv.role = 'expert' and not exists (select 1 from public.experts where user_id = v_uid) then
    raise exception 'Önce uzman profili oluşturulmalı' using errcode = 'check_violation';
  end if;
  insert into public.workspace_members (workspace_id, user_id, role)
  values (v_inv.workspace_id, v_uid, v_inv.role)
  on conflict (workspace_id, user_id, role) do nothing;
  if found then
    update public.workspace_invites set uses = uses + 1 where id = v_inv.id;
  end if;
  return v_inv.workspace_id;
end $$;

-- ---------------------------------------------------------------------
-- Seans türü (track): ör. 20 dk kısa, 50 dk klasik.
-- workspace_id boş = platformun varsayılan türü; klinik kendi türünü ekleyebilir.
-- ---------------------------------------------------------------------
create table public.tracks (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid references public.workspaces (id) on delete cascade,
  code            text not null check (code ~ '^[a-z][a-z0-9_]{1,63}$'),
  name            text not null,
  session_minutes integer not null check (session_minutes between 10 and 180),
  active          boolean not null default true
);
create unique index tracks_code_global on public.tracks (code) where workspace_id is null;
create unique index tracks_code_ws on public.tracks (workspace_id, code) where workspace_id is not null;
