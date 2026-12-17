/**
 * Baut aus den JSON-Dateien eine lokale SQLite-Datenbank für Abfragen
 * (.cache/steuerdaten.sqlite, nicht im Repo). Die JSON-Dateien bleiben maßgeblich.
 */
import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gemeindeDatei } from "../lib/schema.ts";
import { GSB, WURZEL, leseJson } from "./pfade.ts";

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
db.close();
console.log(`${ziel}: ${n} Belege. Beispiel: sqlite3 ${ziel} "select * from belege where jahr = 2026 limit 5"`);
