/** Fasst alle Gemeindeläufe zu einer CSV und einem Stand-Bericht zusammen. */
import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Lauf } from "../lib/pipeline.ts";
import type { Ausgangsdaten } from "../lib/ausgangsdaten.ts";
import { GSB, leseJson } from "./pfade.ts";

interface Datei extends Lauf {
  readonly lauf: string;
  readonly abgleich: ReadonlyArray<{ jahr: number; status: string; erwartet?: number; gefunden?: number }>;
}

const csvFeld = (x: unknown): string => {
  const s = x === undefined || x === null ? "" : String(x);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const aus = await leseJson<Ausgangsdaten>(join(GSB, "ausgangsdaten.json"));
const dateien = (await readdir(join(GSB, "gemeinden"))).filter((f) => f.endsWith(".json")).sort();
const laeufe = await Promise.all(dateien.map((f) => leseJson<Datei>(join(GSB, "gemeinden", f))));

const kopf = ["ags", "gemeinde", "landkreis", "steuerart", "jahr", "hebesatz", "methode", "url", "abgerufen", "sha256", "seite", "zitat", "jahresangabe", "archiv"];
const zeilen = laeufe.flatMap((l) =>
  l.belege.map((b) =>
    [b.ags, l.gemeinde.name, l.gemeinde.landkreis, b.steuerart, b.jahr, b.wert, b.methode, b.fundstelle.dokument.url, b.fundstelle.dokument.abgerufen, b.fundstelle.dokument.sha256, b.fundstelle.seite, b.fundstelle.zitat, b.fundstelle.jahresangabe, b.fundstelle.dokument.archivpfad]
      .map(csvFeld)
      .join(","),
  ),
);
await writeFile(join(GSB, "belege.csv"), `${kopf.join(",")}\n${zeilen.join("\n")}\n`);

const zaehle = (status: string, jahr?: number) =>
  laeufe.flatMap((l) => l.abgleich).filter((a) => a.status === status && (jahr === undefined || a.jahr === jahr)).length;
const jahre = [2023, 2024, 2025, 2026];
const mitBeleg = laeufe.filter((l) => l.belege.some((b) => b.steuerart === "grundsteuer_b")).length;

const abweichungen = laeufe.flatMap((l) =>
  l.abgleich.filter((a) => a.status === "abweichend").map((a) => `| ${l.gemeinde.name} | ${a.jahr} | ${a.erwartet} | ${a.gefunden} |`),
);
const widersprueche = laeufe.flatMap((l) =>
  l.widersprueche.map((w) => `| ${l.gemeinde.name} | ${w[0]!.steuerart} ${w[0]!.jahr} | ${w.map((b) => `${b.wert} ([S. ${b.fundstelle.seite}](${b.fundstelle.dokument.url}), sha256 ${b.fundstelle.dokument.sha256.slice(0, 12)})`).join("; ")} |`),
);

const md = `# Stand Grundsteuer B Niedersachsen

Automatisch erzeugt von \`pnpm bericht\` am ${new Date().toISOString().slice(0, 10)}.

- Gemeinden im Ausgangsdatensatz: ${aus.gemeinden.length}
- bisher durchsucht: ${laeufe.length}
- davon mit mindestens einem Beleg für Grundsteuer B: ${mitBeleg}
- Belege insgesamt (alle Steuerarten): ${zeilen.length}

## Abgleich mit dem Ausgangsdatensatz (festgesetzte Hebesätze, nur durchsuchte Gemeinden)

| Jahr | bestätigt | abweichend | noch ohne Beleg |
|---|---|---|---|
${jahre.map((j) => `| ${j} | ${zaehle("bestaetigt", j)} | ${zaehle("abweichend", j)} | ${zaehle("unbelegt", j)} |`).join("\n")}

## Abweichungen (zu prüfen)

${abweichungen.length ? `| Gemeinde | Jahr | Ausgangsdatensatz | Beleg |\n|---|---|---|---|\n${abweichungen.join("\n")}` : "Keine."}

## Widersprüche zwischen Dokumenten (kein Wert übernommen)

${widersprueche.length ? `| Gemeinde | Steuer/Jahr | Fundstellen |\n|---|---|---|\n${widersprueche.join("\n")}` : "Keine."}
`;
await writeFile(join(GSB, "STAND.md"), md);
console.log(md);
