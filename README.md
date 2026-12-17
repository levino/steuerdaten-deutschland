# Steuerdaten Deutschland

Kommunale Steuersätze automatisch sammeln und **jede Zahl mit ihrer amtlichen Quelle belegen**.
Begonnen wird mit der Grundsteuer B in Niedersachsen.

Jeder Beleg enthält die URL des Dokuments, den Abrufzeitpunkt, den SHA-256 des
abgerufenen Originals, die Seite und das wörtliche Zitat. Die Dokumente selbst
liegen in `archiv/` (Git LFS).

## Daten

| Datei | Inhalt |
|---|---|
| `data/grundsteuer-b/belege.csv` | alle Belege, eine Zeile je Gemeinde, Steuerart und Jahr |
| `data/grundsteuer-b/STAND.md` | Abdeckung, Abgleich mit dem Ausgangsdatensatz, offene Widersprüche |
| `data/grundsteuer-b/gemeinden/<AGS>.json` | Lauf je Gemeinde: Belege, Protokoll der geprüften Dokumente |
| `data/grundsteuer-b/ausgangsdaten.json` | Ausgangsdatensatz (Erwartungswerte) mit Quelle |
| `data/websites.json` | offizielle Websites der Gemeinden (Wikidata) |
| `archiv/` | belegende Dokumente, benannt nach SHA-256 |

## Benutzung

Voraussetzungen: Node 22, pnpm, `poppler-utils` (pdftotext, pdfseparate, pdfunite),
für `--browser` ein installiertes Chrome (`CHROME_PATH`).

```sh
pnpm install
pnpm seed                         # Ausgangsdatensatz laden und archivieren
pnpm websites                     # Websites aus Wikidata
pnpm sammeln --kreis Hildesheim   # oder --ags 03254026,03254021 oder --limit 50 --offen
pnpm bericht                      # belege.csv und STAND.md erzeugen
pnpm text <pdf-url> [begriff]     # Hilfe: Text eines PDFs seitenweise ansehen
pnpm test
```

Optionen für `sammeln`: `--parallel 4`, `--seiten 60` (Seiten je Website), `--pdfs 15`
(PDFs je Gemeinde), `--browser` (Headless Chrome), `--offen` (nur noch nicht durchsuchte).

Mit gesetztem `ANTHROPIC_API_KEY` liest ein Sprachmodell PDFs, bei denen die Regeln
nichts finden. Seine Angaben werden nur übernommen, wenn das genannte Zitat
wörtlich auf der genannten Seite steht.

Der Plan steht in [docs/PLAN.md](docs/PLAN.md).

## Repositories

Hauptrepo: https://forge.levinkeller.de/levino/steuerdaten-deutschland
Spiegel: https://github.com/levino/steuerdaten-deutschland
