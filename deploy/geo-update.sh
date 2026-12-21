#!/bin/sh
# deploy/geo-update.sh — players-admin Task 6: refresh the offline DB-IP City Lite
# database at $PAC_GEO_DB. A thin wrapper, so a hand run and the backup loop are the
# same. tools/geo-update.cjs skips the download while the file is younger than 25
# days, so calling this daily means one download a month.
set -eu
: "${PAC_GEO_DB:?}"
exec node /app/tools/geo-update.cjs --out "$PAC_GEO_DB"
