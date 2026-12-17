#!/usr/bin/env bash
# Tagesabschluss für den LSN-Daueranlauf: neue Tabellen (data/lsn) und Rohantworten (archiv/lsn) per PR ins Repo, direkt mergen, spiegeln.
# Aufruf aus der Repo-Wurzel:  FORGE_TOKEN=... scripts/lsn-tagesabschluss.sh
# FORGE_TOKEN: kurzlebiges Token der Forge (scope repo:write für levino/steuerdaten-deutschland).
set -euo pipefail

API="https://forge.levinkeller.de/api/v3/repos/levino/steuerdaten-deutschland"
: "${FORGE_TOKEN:?FORGE_TOKEN fehlt}"
heute="$(date +%Y-%m-%d)"
zweig="lsn-abzug-$heute"

if [ -z "$(git status --porcelain -- data/lsn archiv/lsn)" ]; then
  echo "Keine neuen LSN-Dateien."; exit 0
fi
anzahl="$(git status --porcelain -uall -- data/lsn | grep -c '\.tsv' || true)"
tabellen="$(git status --porcelain -uall -- data/lsn | grep '\.tsv' | sed -E 's#.*data/lsn/([^/]+)/.*#\1#' | sort -u | wc -l | tr -d ' ')"

git fetch origin main
git switch -c "$zweig" origin/main 2>/dev/null || git switch "$zweig"
git add data/lsn archiv/lsn
git commit -q -m "LSN-Abzug $heute: $anzahl neue Stichtage aus $tabellen Tabellen"
git push -q -u origin "$zweig"

body="$(printf 'Automatischer Tagesabschluss des LSN-Daueranlaufs (Mac Studio).\n\n- %s neue Stichtage (TSV) aus %s Tabellen\n- Rohantworten gzip-komprimiert in archiv/lsn/ (SHA-256)\n' "$anzahl" "$tabellen")"
nummer="$(curl -fsS -X POST "$API/pulls" -H "Authorization: Bearer $FORGE_TOKEN" -H 'content-type: application/json' \
  -d "{\"title\":\"LSN-Abzug $heute\",\"head\":\"$zweig\",\"base\":\"main\",\"body\":\"$body\"}" | sed -nE 's/.*"number": *([0-9]+).*/\1/p' | head -1)"
[ -n "$nummer" ] || { echo "PR konnte nicht angelegt werden"; exit 1; }
curl -fsS -X PUT "$API/pulls/$nummer/merge" -H "Authorization: Bearer $FORGE_TOKEN" -H 'content-type: application/json' -d '{"merge_method":"merge"}' >/dev/null
echo "PR $nummer gemergt."

git fetch -q origin main
if git remote | grep -qx github; then git push -q github origin/main:main && git lfs push github origin/main; fi
git switch -q main && git merge -q --ff-only origin/main
