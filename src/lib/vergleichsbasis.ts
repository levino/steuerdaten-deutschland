import type { Ags, Gemeinde } from "./typen.ts";

/**
 * Vergleichsbasis aus der amtlichen Statistik: LSN-Online, Tabelle K9200002
 * (Realsteuervergleich, Hebesätze je Gemeinde, Stand 30.06. des Jahres).
 *
 * Diese Werte sind Erwartungen, keine Belege. Die Pipeline sucht für jeden
 * Wert die Satzung der Gemeinde. Weicht die Satzung ab, gilt die Satzung und
 * die Abweichung steht in STAND.md (LSN schreibt z. B. für 2025 teils den
 * Hebesatz von 2024 fort).
 */
export const LSN_TABELLE = "K9200002";

/** Zeile einer LSN-Tabelle: [Regionalschlüssel, Name, Einwohner, Hebesatz A, Hebesatz B, Gewerbesteuer, …] */
export type LsnZeile = readonly string[];

export interface LsnTabelle {
  readonly tabelle: string;
  readonly zeit: string;
  readonly quelle: { readonly url: string; readonly sha256: string };
  readonly zeilen: readonly LsnZeile[];
}

export interface Erwartung {
  readonly ags: Ags;
  readonly jahr: number;
  readonly wert: number;
  readonly art: "festgesetzt";
  /** Herkunft, z. B. "LSN K9200002 202506" */
  readonly quelle: string;
}

export interface Vergleichsbasis {
  readonly gemeinden: readonly Gemeinde[];
  readonly erwartungen: readonly Erwartung[];
}

/** Kreisfreie Städte führt LSN dreistellig (Kreisebene). */
const KREISFREI = new Set(["101", "102", "103", "401", "402", "403", "404", "405"]);

/** LSN kürzt Namen auf 17 Zeichen; Kreisnamen, die darunter leiden. */
const KREISNAMEN: Readonly<Record<string, string>> = {
  "241": "Region Hannover",
  "456": "Grafschaft Bentheim",
};

const bereinigt = (name: string): string => name.replace(/\s+/g, " ").trim();

/** Regionalschlüssel der LSN in AGS; null für Ebenen, die keine Gemeinde sind. */
export const agsAusRegion = (code: string): Ags | null => {
  const c = code.trim();
  if (KREISFREI.has(c)) return `03${c}000`;
  // sechsstellig: 4. Stelle 0 = Gemeinde, 4 = Samtgemeinde, 5 = gemeindefreies Gebiet
  if (/^\d{6}$/.test(c) && c[3] === "0") return `03${c}`;
  return null;
};

const zahl = (s: string | undefined): number | null => {
  const t = (s ?? "").trim();
  return /^\d+$/.test(t) ? Number(t) : null;
};

/** Gemeinden (mit Landkreis) aus einer LSN-Tabelle; Namen bevorzugt aus `namen` (Wikidata). */
export const gemeindenAus = (t: LsnTabelle, namen: ReadonlyMap<Ags, string>): Gemeinde[] => {
  const kreise = new Map(
    t.zeilen
      .filter((z) => /^\d{3}$/.test((z[0] ?? "").trim()))
      .map((z) => {
        const c = z[0]!.trim();
        return [c, KREISNAMEN[c] ?? bereinigt(z[1] ?? "")] as const;
      }),
  );
  return t.zeilen.flatMap((z) => {
    const ags = agsAusRegion(z[0] ?? "");
    if (!ags) return [];
    const kreis = ags.slice(2, 5);
    return [{ ags, name: namen.get(ags) ?? bereinigt(z[1] ?? ""), landkreis: KREISFREI.has(kreis) ? "kreisfrei" : (kreise.get(kreis) ?? kreis) }];
  });
};

/** Hebesätze Grundsteuer B aus einer Jahrestabelle (Stichtag YYYY06). */
export const erwartungenAus = (t: LsnTabelle): Erwartung[] => {
  const jahr = Number(t.zeit.slice(0, 4));
  return t.zeilen.flatMap((z) => {
    const ags = agsAusRegion(z[0] ?? "");
    const wert = zahl(z[4]);
    return ags && wert !== null ? [{ ags, jahr, wert, art: "festgesetzt" as const, quelle: `LSN ${t.tabelle} ${t.zeit}` }] : [];
  });
};

/** Baut die Vergleichsbasis; die Gemeindeliste kommt aus der jüngsten Tabelle. */
export const baueVergleichsbasis = (tabellen: readonly LsnTabelle[], namen: ReadonlyMap<Ags, string>): Vergleichsbasis => {
  const sortiert = [...tabellen].sort((a, b) => a.zeit.localeCompare(b.zeit));
  const juengste = sortiert.at(-1);
  if (!juengste) return { gemeinden: [], erwartungen: [] };
  const gemeinden = gemeindenAus(juengste, namen);
  const bekannt = new Set(gemeinden.map((g) => g.ags));
  const erwartungen = sortiert.flatMap(erwartungenAus).filter((e) => bekannt.has(e.ags));
  return { gemeinden, erwartungen };
};
