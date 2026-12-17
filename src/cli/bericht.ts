/** Fasst alle Gemeindeläufe in einem Stand-Bericht (STAND.md) zusammen. */
import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Lauf } from "../lib/pipeline.ts";
import type { Vergleichsbasis } from "../lib/vergleichsbasis.ts";
import { GSB, leseJson } from "./pfade.ts";

interface Datei extends Lauf {
  readonly lauf: string;
  readonly abgleich: ReadonlyArray<{ jahr: number; status: string; erwartet?: number; gefunden?: number }>;
}

const aus = await leseJson<Vergleichsbasis>(join(GSB, "vergleichsbasis.json"));
const dateien = (await readdir(join(GSB, "gemeinden"))).filter((f) => f.endsWith(".json")).sort();
const laeufe = await Promise.all(dateien.map((f) => leseJson<Datei>(join(GSB, "gemeinden", f))));

const anzahlBelege = laeufe.reduce((n, l) => n + l.belege.length, 0);

const zaehle = (status: string, jahr?: number) =>
  laeufe.flatMap((l) => l.abgleich).filter((a) => a.status === status && (jahr === undefined || a.jahr === jahr)).length;
const jahre = [2023, 2024, 2025, 2026];
const mitBeleg = laeufe.filter((l) => l.belege.some((b) => b.steuerart === "grundsteuer_b")).length;

const abweichungen = laeufe.flatMap((l) =>
  l.abgleich.filter((a) => a.status === "abweichend" && a.jahr >= 2023).map((a) => `| ${l.gemeinde.name} | ${a.jahr} | ${a.erwartet} | ${a.gefunden} |`),
);
const widersprueche = laeufe.flatMap((l) =>
  l.widersprueche.map((w) => `| ${l.gemeinde.name} | ${w[0]!.steuerart} ${w[0]!.jahr} | ${w.map((b) => `${b.wert} ([S. ${b.fundstelle.seite}](${b.fundstelle.dokument.url}), sha256 ${b.fundstelle.dokument.sha256.slice(0, 12)})`).join("; ")} |`),
);

const md = `# Stand Grundsteuer B Niedersachsen

Automatisch erzeugt von \`pnpm bericht\` am ${new Date().toISOString().slice(0, 10)}.

- Gemeinden laut amtlicher Statistik (LSN): ${aus.gemeinden.length}
- bisher durchsucht: ${laeufe.length}
- davon mit mindestens einem Beleg für Grundsteuer B: ${mitBeleg}
- Belege insgesamt (alle Steuerarten): ${anzahlBelege}

## Abgleich mit der amtlichen Statistik (LSN K9200002, Stand 30.06., nur durchsuchte Gemeinden)

Für 2026 gibt es noch keine LSN-Werte; dort zählen nur die Satzungsbelege (Status „neu“).

| Jahr | bestätigt | abweichend | nur Satzung | noch ohne Beleg |
|---|---|---|---|---|
${jahre.map((j) => `| ${j} | ${zaehle("bestaetigt", j)} | ${zaehle("abweichend", j)} | ${zaehle("neu", j)} | ${zaehle("unbelegt", j)} |`).join("\n")}

## Abweichungen zwischen Satzung und LSN (zu prüfen, ab 2023)

${abweichungen.length ? `| Gemeinde | Jahr | LSN | Satzung |\n|---|---|---|---|\n${abweichungen.join("\n")}` : "Keine."}

## Widersprüche zwischen Dokumenten (kein Wert übernommen)

${widersprueche.length ? `| Gemeinde | Steuer/Jahr | Fundstellen |\n|---|---|---|\n${widersprueche.join("\n")}` : "Keine."}
`;
await writeFile(join(GSB, "STAND.md"), md);
console.log(md);
