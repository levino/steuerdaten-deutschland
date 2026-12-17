# LSN-Datenbank (Dolt)

Die abgezogenen Tabellen von LSN-Online liegen nicht in Git, sondern in einer
[Dolt](https://github.com/dolthub/dolt)-Datenbank: SQL (MySQL-Dialekt) mit
Git-Logik (commit, branch, diff, push, pull) auf Zeilen- und Zellenebene.
Die Rohantworten des Landesamts liegen weiter mit SHA-256 im Git-Archiv
(`archiv/lsn/`, LFS); jede Zeile in `abrufe` verweist darauf.

## Einrichten

```sh
brew install dolt                       # macOS; Linux: siehe github.com/dolthub/dolt/releases
cd steuerdaten-deutschland
dolt clone levino/lsn-niedersachsen lsn-dolt   # DoltHub; ohne Remote legt `pnpm lsn` eine leere Datenbank an
```

Anderer Ort: Umgebungsvariable `LSN_DOLT=/pfad/zur/datenbank`.
Zum Pushen einmalig `dolt login` (DoltHub-Konto mit Schreibrecht).

## Schema

| Tabelle | Inhalt |
|---|---|
| `katalog` | alle Tabellen von LSN-Online: `code`, `titel` |
| `abrufe` | je Tabelle und Stichtag (`zeit` = YYYYMM oder `ohne`): Kopfzeilen, Fußnoten, URL, Abrufzeit, SHA-256 und Archivpfad der Rohantwort |
| `regionen` | Regionalschlüssel (`region`, AGS = `03` + region) und Name wie veröffentlicht |
| `werte` | jede veröffentlichte Zelle: `tabelle`, `zeit`, `region`, `spalte` (0 = erste Wertspalte), `wert` als Rohtext („1048,12“, „-“, „.“) |
| `hebesaetze` (Sicht) | K9200002 aufbereitet: `jahr`, `region`, `einwohner`, `grundsteuer_a`, `grundsteuer_b`, `gewerbesteuer` |

Was eine Spalte bedeutet, steht in `abrufe.kopf` der jeweiligen Tabelle.
Die Werte bleiben Rohtext, damit Sonderzeichen der Statistik (Geheimhaltung,
nichts vorhanden) nicht verloren gehen.

## Beispiele

```sh
cd lsn-dolt
dolt sql -q "SELECT * FROM hebesaetze WHERE region = '254026' ORDER BY jahr DESC"
dolt sql -q "SELECT code, titel FROM katalog WHERE titel LIKE '%Hund%'"
dolt diff HEAD~1 HEAD werte          # was hat sich seit dem letzten Abzug geändert?
dolt log --oneline
```

## Ablauf beim Abzug

1. `pnpm lsn abruf …` schreibt direkt in die Datenbank (Arbeitsstand).
2. `pnpm lsn commit` committet in Dolt.
3. `cd lsn-dolt && dolt push origin main`
4. Die neuen Rohantworten unter `archiv/lsn/` wie üblich per PR ins Git-Repo
   (`scripts/lsn-tagesabschluss.sh` erledigt 2 bis 4).
