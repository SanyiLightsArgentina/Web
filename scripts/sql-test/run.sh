#!/bin/sh
# Applies the Supabase stub, then each migration twice (they must be idempotent),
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
  until docker exec "$container" pg_isready -U postgres -q 2>/dev/null; do sleep 1; done
  sleep 1
  run_sql() { docker exec -i -e PGOPTIONS "$container" psql -U postgres -X -q -v ON_ERROR_STOP=1 < "$1"; }
fi

run_sql scripts/sql-test/stub.sql
for migration in scripts/price-list-and-metrics.sql; do
  run_sql "$migration"
  run_sql "$migration"
  run_sql "scripts/sql-test/$(basename "$migration" .sql).test.sql"
done
