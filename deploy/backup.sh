#!/bin/sh
# deploy/backup.sh — containers-login Task 13 (goal 8): the nightly backup.
# Runs in the relay image (compose service "backup"). tools/export-db.cjs
# pages the whole game database from the relay over the inside network
# (http://relay:8766; nginx 404s /export) into /backups/pac-<UTC time>.json;
# the newest BACKUP_KEEP files stay. The password comes from the secret file
# PAC_ADMIN_PASS_FILE; it is never an argument and never printed.
#   sh /backup.sh loop   — every day at BACKUP_HOUR (UTC), for good
#   sh /backup.sh once   — one backup now
# Each day it first calls /geo-update.sh (the DB-IP geo file; a monthly download).
# players-admin T7: after a good backup, tools/export-visits.cjs appends the
# new visits to /backups/visits-<YYYY-MM>.jsonl (cursor /backups/visits.since).
# prune matches pac-*.json only: the visit files are kept for good.
# Numbers: deploy/limits.env.
set -u
: "${BACKUP_KEEP:?}" "${BACKUP_HOUR:?}"
DIR=/backups

# seconds until the next BACKUP_HOUR:00 UTC
until_next() {
  now=$(date -u +%s)
  at=$(date -u -d "today ${BACKUP_HOUR}:00" +%s)
  [ "$at" -gt "$now" ] || at=$(date -u -d "tomorrow ${BACKUP_HOUR}:00" +%s)
  echo $((at - now))
}
# only the backup files, newest first; all but BACKUP_KEEP go
prune() {
  ls -1t "$DIR"/pac-*.json 2>/dev/null | tail -n +$((BACKUP_KEEP + 1)) | xargs -r rm -f --
}
# a failed export prunes nothing, so the good files stay
backup_once() {
  out="$DIR/pac-$(date -u +%Y%m%dT%H%M%SZ).json"
  if node /app/tools/export-db.cjs --url http://relay:8766 --out "$out"; then
    prune
    # a failed visits export is reported; the backup itself stays good
    visits_once || echo "backup: visits export failed (exit $?)"
  else
    echo "backup: export failed (exit $?); nothing pruned"
    return 1
  fi
}
# the visits since the cursor, appended to this month's file (UTC)
visits_once() {
  node /app/tools/export-visits.cjs --url http://relay:8766 --cursor "$DIR/visits.since" \
    --out "$DIR/visits-$(date -u +%Y-%m).jsonl"
}
loop() {
  while :; do
    sleep "$(until_next)"
    # players-admin T6: daily call, a download only when the file is 25+ days old;
    # a failure never stops the backup
    sh /geo-update.sh || true
    backup_once || true
  done
}

case "${1:-loop}" in
  loop) loop ;;
  once) backup_once ;;
  *) echo "usage: backup.sh [loop|once]" >&2; exit 1 ;;
esac
