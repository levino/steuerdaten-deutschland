# LSN-Daueranlauf auf dem Mac Studio

Anleitung für einen Agenten, der auf dem Mac Studio arbeitet. Ziel: LSN-Online
vollständig abziehen (rund 960 Tabellen, alle Stichtage), rate-limitiert, über Tage
in tmux. Die Tabellen (TSV unter `data/lsn/`) und Rohantworten kommen einmal täglich als PR
ins Repo und werden direkt gemergt. Ohne Rückfragen ausführbar. Was der Mensch vorher tun muss, steht unter
„Voraussetzungen“.

## Voraussetzungen

- Ein für den Agenten freigegebener Ordner, z. B. `~/Projekte`. Den nennt Levin beim Start.
- Git-Zugang zur Forge `forge.levinkeller.de`. Das Token kommt aus dem
  git-forge-Connector (Werkzeug `token`, scope `repo:write`, Repository
  `levino/steuerdaten-deutschland`) oder liegt schon im Schlüsselbund. Tokens sind
  kurzlebig, also vor jedem Push und jedem Tagesabschluss ein neues holen.
- Homebrew. Falls etwas fehlt:
  `brew install node@22 pnpm git-lfs poppler tmux`

## Einrichten (einmalig)

```sh
cd <freigegebener Ordner>
git clone https://forge.levinkeller.de/levino/steuerdaten-deutschland.git
cd steuerdaten-deutschland
git lfs install && git lfs pull
git remote add github https://github.com/levino/steuerdaten-deutschland.git   # Spiegel, falls Zugang vorhanden
pnpm install
pnpm test
```

Kurzer Probelauf (wenige Sekunden):

```sh
pnpm lsn katalog
pnpm lsn abruf --tabelle K9200002 --max-zeiten 1
```

## Daueranlauf starten

```sh
tmux new-session -d -s lsn 'cd "$PWD" && mkdir -p .cache && pnpm lsn katalog && pnpm lsn abruf --alle 2>&1 | tee -a .cache/lsn-abruf.log'
```

- Fortsetzbar: vorhandene Dateien unter `data/lsn/` werden übersprungen.
  Nach Neustart, Absturz oder Netzausfall denselben Befehl erneut starten.
- Standard: 6 parallele Sitzungen, 0,5 s Pause je Sitzung. Lasttest: bis 8 parallel unauffällig,
  ab 16 deutlich langsamer. **Nicht über 8 gehen**, der Server ist ein öffentlicher Dienst.
- Stand ansehen: `tmux attach -t lsn` (mit Ctrl-b d wieder lösen) oder
  `tail -f .cache/lsn-abruf.log`.
- Fehlermeldungen einzelner Tabellen sind normal (leere Tabellen, Geheimhaltung).
  Bricht der Lauf ganz ab, neu starten. Kommt immer wieder derselbe Fehler, im Projekt melden.

## Täglich: Tagesabschluss

Einmal am Tag, solange der Lauf läuft:

```sh
FORGE_TOKEN=<frisches Token> scripts/lsn-tagesabschluss.sh
```

Das Skript committet neue Dateien aus `data/lsn/` und `archiv/lsn/` auf den Zweig
`lsn-abzug-YYYY-MM-DD`, öffnet einen PR auf der Forge, merged ihn direkt und
spiegelt `main` auf GitHub. Danach einmal `scripts/db-release.sh`: baut die SQLite
und stellt sie als Download (Release) auf die Forge. Der laufende Abruf muss dafür nicht angehalten
werden.

Den Tagesabschluss kann ein geplanter Agent übernehmen, oder ein launchd-Job,
wenn ein dauerhaftes Token hinterlegt ist. Ohne Token bleibt es beim Agenten.

## Wenn alles abgezogen ist

1. Letzten Tagesabschluss ausführen.
2. `pnpm seed && pnpm abgleichen && pnpm bericht && pnpm validieren && scripts/db-release.sh` und das Ergebnis
   wie unter „Mach ein Update“ (AGENTS.md) als PR committen und mergen.
3. Im Projekt melden: Anzahl Tabellen, Dateien, Größe von `archiv/lsn/`, Fehler.
