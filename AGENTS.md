# Anleitung für Agenten

Dieses Repo sammelt kommunale Steuersätze und belegt jede Zahl mit ihrer amtlichen Quelle.
Es läuft **lokal**, nicht in CI. Ergebnisse und Quellen werden committet.

## Grundregeln

- **Keine Zahl ohne Fundstelle.** Jeder Wert braucht URL, Abrufzeitpunkt, SHA-256, Seite und wörtliches Zitat.
  Werte niemals von Hand eintragen oder schätzen.
- **Widersprüche nicht auflösen durch Raten.** Wenn Dokumente sich widersprechen, bleibt der Wert offen
  und steht in `STAND.md`. Ein Mensch entscheidet.
- **Maßgeblich sind die JSON-Dateien** unter `data/grundsteuer-b/gemeinden/<AGS>.json` (Schema: `src/lib/schema.ts`).
  Keine committete Datenbank: `pnpm db` baut in Sekunden eine lokale SQLite unter `.cache/` (mit `--dump` auch SQL für Postgres).
- **Quellen liegen in `archiv/`** (Git LFS), benannt nach SHA-256. Nie löschen, nur ergänzen.
- Öffentliches Repo: keine Namen von Auftraggebern oder Privatpersonen, nur öffentliche Quellen.
- Code: TypeScript, funktional (reine Funktionen in `src/lib/`, Effekte in `src/cli/`), Tests mit Vitest.

## „Mach ein Update“

1. `git checkout main && git pull && git lfs pull`
2. `git checkout -b update-$(date +%Y-%m-%d)`
3. `pnpm install`
4. `pnpm aktualisieren`
   (Websites aus Wikidata, neuer LSN-Jahrgang, Vergleichsbasis, alle Gemeinden neu durchsuchen, Bericht, Schemaprüfung; dauert einige Stunden.
   Zum Fortsetzen nach Abbruch: `pnpm sammeln --alle --offen` und danach `pnpm bericht && pnpm validieren`.)
5. Commit mit Zusammenfassung aus `data/grundsteuer-b/STAND.md` (neu belegt, geändert, Abweichungen, Widersprüche).
6. Push (Forge: `forge.levinkeller.de/levino/steuerdaten-deutschland`), PR öffnen und **direkt mergen**.
   Danach `main` zusätzlich auf den GitHub-Spiegel pushen.

Für einzelne Gemeinden oder Kreise: `pnpm sammeln --ags 03254026` bzw. `pnpm sammeln --kreis Hildesheim`.
Um in ein PDF zu schauen: `pnpm text <url> [suchbegriff]`.

## Amtliche Statistik: LSN-Online

`pnpm lsn` zieht die Regionaldatenbank des Landesamts für Statistik Niedersachsen ab
(rund 960 Tabellen, viele je Gemeinde und seit den 1980ern). Es gibt keine API; das Skript
bedient die ASP-Formulare mit Sitzungscookie (Ablauf in `src/lsn/sitzung.ts` und `src/lsn/parse.ts`).

- Ablage als Text in Git (`src/lsn/tsv.ts`): `data/lsn/katalog.tsv`, je Tabelle und Stichtag
  `data/lsn/<CODE>/<YYYYMM>.tsv` (eine Zeile je Region: region, name, s0, s1, … als Rohtext wie veröffentlicht)
  und `data/lsn/<CODE>/meta.json` (Quelle, Kopfzeilen = Bedeutung der Spalten, Fußnoten).
- `pnpm db` normalisiert beim Laden in die SQLite: `lsn_regionen` (AGS, Typ, Kreis), `lsn_merkmale`
  (maschinenlesbarer Schlüssel wie `hebesatz_grundsteuer_b`, Bezeichnung, Einheit) und `lsn_werte`; die Sicht
  `lsn_daten` verbindet alles (Zahl als `zahl`, Statistikzeichen wie „-“ als `zeichen`). Schlüssel werden aus den
  Spaltennamen gebildet; für wichtige Tabellen gepflegte Schlüssel in `data/lsn/merkmale.json`.
- `pnpm lsn katalog`, `pnpm lsn abruf --tabelle K9200002`, `pnpm lsn abruf --alle` (Tage).
- Nach Änderungen am Parser: `pnpm lsn neu-einlesen [--tabelle CODE]` erzeugt die TSV aus dem Archiv neu (ohne Netz).
- Tabellen mit Kategorien je Region (Kopfzeile je Region, darunter z. B. Altersgruppen) bekommen in der TSV eine Spalte `kategorie`.
- Rohantworten gzip-komprimiert in `archiv/lsn/` mit SHA-256.
- Fortsetzbar: vorhandene Dateien werden übersprungen. Standard: 6 parallele Sitzungen (`--parallel`), 0,5 s Pause je Sitzung (`--pause`).
  Lasttest 18.12.2026: bis 8 parallel ohne Fehler, ab 16 deutlich langsamer. Nicht über 8 gehen.
- Der Daueranlauf läuft auf dem Mac Studio (tmux). Ablauf Schritt für Schritt: `docs/MAC-STUDIO.md`.

## Amtliche Statistik: GENESIS (Regionaldatenbank, Destatis)

`pnpm genesis` ruft Tabellen über den GENESIS-Webservice ab (`src/genesis/ffcsv.ts`, `src/cli/genesis.ts`):
`pnpm genesis logincheck [--db regionalstatistik|destatis]`, `pnpm genesis abruf --tabelle 71231-01-03-5 [--von 1990]`,
`pnpm genesis neu-einlesen`. Hebesätze je Gemeinde: Regionaldatenbank-Tabelle 71231-01-03-5.

- Nur POST, Zugang in den Headern `username`/`password` (kein Authorization-Header), User-Agent schlicht „Mozilla/5.0“
  (der Filter vor regionalstatistik.de blockt viele Browser-UAs).
- Regionaldatenbank: eigenes Konto, `REGIONALSTATISTIK_USER`/`REGIONALSTATISTIK_PASSWORT`; Tokens gehen dort nicht.
  Destatis: `GENESIS_TOKEN` (oder `GENESIS_USER`/`GENESIS_PASSWORT`), Host `genesis.destatis.de`.
- Ablage: `data/genesis/<db>/<TABELLE>/werte.tsv` (Langformat: zeit, ebene, region, name, kategorie, merkmal, bezeichnung,
  einheit, wert, q) und `meta.json`; Rohantwort gzip in `archiv/genesis/`. `pnpm db` lädt `genesis_werte` und `genesis_abrufe`.

## Wenn etwas nicht gefunden wird

Im Protokoll der Gemeindedatei steht, welche Dokumente geprüft wurden und warum sie nichts ergaben
(„kein Jahr“, „Scan ohne Textebene“, „betrifft eine andere Gemeinde“ …). Verbesserungen gehören in
die Regeln (`src/lib/extraktion.ts`, `src/lib/suche.ts`) mit einem Test in `test/`, nicht in die Daten.
