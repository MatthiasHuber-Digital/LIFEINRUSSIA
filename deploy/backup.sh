#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

storage=${LAR_STORAGE_ROOT:-$(sed -n 's/^LAR_STORAGE_ROOT=//p' .env)}
case "$storage" in /*) ;; *) echo 'Set an absolute LAR_STORAGE_ROOT.' >&2; exit 1;; esac
: "${RESTIC_REPOSITORY:?Set the encrypted off-server RESTIC_REPOSITORY}"
: "${RESTIC_PASSWORD_FILE:?Set RESTIC_PASSWORD_FILE}"
export RESTIC_REPOSITORY RESTIC_PASSWORD_FILE
umask 077
mkdir -p "$storage/.backup"
exec 9>"$storage/.backup/lock"
flock -n 9

dump="$storage/.backup/database.dump"
resume=false
finish() {
  status=$?
  trap - EXIT HUP INT TERM
  rm -f "$dump"
  if "$resume"; then docker compose start app || status=1; fi
  exit "$status"
}
trap finish EXIT
trap 'exit 1' HUP INT TERM

# Restic reads one consistent set of state, files, and database records.
# Stop writers for the backup window, then resume even when the backup fails.
if [ -n "$(docker compose ps --status running -q app)" ]; then
  resume=true
  docker compose stop app
fi
docker compose exec -T db pg_dump -U life_in_russia -d life_in_russia -Fc >"$dump"
restic backup --tag lar-consistent --exclude "$storage/media/staging" --exclude "$storage/media/videos/staging" "$dump" "$storage/state" "$storage/media"
date +%s >"$storage/.backup/last-success"
