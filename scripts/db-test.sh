#!/usr/bin/env bash
# Migration'ları boş bir Postgres'e uygular ve RLS/kural testlerini çalıştırır.
# Kullanım: DATABASE_URL=postgres://... scripts/db-test.sh
#   DATABASE_URL yoksa geçici bir yerel Postgres (initdb) açılır ve sonunda kapatılır.
# Docker veya Supabase hesabı gerekmez: CI'da ücretsiz ve hızlı.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB_DIR="$ROOT/supabase"

if [[ -z "${DATABASE_URL:-}" ]]; then
  if [[ "$(id -u)" == 0 ]]; then echo "initdb root ile çalışmaz: normal kullanıcıyla çalıştırın veya DATABASE_URL verin" >&2; exit 1; fi
  PGBIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"
  TMP="$(mktemp -d)"
  trap '"$PGBIN/pg_ctl" -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$TMP"' EXIT
  "$PGBIN/initdb" -D "$TMP/data" -U postgres -A trust >/dev/null
  "$PGBIN/pg_ctl" -D "$TMP/data" -o "-k $TMP -p 54329 -c listen_addresses=''" -l "$TMP/log" start >/dev/null
  DATABASE_URL="postgresql://postgres@/postgres?host=$TMP&port=54329"
fi

run() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -X "$@"; }
# Supabase'teki gibi: migration'lar süper kullanıcı olmayan sahip rolüyle çalışır.
run_owner() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -X -c "set role app_owner" "$@"; }

run -f "$DB_DIR/tests/00_supabase_shim.sql"
for f in "$DB_DIR"/migrations/*.sql; do run_owner -f "$f"; done
run_owner -f "$DB_DIR/tests/helpers.sql"
run_owner -f "$DB_DIR/tests/10_fixtures.sql"
for t in "$DB_DIR"/tests/[2-9][0-9]_*tests.sql; do
  run_owner -f "$t" 2>&1 | sed -n 's/.*NOTICE:  //p; /GEÇTİ/p; /ERROR/p'
done

# Test verisi üretecinin çıktısı şemaya ve kısıtlara uyuyor mu? (ayrı, boş veritabanında)
if command -v pnpm >/dev/null; then
  run -c "set client_min_messages = warning" -c "drop database if exists imustro_seed" -c "create database imustro_seed"
  SEED_URL="$(printf '%s' "$DATABASE_URL" | sed -E 's#/[^/?]*(\?|$)#/imustro_seed\1#')"
  DATABASE_URL="$SEED_URL"
  run -f "$DB_DIR/tests/00_supabase_shim.sql"
  for f in "$DB_DIR"/migrations/*.sql; do run_owner -f "$f"; done
  pnpm --silent --dir "$ROOT/packages/seed" sql | run_owner -f -
  run -c "select 'ok - test verisi yüklendi: ' || (select count(*) from public.pages) || ' sayfa, ' || (select count(*) from public.enrollments) || ' kayıt'" -tA
fi
