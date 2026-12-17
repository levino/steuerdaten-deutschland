/**
 * Baut die Vergleichsbasis (Gemeindeliste und erwartete Hebesätze) aus der
 * LSN-Datenbank (Tabelle K9200002) und den Gemeindenamen aus Wikidata.
 * Vorher: pnpm lsn abruf --tabelle K9200002 und pnpm websites.
 */
import { join } from "node:path";
import { oeffneDolt } from "../lsn/dolt.ts";
import { lit } from "../lsn/sql.ts";
import { LSN_TABELLE, baueVergleichsbasis, type LsnTabelle } from "../lib/vergleichsbasis.ts";
import type { Website } from "../lib/websites.ts";
import { DATEN, GSB, WURZEL, leseJson, schreibeJson , VERGLEICHSBASIS } from "./pfade.ts";

const db = await oeffneDolt(WURZEL);
const abrufe = await db.abfrage<{ zeit: string; url: string; sha256: string }>(
  `SELECT zeit, url, sha256 FROM abrufe WHERE tabelle = ${lit(LSN_TABELLE)} ORDER BY zeit`,
);
const zellen = await db.abfrage<{ zeit: string; region: string; name: string; spalte: number; wert: string }>(
  `SELECT w.zeit, w.region, r.name, w.spalte, w.wert FROM werte w JOIN regionen r ON r.region = w.region
   WHERE w.tabelle = ${lit(LSN_TABELLE)} ORDER BY w.zeit, w.region, w.spalte`,
);

/** Zellen zurück in Zeilen [region, name, wert0, wert1, …] je Stichtag. */
const tabellen: LsnTabelle[] = abrufe.map((a) => {
  const zeilen = new Map<string, string[]>();
  for (const z of zellen.filter((x) => x.zeit === a.zeit)) {
    const zeile = zeilen.get(z.region) ?? [z.region, z.name];
    zeile[2 + Number(z.spalte)] = z.wert;
    zeilen.set(z.region, zeile);
  }
  return { tabelle: LSN_TABELLE, zeit: a.zeit, quelle: { url: a.url, sha256: a.sha256 }, zeilen: [...zeilen.values()] };
});

const { websites } = await leseJson<{ websites: Website[] }>(join(DATEN, "websites.json"));
const namen = new Map(websites.flatMap((w) => (w.name ? [[w.ags, w.name] as const] : [])));

const { gemeinden, erwartungen } = baueVergleichsbasis(tabellen, namen);
await schreibeJson(VERGLEICHSBASIS, {
  beschreibung: "Hebesätze Grundsteuer B laut LSN-Online (Stand 30.06. des Jahres). Erwartungen, keine Belege.",
  quellen: tabellen.map((t) => ({ tabelle: t.tabelle, zeit: t.zeit, url: t.quelle.url, sha256: t.quelle.sha256 })),
  gemeinden,
  erwartungen,
});
console.log(`${gemeinden.length} Gemeinden, ${erwartungen.length} Erwartungswerte aus ${tabellen.length} Jahrgängen`);
