#!/usr/bin/env bash
# Baut die SQLite (und den SQL-Dump) aus dem aktuellen main und stellt beides als Release auf die Forge.
# Aufruf aus der Repo-Wurzel:  FORGE_TOKEN=... scripts/db-release.sh
set -euo pipefail
API="https://forge.levinkeller.de/api/v3/repos/levino/steuerdaten-deutschland"
: "${FORGE_TOKEN:?FORGE_TOKEN fehlt}"
tag="daten-$(date -u +%Y-%m-%d-%H%M)"
sha="$(git rev-parse HEAD)"

pnpm -s db --dump
gzip -9 -kf .cache/steuerdaten.sqlite
gzip -9 -kf .cache/steuerdaten.sql

body="Datenstand $(date +%Y-%m-%d), Commit $sha. Entpacken und abfragen: gunzip steuerdaten.sqlite.gz && sqlite3 steuerdaten.sqlite. Postgres: gunzip steuerdaten.sql.gz && psql DB -f steuerdaten.sql. Selbst bauen: pnpm db."
antwort="$(curl -fsS -X POST "$API/releases" -H "Authorization: Bearer $FORGE_TOKEN" -H 'content-type: application/json' \
  -d "{\"tag_name\":\"$tag\",\"target_commitish\":\"$sha\",\"name\":\"Daten $tag\",\"body\":\"$body\"}")"
upload="$(printf '%s' "$antwort" | sed -nE 's/.*"upload_url": *"([^"{]+).*/\1/p' | head -1)"
[ -n "$upload" ] || { echo "Release angelegt, aber keine upload_url: $antwort"; exit 1; }
for f in .cache/steuerdaten.sqlite.gz .cache/steuerdaten.sql.gz; do
  curl -fsS -X POST "$upload?name=$(basename "$f")" -H "Authorization: Bearer $FORGE_TOKEN" \
    -H 'content-type: application/gzip' --data-binary @"$f" >/dev/null
  echo "hochgeladen: $(basename "$f")"
done
echo "Release $tag fertig."
