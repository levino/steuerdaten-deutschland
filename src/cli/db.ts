/**
 * Baut aus den Textdateien im Repo eine lokale SQLite-Datenbank für freie Abfragen
 * (.cache/steuerdaten.sqlite, nicht im Repo). Die Textdateien bleiben maßgeblich.
 *
 *   pnpm db            SQLite bauen
 *   pnpm db --dump     zusätzlich .cache/steuerdaten.sql (portables SQL, z. B. für Postgres: psql -f)
 *
 * Inhalt: Satzungsbelege (gemeinden, dokumente, belege, abgleich) und LSN-Online
 * (lsn_katalog, lsn_abrufe, lsn_zeilen, lsn_werte im Langformat, Sicht lsn_hebesaetze).
 */
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gemeindeDatei } from "../lib/schema.ts";
import { katalogAusTsv, zeilenAusTsv, type Tabellenmeta } from "../lsn/tsv.ts";
import { zahl } from "../lsn/parse.ts";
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
CREATE TABLE lsn_zeilen (tabelle TEXT, zeit TEXT, region TEXT, name TEXT, PRIMARY KEY (tabelle, zeit, region));
CREATE TABLE lsn_werte (tabelle TEXT, zeit TEXT, region TEXT, spalte INTEGER, wert TEXT, zahl REAL,
  PRIMARY KEY (tabelle, zeit, region, spalte));
CREATE VIEW lsn_hebesaetze AS
  SELECT CAST(substr(zeit, 1, 4) AS INTEGER) AS jahr, region,
    MAX(CASE WHEN spalte = 0 THEN zahl END) AS einwohner,
    MAX(CASE WHEN spalte = 1 THEN zahl END) AS grundsteuer_a,
    MAX(CASE WHEN spalte = 2 THEN zahl END) AS grundsteuer_b,
    MAX(CASE WHEN spalte = 3 THEN zahl END) AS gewerbesteuer
  FROM lsn_werte WHERE tabelle = 'K9200002' GROUP BY zeit, region;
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
  const insZ = db.prepare("INSERT INTO lsn_zeilen VALUES (?, ?, ?, ?)");
  const insW = db.prepare("INSERT INTO lsn_werte VALUES (?, ?, ?, ?, ?, ?)");
  for (const code of (await readdir(lsn, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
    const meta = await leseJson<Tabellenmeta>(join(lsn, code, "meta.json"));
    for (const [zeit, m] of Object.entries(meta.abrufe)) {
      const pfad = join(lsn, code, `${zeit}.tsv`);
      if (!existsSync(pfad)) continue;
      insAb.run(code, zeit, m.abgerufen, m.url, m.sha256, m.archivpfad, m.excel, m.ebene, JSON.stringify(m.kopf), JSON.stringify(m.fussnoten));
      for (const z of zeilenAusTsv(await readFile(pfad, "utf8"))) {
        insZ.run(code, zeit, z.region, z.name);
        z.werte.forEach((w, i) => {
          insW.run(code, zeit, z.region, i, w, zahl(w));
          zellen++;
        });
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
console.log(`${ziel}: ${n} Belege, ${zellen} LSN-Werte. Beispiel: sqlite3 ${ziel} "select * from lsn_hebesaetze where region = '254026' order by jahr desc"`);
