/**
 * Normalisierung der LSN-Rohdaten für die Datenbank. Reine Funktionen.
 * Die Rohdateien unter data/lsn/ bleiben unverändert; das hier läuft bei `pnpm db`.
 */
import type { Spalte } from "./parse.ts";

/** Kleinbuchstaben, Ziffern, Unterstrich; Umlaute als ae/oe/ue, ß als ss. */
export const schluesselAus = (s: string): string =>
  s
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^(\d)/, "m_$1") || "wert";

export interface Merkmal {
  readonly spalte: number;
  readonly schluessel: string;
  readonly bezeichnung: string;
  readonly einheit: string | null;
}

/** Merkmale einer Tabelle: gepflegte Schlüssel (data/lsn/merkmale.json) gehen vor, sonst aus dem Spaltennamen; eindeutig je Tabelle. */
export const merkmaleAus = (spalten: readonly Spalte[], gepflegt: readonly string[] = []): Merkmal[] => {
  const vergeben = new Map<string, number>();
  return spalten.map((s, i) => {
    const basis = gepflegt[i] ?? schluesselAus(s.name);
    const n = (vergeben.get(basis) ?? 0) + 1;
    vergeben.set(basis, n);
    return { spalte: i, schluessel: n === 1 ? basis : `${basis}_${n}`, bezeichnung: s.name, einheit: s.einheit };
  });
};

export type Regionstyp = "land" | "statistische_region" | "kreis" | "kreisfreie_stadt" | "gemeinde" | "samtgemeinde" | "gemeindefrei" | "sonstige";

export interface Region {
  readonly region: string;
  /** Amtlicher Gemeindeschlüssel (8 Stellen) bzw. Kreisschlüssel (5 Stellen), Land "03" */
  readonly ags: string;
  readonly typ: Regionstyp;
  /** Kreisschlüssel (5 Stellen), bei Land und statistischer Region null */
  readonly kreis: string | null;
}

const KREISFREI = new Set(["101", "102", "103", "401", "402", "403", "404", "405"]);

export const regionAus = (code: string): Region => {
  const r = code.trim();
  if (r === "0") return { region: r, ags: "03", typ: "land", kreis: null };
  if (/^\d$/.test(r)) return { region: r, ags: `03${r}`, typ: "statistische_region", kreis: null };
  if (/^\d{3}$/.test(r))
    return KREISFREI.has(r)
      ? { region: r, ags: `03${r}000`, typ: "kreisfreie_stadt", kreis: `03${r}` }
      : { region: r, ags: `03${r}`, typ: "kreis", kreis: `03${r}` };
  if (/^\d{6}$/.test(r)) {
    const typ: Regionstyp = r[3] === "4" ? "samtgemeinde" : r[3] === "5" ? "gemeindefrei" : "gemeinde";
    return { region: r, ags: `03${r}`, typ, kreis: `03${r.slice(0, 3)}` };
  }
  return { region: r, ags: `03${r}`, typ: "sonstige", kreis: null };
};
