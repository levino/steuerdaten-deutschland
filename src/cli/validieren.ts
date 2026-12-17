/** Prüft alle Gemeindedateien gegen das Schema und ob jede archivierte Quelle vorhanden ist. */
import { access, readdir } from "node:fs/promises";
import { join } from "node:path";
import { gemeindeDatei } from "../lib/schema.ts";
import { GSB, WURZEL, leseJson } from "./pfade.ts";

const verz = join(GSB, "gemeinden");
const dateien = (await readdir(verz)).filter((f) => f.endsWith(".json"));
const fehler: string[] = [];
for (const f of dateien) {
  const r = gemeindeDatei.safeParse(await leseJson(join(verz, f)));
  if (!r.success) {
    fehler.push(`${f}: ${r.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
    continue;
  }
  if (r.data.gemeinde.ags !== f.replace(".json", "")) fehler.push(`${f}: Dateiname passt nicht zum AGS`);
  for (const b of r.data.belege) {
    const pfad = join(WURZEL, b.fundstelle.dokument.archivpfad);
    if (!(await access(pfad).then(() => true, () => false))) fehler.push(`${f}: Quelle fehlt im Archiv: ${b.fundstelle.dokument.archivpfad}`);
  }
}
console.log(`${dateien.length} Dateien geprüft, ${fehler.length} Fehler`);
for (const e of fehler) console.error(e);
if (fehler.length > 0) process.exit(1);
