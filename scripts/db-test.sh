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

run -f "$DB_DIR/tests/00_supabase_shim.sql"
for f in "$DB_DIR"/migrations/*.sql; do run -f "$f"; done
run -f "$DB_DIR/tests/helpers.sql"
run -f "$DB_DIR/tests/10_fixtures.sql"
run -f "$DB_DIR/tests/20_tests.sql" 2>&1 | sed -n 's/.*NOTICE:  //p; /GEÇTİ/p'
