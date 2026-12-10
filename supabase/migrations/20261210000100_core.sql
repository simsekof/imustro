-- =====================================================================
-- Imustro v1 · Çekirdek: şemalar, tipler, kimlik, roller, uzman, kurum
-- Düz SQL; yalnız açık kaynak Supabase'te de bulunan özellikler.
-- =====================================================================

create extension if not exists pgcrypto;          -- gen_random_uuid

-- İstemciye (PostgREST) AÇILMAYAN yardımcı fonksiyonlar burada.
create schema if not exists internal;
revoke all on schema internal from public;
grant usage on schema internal to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Kapalı kümeler (kodun dallandığı durumlar). İşletme verisi (unvan,
-- seans türü, fiyat kalemi) enum DEĞİL, tablo: panelden eklenebilir.
-- ---------------------------------------------------------------------
create type public.app_role as enum ('client', 'expert', 'admin', 'org_admin');
create type public.publish_state as enum ('draft', 'published', 'archived');
create type public.expert_status as enum ('applied', 'approved', 'suspended');

-- Ortak: updated_at alanını güncel tutar.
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

create table public.user_roles (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  role       public.app_role not null,
  granted_at timestamptz not null default now(),
  primary key (user_id, role)
);

-- RLS içinde kullanılır: security definer + sabit search_path.
-- `stable` olduğu için Postgres sorgu başına bir kez hesaplar (maliyet).
create function internal.has_role(r public.app_role) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles
    where user_id = (select auth.uid()) and role = r
  );
$$;
grant execute on function internal.has_role(public.app_role) to authenticated, service_role;

create function internal.is_admin() returns boolean
language sql stable as $$ select internal.has_role('admin') $$;
grant execute on function internal.is_admin() to authenticated, service_role;

-- Yeni kullanıcı: profil + varsayılan "client" rolü. Uzmanlık başvuruyla gelir.
create function internal.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  insert into public.user_roles (user_id, role) values (new.id, 'client') on conflict do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function internal.handle_new_user();

-- ---------------------------------------------------------------------
-- Uzman
-- ---------------------------------------------------------------------
create table public.expert_titles (
  code               text primary key check (code ~ '^[a-z][a-z0-9_]{1,63}$'),
  name               text not null,
  -- Unvana göre istenen belgeler: [{ "code": "diploma", "label": "Diploma", "required": true }]
  required_documents jsonb not null default '[]' check (jsonb_typeof(required_documents) = 'array'),
  active             boolean not null default true
);

create table public.experts (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  title_code text not null references public.expert_titles (code),
  status     public.expert_status not null default 'applied',
  bio        text not null default '' check (length(bio) <= 4000),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index experts_title_idx on public.experts (title_code);
create trigger experts_touch before update on public.experts
  for each row execute function internal.touch_updated_at();

-- ---------------------------------------------------------------------
-- Kurum ve proje (sponsorlu katılım; davet kodları Aşama 7'de)
-- ---------------------------------------------------------------------
create table public.organizations (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(name) between 1 and 200),
  created_at timestamptz not null default now()
);

create table public.projects (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  name            text not null check (length(name) between 1 and 200),
  sponsor_pays    boolean not null default true,
  seat_limit      integer check (seat_limit is null or seat_limit > 0),
  join_deadline   date,
  status          public.publish_state not null default 'draft',
  created_at      timestamptz not null default now()
);
create index projects_org_idx on public.projects (organization_id);

-- ---------------------------------------------------------------------
-- Seans türleri (track): 20 dk kısa, 50 dk klasik. Veri; yenisi eklenebilir.
-- ---------------------------------------------------------------------
create table public.tracks (
  code            text primary key check (code ~ '^[a-z][a-z0-9_]{1,63}$'),
  name            text not null,
  session_minutes integer not null check (session_minutes between 10 and 180),
  active          boolean not null default true
);
