/**
 * SQL für die LSN-Datenbank (Dolt, MySQL-Dialekt). Reine Funktionen, keine Effekte.
 *
 * Langformat: Jede veröffentlichte Zelle ist eine Zeile in `werte`
 * (Tabelle, Stichtag, Region, Spalte), Werte als Rohtext wie veröffentlicht
 * ("1048,12", "-", "."). So passt jede der 1.301 Tabellen in dasselbe Schema,
 * und `dolt diff` zeigt jede Änderung des Landesamts einzeln.
 */
import type { Ergebnistabelle, Tabelle } from "./parse.ts";

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS katalog (
  code VARCHAR(16) PRIMARY KEY,
  titel TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS abrufe (
  tabelle VARCHAR(16) NOT NULL,
  zeit VARCHAR(8) NOT NULL COMMENT 'Stichtag YYYYMM oder "ohne"',
  ebene SMALLINT NOT NULL COMMENT 'tiefste Regionalebene: 1 Land … 5 Mitgliedsgemeinde',
  tabellentitel TEXT,
  kopf JSON,
  fussnoten JSON,
  auswahl JSON,
  url TEXT NOT NULL,
  excel TEXT,
  abgerufen VARCHAR(32) NOT NULL,
  sha256 CHAR(64) NOT NULL COMMENT 'Rohantwort, gzip im Git-Repo unter archivpfad',
  archivpfad TEXT NOT NULL,
  PRIMARY KEY (tabelle, zeit)
);
CREATE TABLE IF NOT EXISTS regionen (
  region VARCHAR(12) PRIMARY KEY COMMENT 'Regionalschlüssel der LSN; AGS = 03 + region',
  name VARCHAR(255) NOT NULL COMMENT 'wie von der LSN veröffentlicht (oft auf 17 Zeichen gekürzt)'
);
CREATE TABLE IF NOT EXISTS werte (
  tabelle VARCHAR(16) NOT NULL,
  zeit VARCHAR(8) NOT NULL,
  region VARCHAR(12) NOT NULL,
  spalte SMALLINT NOT NULL COMMENT '0 = erste Wertspalte nach Region und Name',
  wert VARCHAR(64) NOT NULL,
  PRIMARY KEY (tabelle, zeit, region, spalte)
);
CREATE OR REPLACE VIEW hebesaetze AS
  SELECT CAST(LEFT(zeit, 4) AS UNSIGNED) AS jahr, region,
    MAX(CASE WHEN spalte = 0 THEN wert END) AS einwohner,
    MAX(CASE WHEN spalte = 1 THEN wert END) AS grundsteuer_a,
    MAX(CASE WHEN spalte = 2 THEN wert END) AS grundsteuer_b,
    MAX(CASE WHEN spalte = 3 THEN wert END) AS gewerbesteuer
  FROM werte WHERE tabelle = 'K9200002' GROUP BY zeit, region;
`;

/** MySQL-String-Literal. */
export const lit = (s: string | null | undefined): string =>
  s === null || s === undefined ? "NULL" : `'${s.replace(/\\/g, "\\\\").replace(/'/g, "''")}'`;

const json = (x: unknown): string => lit(JSON.stringify(x));

const inBloecken = <T>(xs: readonly T[], n: number): T[][] =>
  Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

const replace = (tabelle: string, spalten: string, zeilen: readonly string[]): string[] =>
  inBloecken(zeilen, 1000).map((b) => `REPLACE INTO ${tabelle} (${spalten}) VALUES\n${b.join(",\n")};`);

export const katalogSql = (tabellen: readonly Tabelle[]): string =>
  replace("katalog", "code, titel", tabellen.map((t) => `(${lit(t.code)}, ${lit(t.titel)})`)).join("\n");

export interface Abruf {
  readonly tabelle: string;
  readonly zeit: string;
  readonly ebene: number;
  readonly auswahl: unknown;
  readonly excel: string | null;
  readonly quelle: { readonly url: string; readonly abgerufen: string; readonly sha256: string; readonly archivpfad: string };
  readonly ergebnis: Ergebnistabelle;
}

/** Ein Abruf als SQL. Zuerst die alten Werte dieses Stichtags löschen, damit weggefallene Zellen nicht stehen bleiben. */
export const abrufSql = (a: Abruf): string => {
  const { tabelle, zeit, ergebnis: e } = a;
  const regionen = [...new Map(e.zeilen.map((z) => [z.region.trim(), z.name.trim()])).entries()];
  const werte = e.zeilen.flatMap((z) =>
    z.werte.map((w, i) => `(${lit(tabelle)}, ${lit(zeit)}, ${lit(z.region.trim())}, ${i}, ${lit(w.trim())})`),
  );
  return [
    `DELETE FROM werte WHERE tabelle = ${lit(tabelle)} AND zeit = ${lit(zeit)};`,
    ...replace("regionen", "region, name", regionen.map(([r, n]) => `(${lit(r)}, ${lit(n)})`)),
    ...replace("werte", "tabelle, zeit, region, spalte, wert", werte),
    `REPLACE INTO abrufe (tabelle, zeit, ebene, tabellentitel, kopf, fussnoten, auswahl, url, excel, abgerufen, sha256, archivpfad) VALUES (${[
      lit(tabelle), lit(zeit), String(a.ebene), lit(e.titel.join(" ")), json(e.kopf), json(e.fussnoten), json(a.auswahl),
      lit(a.quelle.url), lit(a.excel), lit(a.quelle.abgerufen), lit(a.quelle.sha256), lit(a.quelle.archivpfad),
    ].join(", ")});`,
  ].join("\n");
};
