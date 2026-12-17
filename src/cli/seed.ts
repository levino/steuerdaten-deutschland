/**
 * Baut die Vergleichsbasis (Gemeindeliste und erwartete Hebesätze) aus den
 * LSN-Tabellen K9200002 (data/lsn/K9200002/*.tsv) und den Gemeindenamen aus Wikidata.
 * Ergebnis in .cache/ (nicht committet). Vorher ggf.: pnpm lsn abruf --tabelle K9200002.
 */
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { zeilenAusTsv, type Tabellenmeta } from "../lsn/tsv.ts";
import { LSN_TABELLE, baueVergleichsbasis, type LsnTabelle } from "../lib/vergleichsbasis.ts";
import type { Website } from "../lib/websites.ts";
import { DATEN, VERGLEICHSBASIS, leseJson, schreibeJson } from "./pfade.ts";

const ordner = join(DATEN, "lsn", LSN_TABELLE);
const meta = await leseJson<Tabellenmeta>(join(ordner, "meta.json"));
const dateien = (await readdir(ordner)).filter((f) => f.endsWith(".tsv")).sort();
const tabellen: LsnTabelle[] = await Promise.all(
  dateien.map(async (f) => {
    const zeit = f.replace(/\.tsv$/, "");
    const m = meta.abrufe[zeit];
    const zeilen = zeilenAusTsv(await readFile(join(ordner, f), "utf8")).map((z) => [z.region, z.name, ...z.werte]);
    return { tabelle: LSN_TABELLE, zeit, quelle: { url: m?.url ?? "", sha256: m?.sha256 ?? "" }, zeilen };
  }),
);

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
