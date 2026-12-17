/** Holt die offiziellen Websites aller niedersächsischen Gemeinden aus Wikidata. */
import { join } from "node:path";
import { ladeWebsites } from "../lib/websites.ts";
import { DATEN, schreibeJson } from "./pfade.ts";

const ws = await ladeWebsites();
await schreibeJson(join(DATEN, "websites.json"), { quelle: "Wikidata (P439, P856, P131)", abgerufen: new Date().toISOString(), websites: ws });
console.log(`${ws.length} Gemeinden, davon ${ws.filter((w) => w.urls.length > 0).length} mit Website`);
