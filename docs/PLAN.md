# Plan: Kommunale Steuerdaten automatisch sammeln und belegen

Stand: 17.12.2026

## Ziel

Für jede Gemeinde in Niedersachsen, später bundesweit, die kommunalen Steuersätze
automatisch finden, auslesen und **jede Zahl mit ihrer amtlichen Quelle belegen**:
URL, Abrufzeitpunkt, SHA-256 des abgerufenen Dokuments, Seite und wörtliches Zitat.
Eine Zahl ohne Fundstelle wird nicht veröffentlicht.

Reihenfolge der Steuerarten:

1. Grundsteuer B (Niedersachsen, 2023 bis 2026), dabei Grundsteuer A und Gewerbesteuer
   gleich mit, weil sie im selben Paragrafen der Haushaltssatzung stehen
2. Hundesteuer (eigene Satzung, gestaffelte Sätze je Hund)
3. Gewerbesteuer vollständig
4. Haushaltskennzahlen (Ergebnishaushalt, Schulden, Liquiditätskredite)

## Ausgangsdaten

- Gemeindeliste und Hebesätze (A, B, Gewerbesteuer) je Gemeinde aus der amtlichen
  Statistik: LSN-Online, Tabelle K9200002 (Realsteuervergleich, Stand 30.06.).
  Die LSN-Tabellen liegen als TSV unter `data/lsn/`; `pnpm seed` baut daraus
  `.cache/vergleichsbasis.json`. Die Werte gelten
  als **Erwartung**, nicht als Beleg. Für das laufende Jahr gibt es noch keine
  LSN-Werte, dort zählen nur Satzungen. LSN schreibt teils Vorjahreswerte fort;
  weicht die Satzung ab, gilt die Satzung und der Fall steht in `STAND.md`.
- Offizielle Websites aus Wikidata (Gemeindeschlüssel P439, Website P856,
  Samtgemeinde über P131).

## Ablauf je Gemeinde

1. **Website** aus Wikidata, bei Mitgliedsgemeinden zusätzlich die Samtgemeinde.
2. **Suche:** Bestensuche über die Website. Links werden nach Stichworten bewertet
   (Hebesatz, Haushaltssatzung, Grundsteuer, Ortsrecht …), PDFs gesammelt.
   Optional Headless Chrome (`--browser`) für Seiten, die Links per JavaScript bauen.
3. **Abruf:** PDF laden, Textebene mit `pdftotext -layout` seitenweise lesen.
4. **Regeln:** Hebesätze nach den Bezeichnern (Grundsteuer A/B, Gewerbesteuer) suchen,
   Haushaltsjahr aus der Stelle direkt davor, dem Inkrafttreten oder dem Kopf ableiten.
   Seiten mit dem Satzungstext („Die Steuersätze (Hebesätze) … werden … festgesetzt“)
   haben Vorrang vor Erläuterungen. Der aufkommensneutrale Hebesatz und Vergleichswerte
   werden ausgeschlossen.
5. **Sprachmodell** (nur wenn die Regeln nichts finden und `ANTHROPIC_API_KEY` gesetzt ist):
   Das Modell liest das PDF und muss je Wert ein wörtliches Zitat und die Seite nennen.
   Steht das Zitat nicht im Seitentext, wird der Wert verworfen.
6. **Archiv:** Belegende Dokumente landen inhaltsadressiert in `archiv/` (Git LFS auf R2).
   Große Haushaltspläne werden nur als Auszug der belegenden Seiten gespeichert; der
   SHA-256 des Originals bleibt im Beleg, damit jeder den Abruf nachprüfen kann.
7. **Abgleich** mit der amtlichen Statistik (LSN): bestätigt, abweichend, neu, unbelegt.
   Widersprechen sich zwei Dokumente für dasselbe Jahr, wird kein Wert übernommen
   und der Fall in `STAND.md` zur Prüfung ausgewiesen.

## Amtliche Statistik (LSN-Online)

