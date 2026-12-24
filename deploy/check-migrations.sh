#!/usr/bin/env bash
# Fails when the database in DB_URL lacks a migration of this commit, because the new server may need it.
set -euo pipefail
cd "$(dirname "$0")/../supabase/migrations"
applied=$(psql "$DB_URL" -v ON_ERROR_STOP=1 -At -c 'select version from supabase_migrations.schema_migrations')
missing=0
for file in *.sql; do
  grep -qx "${file%%_*}" <<<"$applied" || { echo "Not in the database yet: $file"; missing=1; }
done
[ "$missing" = 0 ] || { echo 'Approve "Migrate database" first, then run this job again.'; exit 1; }
