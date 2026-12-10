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
alter default privileges for role app_owner in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role app_owner in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges for role app_owner in schema public grant all on functions to anon, authenticated, service_role;

create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;
create table if not exists auth.users (id uuid primary key, email text unique);
alter table auth.users owner to app_owner;
grant all on schema auth to app_owner;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid
$$;
grant execute on function auth.uid() to anon, authenticated, service_role;
