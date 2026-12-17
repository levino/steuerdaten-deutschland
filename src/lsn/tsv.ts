/**
 * Ablage der LSN-Tabellen als Text in Git. Reine Funktionen.
 *
 *   data/lsn/katalog.tsv              code, titel
 *   data/lsn/<CODE>/<ZEIT>.tsv        eine Zeile je Region: region, name, s0, s1, … (Rohtext wie veröffentlicht)
 *   data/lsn/<CODE>/meta.json         je Stichtag: Quelle (URL, Abrufzeit, SHA-256, Archivpfad), Kopfzeilen, Fußnoten
 *
 * Was die Spalten s0, s1, … bedeuten, steht in meta.json unter `spalten` (Name, Einheit).
 * `pnpm db` baut daraus eine SQLite (Tabelle lsn_werte im Langformat).
 */
import type { Ergebnistabelle, Spalte, Tabelle } from "./parse.ts";

const zelle = (s: string): string => s.replace(/[\t\r\n]+/g, " ").trim();

const tsv = (kopf: readonly string[], zeilen: readonly (readonly string[])[]): string =>
  [kopf, ...zeilen].map((z) => z.map(zelle).join("\t")).join("\n") + "\n";

const lies = (text: string): { kopf: string[]; zeilen: string[][] } => {
  const [kopf = [], ...zeilen] = text.replace(/\r/g, "").split("\n").filter((z) => z !== "").map((z) => z.split("\t"));
  return { kopf, zeilen };
};

export const katalogTsv = (tabellen: readonly Tabelle[]): string =>
  tsv(["code", "titel"], [...tabellen].sort((a, b) => a.code.localeCompare(b.code)).map((t) => [t.code, t.titel]));

export const katalogAusTsv = (text: string): Tabelle[] => lies(text).zeilen.map(([code = "", titel = ""]) => ({ code, titel }));

export const ergebnisTsv = (e: Ergebnistabelle): string => {
  const breite = Math.max(0, ...e.zeilen.map((z) => z.werte.length));
  const kopf = ["region", "name", ...Array.from({ length: breite }, (_, i) => `s${i}`)];
  const sortiert = [...e.zeilen].sort((a, b) => a.region.trim().localeCompare(b.region.trim()));
  return tsv(kopf, sortiert.map((z) => [z.region, z.name, ...z.werte]));
};

export interface LsnZeile {
  readonly region: string;
  readonly name: string;
  readonly werte: readonly string[];
}

export const zeilenAusTsv = (text: string): LsnZeile[] =>
  lies(text).zeilen.map(([region = "", name = "", ...werte]) => ({ region, name, werte }));

export interface Abrufmeta {
  readonly abgerufen: string;
  readonly url: string;
  readonly sha256: string;
  readonly archivpfad: string;
  readonly excel: string | null;
  readonly ebene: number;
  readonly tabellentitel: readonly string[];
  readonly kopf: readonly (readonly string[])[];
  /** Bedeutung der Spalten s0, s1, … (aus dem Tabellenkopf) */
  readonly spalten?: readonly Spalte[];
  readonly fussnoten: readonly string[];
  readonly auswahl: unknown;
}

export interface Tabellenmeta {
  readonly tabelle: string;
  readonly titel: string;
  readonly abrufe: Readonly<Record<string, Abrufmeta>>;
}

/** meta.json um einen Stichtag ergänzen; Schlüssel sortiert, damit Diffs ruhig bleiben. */
export const metaMit = (alt: Tabellenmeta | null, t: Tabelle, zeit: string, a: Abrufmeta): Tabellenmeta => {
  const abrufe = { ...(alt?.abrufe ?? {}), [zeit]: a };
  return {
    tabelle: t.code,
    titel: t.titel,
    abrufe: Object.fromEntries(Object.keys(abrufe).sort().map((k) => [k, abrufe[k]!])),
  };
};
