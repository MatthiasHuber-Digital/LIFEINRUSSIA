#!/bin/sh
set -eu
if [ "$#" -ne 1 ] || [ ! -s "$1" ]; then
  echo "Usage: $0 /path/to/restored/database.dump" >&2
  exit 1
fi
dump=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
cd "$(dirname "$0")/.."

if [ -n "$(docker compose ps --status running -q app)" ]; then
  echo 'Stop the app before restoring into the empty database.' >&2
  exit 1
fi
relations=$(docker compose exec -T db psql -XAt -v ON_ERROR_STOP=1 -U life_in_russia -d life_in_russia \
  -c "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid WHERE n.nspname='public';")
if [ "$relations" -ne 0 ]; then
  echo 'The target database is not empty. Use a fresh storage root for the restore.' >&2
  exit 1
fi
docker compose exec -T db pg_restore --no-owner --no-privileges --exit-on-error --single-transaction \
  -U life_in_russia -d life_in_russia <"$dump"

# A backup can contain subscriptions withdrawn after the snapshot was taken.
docker compose exec -T db psql -X -v ON_ERROR_STOP=1 -U life_in_russia -d life_in_russia <<'SQL'
DO $$
BEGIN
  IF to_regclass('public.lar_newsletter_opt_ins') IS NOT NULL THEN
    UPDATE public.lar_newsletter_opt_ins SET restored=true;
  END IF;
END
$$;
SQL
