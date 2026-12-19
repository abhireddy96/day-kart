#!/usr/bin/env bash
# Runs the database tests against a local Postgres.
# Usage: PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB=hd_test_$$
createdb "$DB"
trap 'dropdb "$DB"' EXIT
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f tests/stub_auth.sql
for f in migrations/*.sql; do psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$f"; done
psql -q -tA -v ON_ERROR_STOP=1 -d "$DB" -f tests/run_tests.sql | tee /tmp/hd_test_out.txt
grep -q 'ALL PASSED' /tmp/hd_test_out.txt
psql -q -tA -v ON_ERROR_STOP=1 -d "$DB" -f tests/run_tests_communities.sql | tee /tmp/hd_test_out2.txt
grep -q 'ALL PASSED' /tmp/hd_test_out2.txt
psql -q -tA -v ON_ERROR_STOP=1 -d "$DB" -f tests/run_tests_upi.sql | tee /tmp/hd_test_out3.txt
grep -q 'ALL PASSED' /tmp/hd_test_out3.txt
psql -q -tA -v ON_ERROR_STOP=1 -d "$DB" -f tests/run_tests_advance.sql | tee /tmp/hd_test_out4.txt
grep -q 'ALL PASSED' /tmp/hd_test_out4.txt
