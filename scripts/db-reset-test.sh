#!/usr/bin/env bash
# YALNIZ TEST veritabanı içindir: uygulamanın tüm tablolarını, tiplerini ve
# fonksiyonlarını siler; ardından db-migrate.sh temiz şemayı yeniden kurar.
# Giriş hesapları (auth.users) silinmez; test verisi yükleyici profilleri yeniden yazar.
#
# Güvenlik kilitleri:
#  1. IMUSTRO_ENV=test olmalı.
#  2. Veritabanında test alan adı (@test.invalid) dışında tek bir kullanıcı varsa durur.
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL gerekli}"
[[ "${IMUSTRO_ENV:-}" == "test" ]] || { echo "Sıfırlama yalnız IMUSTRO_ENV=test ile çalışır" >&2; exit 1; }
psql_() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -X "$@"; }

real="$(psql_ -tA -c "select count(*) from auth.users where email is null or email not like '%@test.invalid'")"
if [[ "$real" != "0" ]]; then
  echo "Bu veritabanında test dışı $real kullanıcı var; sıfırlama yapılmayacak." >&2
  exit 1
fi

psql_ --single-transaction <<'SQL'
set client_min_messages = warning;
do $$
declare r record;
begin
  -- Yalnız public şemasındaki uygulama nesneleri; eklentilere ait nesnelere dokunulmaz.
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm')
             and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e') loop
    execute format('drop table if exists public.%I cascade', r.relname);
  end loop;
  for r in select p.oid::regprocedure as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public'
             and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop
    execute format('drop function if exists %s cascade', r.f);
  end loop;
  for r in select t.typname from pg_type t join pg_namespace n on n.oid = t.typnamespace
           where n.nspname = 'public' and t.typtype = 'e'
             and not exists (select 1 from pg_depend d where d.objid = t.oid and d.deptype = 'e') loop
    execute format('drop type if exists public.%I cascade', r.typname);
  end loop;
end $$;
-- Yardımcı şema ve migration kaydı (auth.users tetikleyicisi fonksiyonla birlikte düşer).
drop schema if exists internal cascade;
SQL
echo "Test veritabanı temizlendi."
