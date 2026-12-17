import { parse } from "csv-parse/sync";
import type { Ags, Gemeinde } from "./typen.ts";

/**
 * Ausgangsdatensatz: Hebesätze Grundsteuer B 2023 bis 2026 in Niedersachsen
 * (Datawrapper-Tabelle, Stand der Veröffentlichung). Diese Werte sind
 * Erwartungen, keine Belege: Die Pipeline sucht für jeden Wert das amtliche
 * Dokument der Gemeinde.
 */
export const AUSGANGS_URL = "https://datawrapper.dwcdn.net/a6kZl/1/dataset.csv";

export type Erwartungsart = "festgesetzt" | "aufkommensneutral";

export interface Erwartung {
  readonly ags: Ags;
  readonly jahr: number;
  readonly wert: number;
  readonly art: Erwartungsart;
  /** Zeile im CSV (1 = Kopfzeile), damit die Herkunft nachvollziehbar ist. */
  readonly zeile: number;
}

/** "3254026" -> "03254026" */
export const normalisiereAgs = (gen: string): Ags => gen.trim().padStart(8, "0");

const zahl = (s: string | undefined): number | null => {
  const t = (s ?? "").trim().replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

/** Spalten des CSV in der Reihenfolge: 2023, 2024 alt, 2024 nachrichtl., 2025 neutral, 2025 festgesetzt, 2026 */
const SPALTEN: ReadonlyArray<{ index: number; jahr: number; art: Erwartungsart }> = [
  { index: 3, jahr: 2023, art: "festgesetzt" },
  { index: 4, jahr: 2024, art: "festgesetzt" },
  { index: 6, jahr: 2025, art: "aufkommensneutral" },
  { index: 7, jahr: 2025, art: "festgesetzt" },
  { index: 8, jahr: 2026, art: "festgesetzt" },
];

export interface Ausgangsdaten {
  readonly gemeinden: readonly Gemeinde[];
  readonly erwartungen: readonly Erwartung[];
}

export const leseAusgangsdaten = (csv: string): Ausgangsdaten => {
  const zeilen: string[][] = parse(csv, { relax_column_count: true });
  const daten = zeilen.slice(1).map((z, i) => ({ z, zeile: i + 2 }));
  const gemeinden = daten.map(({ z }) => ({
    ags: normalisiereAgs(z[0] ?? ""),
    name: (z[1] ?? "").trim(),
    landkreis: (z[2] ?? "").trim(),
  }));
  const erwartungen = daten.flatMap(({ z, zeile }) =>
    SPALTEN.flatMap(({ index, jahr, art }) => {
      const wert = zahl(z[index]);
      return wert === null ? [] : [{ ags: normalisiereAgs(z[0] ?? ""), jahr, wert, art, zeile }];
    }),
  );
  return { gemeinden, erwartungen };
};
