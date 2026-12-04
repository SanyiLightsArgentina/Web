#!/bin/sh
# Applies the Supabase stub, then each migration's .before.sql fixture if any, then each migration twice (they must be idempotent),
# then its tests. Uses $DATABASE_URL (an empty database) when set; otherwise starts a
# throwaway postgres:16 container. Usage: npm run test:sql
set -eu
export PGOPTIONS='-c client_min_messages=warning'
cd "$(dirname "$0")/../.."

if [ -n "${DATABASE_URL:-}" ]; then
  run_sql() { psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -f "$1"; }
else
  container="sanyi-sql-test-$$"
  docker run -d --rm --name "$container" -e POSTGRES_PASSWORD=postgres postgres:16 >/dev/null
  trap 'docker rm -f "$container" >/dev/null 2>&1' EXIT
  # TCP only answers once initdb's temporary socket-only server has stopped.
  tries=0
  until docker exec "$container" pg_isready -h 127.0.0.1 -U postgres -q 2>/dev/null; do
    tries=$((tries + 1)); [ "$tries" -lt 60 ] || { echo 'postgres did not start' >&2; exit 1; }
    sleep 1
  done
  run_sql() { docker exec -i -e PGOPTIONS "$container" psql -U postgres -X -q -v ON_ERROR_STOP=1 < "$1"; }
fi

run_sql scripts/sql-test/stub.sql
for migration in scripts/price-list-and-metrics.sql; do
  # An optional fixture puts the database in the state the migration must upgrade.
  before="scripts/sql-test/$(basename "$migration" .sql).before.sql"
  if [ -f "$before" ]; then run_sql "$before"; fi
  run_sql "$migration"
  run_sql "$migration"
  run_sql "scripts/sql-test/$(basename "$migration" .sql).test.sql"
done
