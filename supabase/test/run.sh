#!/usr/bin/env bash
# Applies stub + migrations + seed + scenario tests to a throwaway local
# Postgres database. Needs psql and a server reachable as the postgres role.
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${FQ_TEST_DB:-fq_test}
as_pg() { if [ "$(id -u)" = 0 ]; then su postgres -c "$1"; else bash -c "$1"; fi; }
as_pg "dropdb --if-exists $DB && createdb $DB"
for f in test/00_supabase_stub.sql migrations/*.sql seed.sql test/10_scenarios.sql; do
  echo "── $f"
  if ! out=$(as_pg "psql -q -X -v ON_ERROR_STOP=1 -d $DB -f $PWD/$f" 2>&1); then
    echo "$out"; echo "FAILED: $f"; exit 1
  fi
  echo "$out" | grep -v "wal_level" | grep -v "^$" || true
done
echo "All database scenarios passed."
