# Anleitung für Agenten

Dieses Repo sammelt kommunale Steuersätze und belegt jede Zahl mit ihrer amtlichen Quelle.
Es läuft **lokal**, nicht in CI. Ergebnisse und Quellen werden committet.

## Grundregeln

- **Keine Zahl ohne Fundstelle.** Jeder Wert braucht URL, Abrufzeitpunkt, SHA-256, Seite und wörtliches Zitat.
  Werte niemals von Hand eintragen oder schätzen.
- **Widersprüche nicht auflösen durch Raten.** Wenn Dokumente sich widersprechen, bleibt der Wert offen
  und steht in `STAND.md`. Ein Mensch entscheidet.
- **Maßgeblich sind die JSON-Dateien** unter `data/grundsteuer-b/gemeinden/<AGS>.json` (Schema: `src/lib/schema.ts`).
  Keine CSV, keine committete Datenbank. `pnpm db` baut eine lokale SQLite unter `.cache/` für Abfragen.
- **Quellen liegen in `archiv/`** (Git LFS), benannt nach SHA-256. Nie löschen, nur ergänzen.
- Öffentliches Repo: keine Namen von Auftraggebern oder Privatpersonen, nur öffentliche Quellen.
- Code: TypeScript, funktional (reine Funktionen in `src/lib/`, Effekte in `src/cli/`), Tests mit Vitest.

## „Mach ein Update“

1. `git checkout main && git pull && git lfs pull`, außerdem `cd lsn-dolt && dolt pull` (Einrichtung: `docs/DOLT.md`)
2. `git checkout -b update-$(date +%Y-%m-%d)`
3. `pnpm install`
4. `pnpm aktualisieren`
   (Websites aus Wikidata, neuer LSN-Jahrgang, Vergleichsbasis, alle Gemeinden neu durchsuchen, Bericht, Schemaprüfung; dauert einige Stunden.
   Zum Fortsetzen nach Abbruch: `pnpm sammeln --alle --offen` und danach `pnpm bericht && pnpm validieren`.)
5. Commit mit Zusammenfassung aus `data/grundsteuer-b/STAND.md` (neu belegt, geändert, Abweichungen, Widersprüche).
6. Push (Forge: `forge.levinkeller.de/levino/steuerdaten-deutschland`), PR öffnen und **direkt mergen**.
   Danach `main` zusätzlich auf den GitHub-Spiegel pushen. Neue LSN-Daten: `pnpm lsn commit` und in `lsn-dolt/` `dolt push`.

Für einzelne Gemeinden oder Kreise: `pnpm sammeln --ags 03254026` bzw. `pnpm sammeln --kreis Hildesheim`.
Um in ein PDF zu schauen: `pnpm text <url> [suchbegriff]`.

## Amtliche Statistik: LSN-Online (Dolt)

`pnpm lsn` zieht die Regionaldatenbank des Landesamts für Statistik Niedersachsen ab
(rund 960 Tabellen, viele je Gemeinde und seit den 1980ern). Es gibt keine API; das Skript
bedient die ASP-Formulare mit Sitzungscookie (Ablauf in `src/lsn/sitzung.ts` und `src/lsn/parse.ts`).

- Die Daten liegen in einer **Dolt-Datenbank** (versioniertes SQL, eigenes Repo) unter `lsn-dolt/`
  (oder `LSN_DOLT`), nicht in Git. Einrichten, Schema und Abfragen: `docs/DOLT.md`.
  Ohne geklonte Datenbank laufen `pnpm seed`, `pnpm sammeln` und `pnpm bericht` nicht.
- `pnpm lsn katalog` aktualisiert die Tabelle `katalog`.
- `pnpm lsn abruf --tabelle K9200002` holt eine Tabelle, `pnpm lsn abruf --alle` alles (Tage).
- `pnpm lsn commit` committet in Dolt; danach `dolt push` im Ordner `lsn-dolt/`.
- Rohantworten gzip-komprimiert in `archiv/lsn/` (Git LFS) mit SHA-256; die Datenbank verweist darauf.
- Fortsetzbar: bereits abgerufene Stichtage werden übersprungen. Standardpause 3 s zwischen Anfragen (`--pause`);
  nicht verkürzen, der Server ist alt.
- Der Daueranlauf läuft auf dem Mac Studio (tmux). Ablauf Schritt für Schritt: `docs/MAC-STUDIO.md`.

## Wenn etwas nicht gefunden wird

Im Protokoll der Gemeindedatei steht, welche Dokumente geprüft wurden und warum sie nichts ergaben
(„kein Jahr“, „Scan ohne Textebene“, „betrifft eine andere Gemeinde“ …). Verbesserungen gehören in
die Regeln (`src/lib/extraktion.ts`, `src/lib/suche.ts`) mit einem Test in `test/`, nicht in die Daten.
