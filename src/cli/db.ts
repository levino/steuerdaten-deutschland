/**
 * Baut aus den Textdateien im Repo eine lokale SQLite-Datenbank für freie Abfragen
 * (.cache/steuerdaten.sqlite, nicht im Repo). Die Textdateien bleiben maßgeblich.
 *
 *   pnpm db            SQLite bauen
 *   pnpm db --dump     zusätzlich .cache/steuerdaten.sql (portables SQL, z. B. für Postgres: psql -f)
 *
 * Inhalt: Satzungsbelege (gemeinden, dokumente, belege, abgleich) und LSN-Online, normalisiert:
 *   lsn_regionen  (region, ags, name, typ, kreis)
 *   lsn_merkmale  (tabelle, spalte, schluessel, bezeichnung, einheit)
 *   lsn_werte     (tabelle, zeit, region, kategorie, spalte, wert = Rohtext, zahl)
 *   lsn_daten     Sicht: ags, name, typ, kreis, tabelle, merkmal, einheit, jahr, stichtag, zahl, zeichen
 * dazu lsn_katalog, lsn_abrufe (Quellen) und die Sicht lsn_hebesaetze.
 * GENESIS (Regionaldatenbank, Destatis): genesis_abrufe (Quellen) und genesis_werte
 *   (datenbank, tabelle, jahr, ags, kategorie, merkmal, bezeichnung, einheit, wert = Rohtext, zahl, q).
 */
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gemeindeDatei } from "../lib/schema.ts";
import { katalogAusTsv, zeilenAusTsv, type Tabellenmeta } from "../lsn/tsv.ts";
import { zahl } from "../lsn/parse.ts";
import { merkmaleAus, regionAus } from "../lsn/normalisieren.ts";
import { agsAusSchluessel, jahrAus, werteAusTsv } from "../genesis/ffcsv.ts";
import type { GenesisMeta } from "./genesis.ts";
import { DATEN, GSB, WURZEL, leseJson, schalter } from "./pfade.ts";

