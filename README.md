# Steuerdaten Deutschland

Kommunale Steuersätze automatisch sammeln und **jede Zahl mit ihrer amtlichen Quelle belegen**.
Begonnen wird mit der Grundsteuer B in Niedersachsen.

Jeder Beleg enthält die URL des Dokuments, den Abrufzeitpunkt, den SHA-256 des
abgerufenen Originals, die Seite und das wörtliche Zitat. Die Dokumente selbst
liegen in `archiv/` (Git LFS).

## Daten

| Datei | Inhalt |
|---|---|
| `data/grundsteuer-b/STAND.md` | Abdeckung, Abgleich mit der amtlichen Statistik (LSN), offene Widersprüche |
| `data/grundsteuer-b/gemeinden/<AGS>.json` | **maßgebliche Daten** je Gemeinde: Belege mit Fundstelle, Abgleich, Protokoll (Schema in `src/lib/schema.ts`, als Astro Content Collection nutzbar) |
| `data/grundsteuer-b/vergleichsbasis.json` | Gemeinden und Hebesätze laut LSN-Online (Erwartungswerte) mit Quelle |
| `data/lsn/` | Abzug von LSN-Online: Katalog und Tabellen je Stichtag |
| `data/websites.json` | offizielle Websites der Gemeinden (Wikidata) |
| `data/lsn/` | Abzug von LSN-Online (amtliche Statistik Niedersachsen): Katalog und Tabellen je Stichtag |
| `archiv/` | belegende Dokumente, benannt nach SHA-256 |

## Benutzung

Voraussetzungen: Node 22, pnpm, `poppler-utils` (pdftotext, pdfseparate, pdfunite),
für `--browser` ein installiertes Chrome (`CHROME_PATH`).

```sh
pnpm install
pnpm websites                     # Websites und Namen aus Wikidata
pnpm lsn abruf --tabelle K9200002 # LSN-Online: Hebesätze je Gemeinde (alle Jahre)
pnpm seed                         # Vergleichsbasis aus LSN bauen (ohne Netz)
pnpm sammeln --kreis Hildesheim   # oder --ags 03254026,03254021 oder --limit 50 --offen
pnpm bericht                      # STAND.md erzeugen
pnpm validieren                   # Schema und Archiv prüfen
pnpm db                           # lokale SQLite unter .cache/ für Abfragen
pnpm aktualisieren                # alles neu: Websites, alle Gemeinden, Bericht, Prüfung
pnpm text <pdf-url> [begriff]     # Hilfe: Text eines PDFs seitenweise ansehen
pnpm abgleichen                   # Belege neu mit der Vergleichsbasis abgleichen (ohne Netz)
pnpm lsn abruf --alle             # LSN-Online komplett (fortsetzbar, rate-limitiert)
pnpm test
```

Optionen für `sammeln`: `--parallel 4`, `--seiten 60` (Seiten je Website), `--pdfs 15`
(PDFs je Gemeinde), `--browser` (Headless Chrome), `--offen` (nur noch nicht durchsuchte).

Mit gesetztem `ANTHROPIC_API_KEY` liest ein Sprachmodell PDFs, bei denen die Regeln
nichts finden. Seine Angaben werden nur übernommen, wenn das genannte Zitat
wörtlich auf der genannten Seite steht.

Der Plan steht in [docs/PLAN.md](docs/PLAN.md), der Ablauf für Agenten in [AGENTS.md](AGENTS.md).

Es gibt bewusst keine CI, die scrapt: Updates laufen lokal, und das Ergebnis kommt samt Quellen als PR.

## Repositories

Hauptrepo: https://forge.levinkeller.de/levino/steuerdaten-deutschland
Spiegel: https://github.com/levino/steuerdaten-deutschland
