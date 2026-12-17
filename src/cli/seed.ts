/** Lädt den Ausgangsdatensatz, archiviert ihn und schreibt Gemeinden und Erwartungswerte. */
import { join } from "node:path";
import { archivieren } from "../lib/archiv.ts";
import { AUSGANGS_URL, leseAusgangsdaten } from "../lib/ausgangsdaten.ts";
import { abrufen } from "../lib/netz.ts";
import { GSB, WURZEL, schreibeJson } from "./pfade.ts";

const a = await abrufen(AUSGANGS_URL);
if (a.status !== 200) throw new Error(`Abruf ${a.status}`);
const dokument = await archivieren(WURZEL, AUSGANGS_URL, a.daten, "text/csv");
const { gemeinden, erwartungen } = leseAusgangsdaten(new TextDecoder().decode(a.daten));
await schreibeJson(join(GSB, "ausgangsdaten.json"), { quelle: dokument, gemeinden, erwartungen });
console.log(`${gemeinden.length} Gemeinden, ${erwartungen.length} Erwartungswerte, sha256 ${dokument.sha256}`);
