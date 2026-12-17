/**
 * Baut die Vergleichsbasis (Gemeindeliste und erwartete Hebesätze) aus den
 * abgezogenen LSN-Tabellen K9200002 und den Gemeindenamen aus Wikidata.
 * Vorher: pnpm lsn abruf --tabelle K9200002 und pnpm websites.
 */
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { LSN_TABELLE, baueVergleichsbasis, type LsnTabelle } from "../lib/vergleichsbasis.ts";
import type { Website } from "../lib/websites.ts";
import { DATEN, GSB, leseJson, schreibeJson } from "./pfade.ts";

const ordner = join(DATEN, "lsn", "tabellen", LSN_TABELLE);
const dateien = (await readdir(ordner)).filter((f) => f.endsWith(".json")).sort();
const tabellen = await Promise.all(dateien.map((f) => leseJson<LsnTabelle>(join(ordner, f))));
const { websites } = await leseJson<{ websites: Website[] }>(join(DATEN, "websites.json"));
const namen = new Map(websites.flatMap((w) => (w.name ? [[w.ags, w.name] as const] : [])));

const { gemeinden, erwartungen } = baueVergleichsbasis(tabellen, namen);
await schreibeJson(join(GSB, "vergleichsbasis.json"), {
  beschreibung: "Hebesätze Grundsteuer B laut LSN-Online (Stand 30.06. des Jahres). Erwartungen, keine Belege.",
  quellen: tabellen.map((t) => ({ tabelle: t.tabelle, zeit: t.zeit, url: t.quelle.url, sha256: t.quelle.sha256 })),
  gemeinden,
  erwartungen,
});
console.log(`${gemeinden.length} Gemeinden, ${erwartungen.length} Erwartungswerte aus ${tabellen.length} Jahrgängen`);
