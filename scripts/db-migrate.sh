#!/usr/bin/env bash
# Henüz uygulanmamış migration'ları sırayla uygular. Her dosya tek transaction;
# uygulananlar internal.schema_migrations tablosunda tutulur (tekrar çalıştırmak güvenli).
# Kullanım: DATABASE_URL=postgresql://... scripts/db-migrate.sh
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL gerekli}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
psql_() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -X "$@"; }

psql_ -c "create schema if not exists internal;
          create table if not exists internal.schema_migrations (
            filename text primary key, applied_at timestamptz not null default now());"

applied="$(psql_ -tA -c "select filename from internal.schema_migrations")"
count=0
for f in "$ROOT"/supabase/migrations/*.sql; do
  name="$(basename "$f")"
  if grep -qxF "$name" <<<"$applied"; then continue; fi
  echo "Uygulanıyor: $name"
  psql_ --single-transaction -f "$f" \
    -c "insert into internal.schema_migrations (filename) values ('$name')"
  count=$((count + 1))
done
echo "Tamam: $count yeni migration uygulandı."
