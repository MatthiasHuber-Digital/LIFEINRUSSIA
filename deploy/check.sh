#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
storage=${LAR_STORAGE_ROOT:-$(sed -n 's/^LAR_STORAGE_ROOT=//p' .env)}
case "$storage" in /*) ;; *) echo 'Set an absolute LAR_STORAGE_ROOT.' >&2; exit 1;; esac
status=0
for volume in media postgres; do
  disk=$(df -P "$storage/$volume" | awk 'NR==2 {gsub(/%/,"",$5);print $5}')
  if [ "$disk" -ge "${LAR_DISK_WARN_PERCENT:-75}" ]; then
    echo "${volume} storage is ${disk}% used." >&2
    status=1
  fi
done
latest="$storage/.backup/last-success"
if [ -s "$latest" ]; then
  age=$(($(date +%s) - $(cat "$latest")))
else
  age=${LAR_BACKUP_MAX_AGE_SECONDS:-108000}
fi
if [ "$age" -ge "${LAR_BACKUP_MAX_AGE_SECONDS:-108000}" ]; then
  echo 'No recent successful backup.' >&2
  status=1
fi
if ! docker compose exec -T app node -e "fetch('http://localhost:5173/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"; then
  echo 'Application health check failed.' >&2
  status=1
fi
logs=$(docker compose logs --since 1h --no-color app)
if printf '%s\n' "$logs" | awk '/managed media upload failed/{ found=1 } END {exit !found}'; then
  echo 'A managed media upload failed in the past hour.' >&2
  status=1
fi
exit "$status"
