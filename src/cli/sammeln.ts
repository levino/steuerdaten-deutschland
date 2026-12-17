/**
 * Sammelt Belege für Grundsteuer B.
 *   pnpm sammeln --ags 03254026,03254021
 *   pnpm sammeln --kreis Hildesheim
 *   pnpm sammeln --alle            (alle Gemeinden neu)
 *   pnpm sammeln --limit 50 [--offen] [--browser]
 */
import { join } from "node:path";
import { access } from "node:fs/promises";
import { abgleichen, jahrVon, kompakt } from "../lib/abgleich.ts";
import type { Vergleichsbasis } from "../lib/vergleichsbasis.ts";
import { mitBrowser } from "../lib/browser.ts";
import { mitLimit } from "../lib/netz.ts";
import { laufGemeinde } from "../lib/pipeline.ts";
import type { Holer } from "../lib/suche.ts";
import type { Website } from "../lib/websites.ts";
import type { Gemeinde } from "../lib/typen.ts";
import { DATEN, GSB, WURZEL, argument, leseJson, schalter, schreibeJson , VERGLEICHSBASIS } from "./pfade.ts";

const aus = await leseJson<Vergleichsbasis>(VERGLEICHSBASIS);
const { websites } = await leseJson<{ websites: Website[] }>(join(DATEN, "websites.json"));
const webs = new Map(websites.map((w) => [w.ags, w.urls]));

const agsListe = argument("ags")?.split(",");
const kreis = argument("kreis");
const limit = schalter("alle") ? Number.POSITIVE_INFINITY : Number(argument("limit") ?? "10");
const nurOffene = schalter("offen");

const vorhanden = (ags: string) => access(join(GSB, "gemeinden", `${ags}.json`)).then(() => true, () => false);

const auswahl = aus.gemeinden.filter((g) => (agsListe ? agsListe.includes(g.ags) : kreis ? g.landkreis === kreis : true));
const ziel: Gemeinde[] = [];
for (const g of auswahl) {
  if (nurOffene && (await vorhanden(g.ags))) continue;
  ziel.push(g);
  if (!agsListe && ziel.length >= limit) break;
}

const ausfuehren = async (holeHtml?: Holer) => {
  await mitLimit(ziel, Number(argument("parallel") ?? "4"), async (g) => {
    const urls = webs.get(g.ags) ?? [];
    const lauf = await laufGemeinde(g, urls, { wurzel: WURZEL, maxSeiten: Number(argument("seiten") ?? "60"), maxPdfs: Number(argument("pdfs") ?? "15"), holeHtml });
    const erwartet = aus.erwartungen.filter((e) => e.ags === g.ags);
    const abgleich = abgleichen(erwartet, lauf.belege);
    await schreibeJson(join(GSB, "gemeinden", `${g.ags}.json`), {
      ...lauf,
      lauf: new Date().toISOString(),
      abgleich: kompakt(abgleich),
    });
    const kurz = abgleich.filter((a) => jahrVon(a) >= 2023).map((a) => `${jahrVon(a)}:${a.status}`).join(" ");
    console.log(`${g.ags} ${g.name.padEnd(28)} ${lauf.belege.length} Belege  ${kurz}`);
  });
};

if (schalter("browser")) await mitBrowser((hole) => ausfuehren(hole));
else await ausfuehren();
