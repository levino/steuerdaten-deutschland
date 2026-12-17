/** Hilfswerkzeug: Text eines PDFs seitenweise ausgeben. pnpm text <url> [suchbegriff] */
import { abrufen } from "../lib/netz.ts";
import { pdfSeiten } from "../lib/pdf.ts";

const [url, begriff] = process.argv.slice(2);
if (!url) throw new Error("URL fehlt");
const a = await abrufen(url);
const seiten = await pdfSeiten(a.daten);
seiten.forEach((s, i) => {
  if (!begriff || s.toLowerCase().includes(begriff.toLowerCase())) console.log(`\n===== Seite ${i + 1}/${seiten.length} =====\n${s}`);
});
