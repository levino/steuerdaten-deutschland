#!/usr/bin/env bash
# Tagesabschluss für den LSN-Daueranlauf: Dolt committen und pushen, neue Rohantworten per PR ins Git-Repo.
# Aufruf aus der Repo-Wurzel:  FORGE_TOKEN=... scripts/lsn-tagesabschluss.sh
# FORGE_TOKEN: kurzlebiges Token der Forge (scope repo:write für levino/steuerdaten-deutschland).
set -euo pipefail

API="https://forge.levinkeller.de/api/v3/repos/levino/steuerdaten-deutschland"
: "${FORGE_TOKEN:?FORGE_TOKEN fehlt}"
heute="$(date +%Y-%m-%d)"
zweig="lsn-abzug-$heute"

# 1. Datenbank: committen und pushen
pnpm -s lsn commit
( cd "${LSN_DOLT:-lsn-dolt}" && if dolt remote | grep -qx origin; then dolt push origin main; else echo "Dolt: kein Remote origin, nur lokal committet"; fi )

# 2. Rohantworten im Git-Archiv
if [ -z "$(git status --porcelain -- archiv/lsn)" ]; then
  echo "Keine neuen Rohantworten."; exit 0
fi
anzahl="$(git status --porcelain -uall -- archiv/lsn | wc -l | tr -d ' ')"
tabellen="$(cd "${LSN_DOLT:-lsn-dolt}" && dolt sql -r csv -q 'SELECT COUNT(DISTINCT tabelle) FROM abrufe' | tail -1)"

git fetch origin main
git switch -c "$zweig" origin/main 2>/dev/null || git switch "$zweig"
git add archiv/lsn
git commit -q -m "LSN-Abzug $heute: $anzahl neue Rohantworten (Datenbank: $tabellen Tabellen)"
git push -q -u origin "$zweig"

body="$(printf 'Automatischer Tagesabschluss des LSN-Daueranlaufs (Mac Studio).\\n\\n- %s neue Rohantworten in archiv/lsn/ (gzip, SHA-256)\\n- Datenbank (Dolt, levino/lsn-niedersachsen): %s Tabellen\\n' "$anzahl" "$tabellen")"
nummer="$(curl -fsS -X POST "$API/pulls" -H "Authorization: Bearer $FORGE_TOKEN" -H 'content-type: application/json' \
  -d "{\"title\":\"LSN-Abzug $heute\",\"head\":\"$zweig\",\"base\":\"main\",\"body\":\"$body\"}" | sed -nE 's/.*"number": *([0-9]+).*/\1/p' | head -1)"
[ -n "$nummer" ] || { echo "PR konnte nicht angelegt werden"; exit 1; }
curl -fsS -X PUT "$API/pulls/$nummer/merge" -H "Authorization: Bearer $FORGE_TOKEN" -H 'content-type: application/json' -d '{"merge_method":"merge"}' >/dev/null
echo "PR $nummer gemergt."

git fetch -q origin main
if git remote | grep -qx github; then git push -q github origin/main:main && git lfs push github origin/main; fi
git switch -q main && git merge -q --ff-only origin/main
