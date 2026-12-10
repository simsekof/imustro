-- Test yardımcıları: kullanıcı olarak davranma ve doğrulama.
create schema if not exists t;
grant usage on schema t to authenticated, anon, service_role;

create or replace function t.as_user(p_id uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create or replace function t.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{}', true);
  execute 'set local role anon';
end $$;

create or replace function t.ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'BAŞARISIZ: %', msg; end if;
  raise notice 'ok - %', msg;
end $$;

-- Bir ifadenin hata verip vermediğini sınar.
create or replace function t.throws(sql text, msg text) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    raise notice 'ok - % (beklenen hata: %)', msg, sqlerrm;
    return;
  end;
  raise exception 'BAŞARISIZ (hata bekleniyordu): %', msg;
end $$;
grant execute on all functions in schema t to authenticated, anon, service_role;
