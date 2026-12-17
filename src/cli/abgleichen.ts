/** Gleicht die Belege aller vorhandenen Gemeindedateien neu mit der Vergleichsbasis ab (ohne Netz). */
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { abgleichen, kompakt } from "../lib/abgleich.ts";
import type { Vergleichsbasis } from "../lib/vergleichsbasis.ts";
import type { Lauf } from "../lib/pipeline.ts";
import { GSB, leseJson, schreibeJson , VERGLEICHSBASIS } from "./pfade.ts";

const basis = await leseJson<Vergleichsbasis>(VERGLEICHSBASIS);
const ordner = join(GSB, "gemeinden");
const dateien = (await readdir(ordner)).filter((f) => f.endsWith(".json"));
for (const f of dateien) {
  const d = await leseJson<Lauf & Record<string, unknown>>(join(ordner, f));
  const erwartet = basis.erwartungen.filter((e) => e.ags === d.gemeinde.ags);
  await schreibeJson(join(ordner, f), { ...d, abgleich: kompakt(abgleichen(erwartet, d.belege)) });
}
console.log(`${dateien.length} Gemeindedateien neu abgeglichen`);