Das Landesamt für Statistik Niedersachsen veröffentlicht in LSN-Online u. a. den
Realsteuervergleich (Statistik 920): Hebesätze Grundsteuer A/B und Gewerbesteuer je
Gemeinde, jährlich zum 30.06., derzeit bis 2025. Eine API gibt es nicht; `pnpm lsn`
bedient die Formulare und legt jede Rohantwort mit Hash ab. Der Komplettabzug aller
1.301 Tabellen läuft fortsetzbar und langsam auf einem Dauerrechner.

Damit gibt es zwei unabhängige Quellen: die Satzung (aktuell, auch 2026) und die
amtliche Statistik (Historie, Gegenprobe). Abweichungen werden ausgewiesen.

## Nächste Schritte

- **Amtsblätter der Landkreise** als zweite Quelle: Viele Landkreise veröffentlichen
  alle Haushaltssatzungen ihrer Gemeinden im Amtsblatt (z. B. Landkreis Hildesheim).
  Ein Amtsblatt-Index je Kreis schließt die Lücken der Gemeindewebsites.
- **Ratsinformationssysteme** (SessionNet, ALLRIS) gezielt durchsuchen.
- **OCR** für gescannte Satzungen (derzeit als „Scan ohne Textebene“ protokolliert).
- **Hundesteuer:** eigenes Extraktionsmodul (erster Hund, zweiter Hund, gefährliche Hunde).
- Ganz Niedersachsen laufen lassen (`pnpm sammeln --limit 1000 --offen`), danach
  regelmäßig (z. B. monatlich) neu abrufen und Änderungen als Diff sichtbar machen.
- Auswertung: Erhöhungen 2025 gegenüber aufkommensneutralem Satz, Trend 2023/2024
  gegen Reformeffekt trennen, jede Aussage mit Belegtabelle.

## Offen: Gebietsreformen

LSN liefert jede Tabelle im aktuellen Gebietsstand (z. B. Langelsheim seit 2021 mit Lutter, Hahausen,
Wallmoden). Für Zeitreihen über Fusionen hinweg fehlt noch eine Tabelle der Gebietsänderungen
(Quelle: Destatis-Gemeindeverzeichnis, Änderungslisten).

## Stand LSN-Abzug (18.12.2026, pausiert)

- Lauf `pnpm lsn abruf --alle --parallel 6` aus einer Cloud-Sitzung, nach ca. 20 Minuten pausiert:
  51 Tabellen angefangen (Katalog alphabetisch, bis etwa Position 50 von 962), 1.019 Stichtage, 0 HTTP-Fehler,
  etwa 65 Stichtage pro Minute. Hochgerechnet rund 6 Stunden für alles.
- Fortsetzen von einem anderen Rechner: derselbe Befehl, vorhandene Dateien werden übersprungen
  (eine angefangene Tabelle wird nur um die fehlenden Stichtage ergänzt).
- Lasttest: bis 8 parallele Sitzungen unauffällig, ab 16 deutlich langsamer (Durchsatz sinkt). Kein Rate-Limit gesehen.
- **Erledigt (18.12.2026), Parser für Kategorien:** Tabellen mit einer Kopfzeile je Region
  (`<TD COLSPAN=…>0 Niedersachsen</TD>`) und darunter Zeilen je Kategorie (Staatsangehörigkeit, Altersgruppe …)
  werden jetzt gelesen. Die TSV bekommt dann eine Spalte `kategorie` (Zeilenbeschriftung wie veröffentlicht,
  bei Doppelungen mit übergeordneter Zeile, z. B. „Asien – Sonstige“); in der SQLite `lsn_werte.kategorie` und
  `lsn_daten.kategorie`. Dabei behoben: Altersgruppen wie „20 - 25“ wurden vorher als Region „20“ gelesen
  (z. B. K1101031, K1101041). Neu eingelesen mit `pnpm lsn neu-einlesen` aus dem Archiv, ohne Netz.
  Weiterhin leer: 13 Stichtage (K1062011 und K1062041 für 1994–1999, K1010013), dort liefert LSN-Online
  selbst nur eine Fehlermeldung („Datei … nicht gefunden“, „Anweisung ungültig“).
- In solchen Tabellen stehen Tausender mit Leerzeichen („8 785“); `zahl()` entfernt Leerzeichen bereits.