const ziel = join(WURZEL, ".cache", "steuerdaten.sqlite");
await mkdir(join(WURZEL, ".cache"), { recursive: true });
await rm(ziel, { force: true });
const db = new DatabaseSync(ziel);
db.exec(`
CREATE TABLE gemeinden (ags TEXT PRIMARY KEY, name TEXT, landkreis TEXT, lauf TEXT);
CREATE TABLE dokumente (sha256 TEXT PRIMARY KEY, url TEXT, abgerufen TEXT, bytes INTEGER, archivpfad TEXT, auszug_seiten TEXT);
CREATE TABLE belege (ags TEXT REFERENCES gemeinden, steuerart TEXT, jahr INTEGER, wert REAL, methode TEXT,
  dokument TEXT REFERENCES dokumente, seite INTEGER, zitat TEXT, jahresangabe TEXT, PRIMARY KEY (ags, steuerart, jahr));
CREATE TABLE abgleich (ags TEXT REFERENCES gemeinden, jahr INTEGER, status TEXT, erwartet REAL, gefunden REAL);
CREATE TABLE lsn_katalog (code TEXT PRIMARY KEY, titel TEXT);
CREATE TABLE lsn_abrufe (tabelle TEXT, zeit TEXT, abgerufen TEXT, url TEXT, sha256 TEXT, archivpfad TEXT, excel TEXT,
  ebene INTEGER, kopf TEXT, fussnoten TEXT, PRIMARY KEY (tabelle, zeit));
CREATE TABLE lsn_regionen (region TEXT PRIMARY KEY, ags TEXT, name TEXT, typ TEXT, kreis TEXT);
CREATE TABLE lsn_merkmale (tabelle TEXT, spalte INTEGER, schluessel TEXT, bezeichnung TEXT, einheit TEXT,
  PRIMARY KEY (tabelle, spalte), UNIQUE (tabelle, schluessel));
CREATE TABLE lsn_werte (tabelle TEXT, zeit TEXT, region TEXT, kategorie TEXT NOT NULL DEFAULT '', spalte INTEGER, wert TEXT, zahl REAL,
  PRIMARY KEY (tabelle, zeit, region, kategorie, spalte));
CREATE INDEX lsn_werte_merkmal ON lsn_werte (tabelle, spalte, zeit);
CREATE INDEX lsn_werte_region ON lsn_werte (region);
CREATE VIEW lsn_daten AS
  SELECT r.ags, r.name, r.typ, r.kreis, w.tabelle, NULLIF(w.kategorie, '') AS kategorie, m.schluessel AS merkmal, m.einheit,
    CAST(substr(w.zeit, 1, 4) AS INTEGER) AS jahr, w.zeit AS stichtag, w.zahl,
    CASE WHEN w.zahl IS NULL THEN w.wert END AS zeichen
  FROM lsn_werte w JOIN lsn_regionen r ON r.region = w.region
  LEFT JOIN lsn_merkmale m ON m.tabelle = w.tabelle AND m.spalte = w.spalte;
CREATE VIEW lsn_hebesaetze AS
  SELECT ags, name, typ, jahr,
    MAX(CASE WHEN merkmal = 'einwohner' THEN zahl END) AS einwohner,
    MAX(CASE WHEN merkmal = 'hebesatz_grundsteuer_a' THEN zahl END) AS grundsteuer_a,
    MAX(CASE WHEN merkmal = 'hebesatz_grundsteuer_b' THEN zahl END) AS grundsteuer_b,
    MAX(CASE WHEN merkmal = 'hebesatz_gewerbesteuer' THEN zahl END) AS gewerbesteuer
  FROM lsn_daten WHERE tabelle = 'K9200002' GROUP BY ags, name, typ, jahr;
CREATE TABLE genesis_abrufe (datenbank TEXT, tabelle TEXT, regionalkey TEXT, abgerufen TEXT, url TEXT, formular TEXT, sha256 TEXT, archivpfad TEXT);
CREATE TABLE genesis_werte (datenbank TEXT, tabelle TEXT, zeit TEXT, jahr INTEGER, ebene TEXT, region TEXT, ags TEXT, name TEXT,
  kategorie TEXT NOT NULL DEFAULT '', merkmal TEXT, bezeichnung TEXT, einheit TEXT, wert TEXT, zahl REAL, q TEXT,
  PRIMARY KEY (datenbank, tabelle, zeit, ebene, region, kategorie, merkmal));
CREATE INDEX genesis_werte_ags ON genesis_werte (ags, jahr);
`);
const insG = db.prepare("INSERT INTO gemeinden VALUES (?, ?, ?, ?)");
const insD = db.prepare("INSERT OR IGNORE INTO dokumente VALUES (?, ?, ?, ?, ?, ?)");
const insB = db.prepare("INSERT INTO belege VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
const insA = db.prepare("INSERT INTO abgleich VALUES (?, ?, ?, ?, ?)");

const verz = join(GSB, "gemeinden");
let n = 0;
db.exec("BEGIN");
for (const f of (await readdir(verz)).filter((x) => x.endsWith(".json"))) {
  const d = gemeindeDatei.parse(await leseJson(join(verz, f)));
  insG.run(d.gemeinde.ags, d.gemeinde.name, d.gemeinde.landkreis, d.lauf);
  for (const b of d.belege) {
    const k = b.fundstelle.dokument;
    insD.run(k.sha256, k.url, k.abgerufen, k.bytes, k.archivpfad, k.auszug ? JSON.stringify(k.auszug.seiten) : null);
    insB.run(b.ags, b.steuerart, b.jahr, b.wert, b.methode, k.sha256, b.fundstelle.seite, b.fundstelle.zitat, b.fundstelle.jahresangabe ?? null);
    n++;
  }
  for (const a of d.abgleich) insA.run(d.gemeinde.ags, a.jahr, a.status, a.erwartet ?? null, a.gefunden ?? null);
}
db.exec("COMMIT");

// LSN-Online
const lsn = join(DATEN, "lsn");
let zellen = 0;
if (existsSync(join(lsn, "katalog.tsv"))) {
  db.exec("BEGIN");
  const insK = db.prepare("INSERT INTO lsn_katalog VALUES (?, ?)");
  for (const t of katalogAusTsv(await readFile(join(lsn, "katalog.tsv"), "utf8"))) insK.run(t.code, t.titel);
  const insAb = db.prepare("INSERT INTO lsn_abrufe VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const insR = db.prepare("INSERT OR REPLACE INTO lsn_regionen VALUES (?, ?, ?, ?, ?)");
  const insM = db.prepare("INSERT INTO lsn_merkmale VALUES (?, ?, ?, ?, ?)");
  const gepflegt = existsSync(join(lsn, "merkmale.json"))
    ? (await leseJson<{ tabellen: Record<string, string[]> }>(join(lsn, "merkmale.json"))).tabellen
    : {};
  const insW = db.prepare("INSERT OR REPLACE INTO lsn_werte VALUES (?, ?, ?, ?, ?, ?, ?)");
  for (const code of (await readdir(lsn, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
    const meta = await leseJson<Tabellenmeta>(join(lsn, code, "meta.json"));
    // Merkmale aus dem jüngsten Stichtag mit Spaltennamen
    const juengster = Object.values(meta.abrufe).filter((a) => a.spalten?.length).at(-1);
    for (const mk of merkmaleAus(juengster?.spalten ?? [], gepflegt[code] ?? [])) insM.run(code, mk.spalte, mk.schluessel, mk.bezeichnung, mk.einheit);
    // Regionen: Zeilen in zeitlicher Reihenfolge, der jüngste Name gewinnt
    for (const [zeit, m] of Object.entries(meta.abrufe)) {
      const pfad = join(lsn, code, `${zeit}.tsv`);
      if (!existsSync(pfad)) continue;
      insAb.run(code, zeit, m.abgerufen, m.url, m.sha256, m.archivpfad, m.excel, m.ebene, JSON.stringify(m.kopf), JSON.stringify(m.fussnoten));
      for (const z of zeilenAusTsv(await readFile(pfad, "utf8"))) {
        const r = regionAus(z.region);
        insR.run(r.region, r.ags, z.name.trim(), r.typ, r.kreis);
        z.werte.forEach((w, i) => {
          insW.run(code, zeit, z.region, z.kategorie ?? "", i, w, zahl(w));
          zellen++;
        });
      }
    }
  }
  db.exec("COMMIT");
}

// GENESIS (Regionaldatenbank, Destatis), siehe src/cli/genesis.ts
const genesis = join(DATEN, "genesis");
let gWerte = 0;
if (existsSync(genesis)) {
  db.exec("BEGIN");
  const insGA = db.prepare("INSERT INTO genesis_abrufe VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
  const insGW = db.prepare("INSERT OR REPLACE INTO genesis_werte VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  for (const dbName of (await readdir(genesis, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
    for (const t of (await readdir(join(genesis, dbName), { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
      const m = await leseJson<GenesisMeta>(join(genesis, dbName, t, "meta.json"));
      for (const q of m.quellen) insGA.run(dbName, t, q.formular.regionalkey ?? null, q.abgerufen, q.url, JSON.stringify(q.formular), q.sha256, q.archivpfad);
      for (const w of werteAusTsv(await readFile(join(genesis, dbName, t, "werte.tsv"), "utf8"))) {
        insGW.run(dbName, t, w.zeit, jahrAus(w.zeit), w.ebene, w.region, agsAusSchluessel(w.ebene, w.region), w.name, w.kategorie,
          w.merkmal, w.bezeichnung, w.einheit, w.wert, zahl(w.wert), w.q);
        gWerte++;
      }
    }
  }
  db.exec("COMMIT");
}

if (schalter("dump")) {
  const sql = join(WURZEL, ".cache", "steuerdaten.sql");
  const lit = (v: unknown) => (v === null || v === undefined ? "NULL" : typeof v === "number" || typeof v === "bigint" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
  const teile: string[] = [];
  const objekte = db.prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type DESC").all() as { type: string; name: string; sql: string }[];
  for (const o of objekte.filter((x) => x.type === "table")) {
    teile.push(`${o.sql};`);
    const zeilen = db.prepare(`SELECT * FROM ${o.name}`).all() as Record<string, unknown>[];
    for (let i = 0; i < zeilen.length; i += 1000) {
      const block = zeilen.slice(i, i + 1000).map((z) => `(${Object.values(z).map(lit).join(", ")})`);
      teile.push(`INSERT INTO ${o.name} VALUES\n${block.join(",\n")};`);
    }
  }
  for (const o of objekte.filter((x) => x.type === "view")) teile.push(`${o.sql};`);
  await writeFile(sql, teile.join("\n") + "\n");
  console.log(`${sql} geschrieben (Postgres: createdb steuerdaten && psql steuerdaten -f ${sql})`);
}
db.close();
console.log(`${ziel}: ${n} Belege, ${zellen} LSN-Werte, ${gWerte} GENESIS-Werte. Beispiel: sqlite3 ${ziel} "select merkmal, jahr, zahl from lsn_daten where ags = '03254026' and jahr = 2025"`);
