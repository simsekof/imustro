-- Yalnız TEST içindir: düz Postgres'te Supabase'in auth şemasını ve rollerini taklit eder.
-- Gerçek Supabase (bulut veya self-host) bunları zaten sağlar; orada çalıştırılmaz.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
  -- Supabase'teki "postgres" rolünün eşi: süper kullanıcı DEĞİL, tabloların sahibi.
  -- Migration'lar bu rolle çalışır; böylece RLS/sahiplik hataları testte yakalanır.
  if not exists (select 1 from pg_roles where rolname = 'app_owner') then create role app_owner login createrole; end if;
end $$;
grant anon, authenticated, service_role to app_owner;
grant all on schema public to app_owner;
do $$ begin execute format('grant create on database %I to app_owner', current_database()); end $$;
grant usage on schema public to anon, authenticated, service_role;
-- Tablolara varsayılan yetki VERİLMEZ (güncel Supabase gibi): grant'lar migration'larda olmalı.
alter default privileges for role app_owner in schema public grant all on functions to anon, authenticated, service_role;

create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;
create table if not exists auth.users (id uuid primary key, email text unique, raw_user_meta_data jsonb not null default '{}');
alter table auth.users add column if not exists phone text, add column if not exists banned_until timestamptz;
create table if not exists auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid not null, factor_type text not null default 'totp', status text not null default 'verified');
alter table auth.mfa_factors owner to app_owner;
alter table auth.users owner to app_owner;
grant all on schema auth to app_owner;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid
$$;
grant execute on function auth.uid() to anon, authenticated, service_role;

-- Supabase Storage'ın en küçük eşi: kova ve nesne tabloları + storage.foldername().
create schema if not exists storage;
grant usage on schema storage to anon, authenticated, service_role;
create table if not exists storage.buckets (
  id text primary key, name text not null, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]
);
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id),
  name text not null, owner uuid default auth.uid(), created_at timestamptz default now()
);
alter table storage.objects enable row level security;
create or replace function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;
grant select, insert, delete on storage.objects to authenticated;
grant all on storage.buckets, storage.objects to app_owner;
alter table storage.objects owner to app_owner;
alter table storage.buckets owner to app_owner;
grant all on schema storage to app_owner;
