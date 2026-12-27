#!/usr/bin/env bash
# Applies the migrations of this commit that the database in DB_URL lacks, and checks the result. Does nothing when it has them
# all, so going back to an older release never touches the database, although that one knows fewer migrations.
set -euo pipefail
cd "$(dirname "$0")/.."
if deploy/check-migrations.sh; then
  echo 'The database is up to date.'
else
  supabase db push --remote="$DB_URL" --yes
  deploy/check-migrations.sh
fi
# Browsers must not reach the tables.
problems=$(psql "$DB_URL" -v ON_ERROR_STOP=1 -At -f supabase/check.sql)
[ -z "$problems" ] || { echo "$problems"; exit 1; }
