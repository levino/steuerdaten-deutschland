/**
 * Ablauf je Gemeinde: Website -> Kandidaten -> Abruf -> Extraktion -> Beleg.
 */
import { archivierePdf } from "./archiv.ts";
import { eindeutigJeJahr, festsetzungen } from "./extraktion.ts";
import { abrufen } from "./netz.ts";
import { pdfSeiten } from "./pdf.ts";
import { lesePdfMitSprachmodell, sprachmodellVerfuegbar, zitatGeprueft } from "./sprachmodell.ts";
import { kernname, sucheKandidaten, type Holer, type Kandidat } from "./suche.ts";
import type { Beleg, Dokument, Gemeinde, Steuerart } from "./typen.ts";

export interface Protokolleintrag {
  readonly url: string;
  readonly ergebnis: string;
}

export interface Lauf {
  readonly gemeinde: Gemeinde;
  readonly websites: readonly string[];
  readonly belege: readonly Beleg[];
  readonly widersprueche: readonly (readonly Beleg[])[];
  readonly protokoll: readonly Protokolleintrag[];
}

const istPdfInhalt = (d: Uint8Array): boolean => new TextDecoder().decode(d.slice(0, 5)) === "%PDF-";

/** Kein nennenswerter Text: gescanntes Dokument. */
const istScan = (seiten: readonly string[]): boolean => seiten.join("").replace(/\s/g, "").length < 100 * Math.max(1, seiten.length) * 0.2;

/** Das Dokument muss die Gemeinde auf den ersten Seiten nennen (Samtgemeinde-Seiten enthalten Satzungen aller Mitgliedsgemeinden). */
export const betrifftGemeinde = (name: string, seiten: readonly string[]): boolean =>
  kernname(name).test(seiten.slice(0, 3).join(" ").replace(/\s+/g, " "));

const ARTEN: readonly Steuerart[] = ["grundsteuer_b", "grundsteuer_a", "gewerbesteuer"];

interface Auswertung {
  readonly belege: (dok: Dokument) => Beleg[];
  readonly notiz: string;
}

/** Regelbasierte Auswertung eines PDF-Texts. */
export const werteRegelnAus = (ags: string, seiten: readonly string[]): Auswertung => {
  const fs = festsetzungen(seiten);
  const gsb = eindeutigJeJahr(fs, "grundsteuer_b");
  if (gsb.size === 0) return { belege: () => [], notiz: fs.length === 0 ? "keine Festsetzung mit Jahr gefunden" : "keine Grundsteuer B" };
  const notiz = [...gsb.entries()].map(([j, f]) => `${j}: ${f === "mehrdeutig" ? "mehrdeutig" : f.wert}`).join(", ");
  return {
    notiz: `Regel: GrSt B ${notiz}`,
    belege: (dokument) =>
      ARTEN.flatMap((art) =>
        [...eindeutigJeJahr(fs, art).entries()].flatMap(([jahr, f]) =>
          f === "mehrdeutig"
            ? []
            : [{
                ags,
                steuerart: art,
                jahr,
                wert: f.wert,
                methode: "regel" as const,
                fundstelle: { dokument, seite: f.seite, zitat: f.zitat, jahresangabe: f.jahresangabe },
              }],
        ),
      ),
  };
};

const werteSprachmodellAus = async (ags: string, daten: Uint8Array, seiten: readonly string[]): Promise<Auswertung> => {
  const a = await lesePdfMitSprachmodell(daten);
  if (!a) return { belege: () => [], notiz: "Sprachmodell: keine Antwort" };
  const geprueft = a.hebesaetze.filter((h) => zitatGeprueft(seiten, h));
  const verworfen = a.hebesaetze.length - geprueft.length;
  return {
    notiz: `Sprachmodell: ${geprueft.length} geprüft, ${verworfen} verworfen (Zitat nicht im Text)`,
    belege: (dokument) =>
      geprueft.map((h) => ({
        ags,
        steuerart: h.steuerart,
        jahr: h.jahr,
        wert: h.wert,
        methode: "sprachmodell" as const,
        fundstelle: { dokument, seite: h.seite, zitat: h.zitat },
      })),
  };
};

export interface Laufoptionen {
  readonly wurzel: string;
  readonly maxSeiten: number;
  readonly maxPdfs: number;
  readonly holeHtml?: Holer;
}

export interface Zusammenfuehrung {
  readonly belege: Beleg[];
  /** Gleiche Steuerart und gleiches Jahr, aber verschiedene Werte in verschiedenen Dokumenten. */
  readonly widersprueche: Beleg[][];
}

/**
 * Je Steuerart und Jahr ein Beleg. Stimmen alle Fundstellen überein, gilt
 * die erste (Kandidaten sind nach Relevanz sortiert). Widersprechen sie
 * sich, wird kein Wert übernommen und der Fall zur Prüfung ausgewiesen.
 */
export const zusammenfuehren = (bs: readonly Beleg[]): Zusammenfuehrung => {
  const gruppen = new Map<string, Beleg[]>();
  for (const b of bs) {
    const k = `${b.steuerart}:${b.jahr}`;
    gruppen.set(k, [...(gruppen.get(k) ?? []), b]);
  }
  const gs = [...gruppen.values()];
  const einig = (g: Beleg[]) => new Set(g.map((b) => b.wert)).size === 1;
  return {
    belege: gs.filter(einig).map((g) => g[0]!).sort((a, b) => a.steuerart.localeCompare(b.steuerart) || a.jahr - b.jahr),
    widersprueche: gs.filter((g) => !einig(g)),
  };
};

export const laufGemeinde = async (g: Gemeinde, websites: readonly string[], o: Laufoptionen): Promise<Lauf> => {
  const protokoll: Protokolleintrag[] = [];
  const belege: Beleg[] = [];
  const kandidaten: Kandidat[] = [];
  for (const w of websites) {
    const ks = await sucheKandidaten(w, { maxSeiten: o.maxSeiten, maxKandidaten: o.maxPdfs, holeHtml: o.holeHtml, gemeinde: g.name });
    protokoll.push({ url: w, ergebnis: `${ks.length} PDF-Kandidaten` });
    kandidaten.push(...ks);
  }
  const eindeutigeKandidaten = [...new Map(kandidaten.map((k) => [k.url, k])).values()]
    .sort((a, b) => b.punkte - a.punkte)
    .slice(0, o.maxPdfs);

  for (const k of eindeutigeKandidaten) {
    try {
      const abgerufen = new Date();
      const a = await abrufen(k.url, 45_000);
      if (a.status >= 400 || !(a.mime.includes("pdf") || istPdfInhalt(a.daten))) {
        protokoll.push({ url: k.url, ergebnis: `übersprungen (${a.status} ${a.mime})` });
        continue;
      }
      const seiten = await pdfSeiten(a.daten);
      if (istScan(seiten)) {
        protokoll.push({ url: k.url, ergebnis: "Scan ohne Textebene (OCR nötig)" });
        continue;
      }
      if (!betrifftGemeinde(g.name, seiten)) {
        protokoll.push({ url: k.url, ergebnis: "betrifft eine andere Gemeinde" });
        continue;
      }
      let aus = werteRegelnAus(g.ags, seiten);
      if (aus.belege({} as Dokument).length === 0 && sprachmodellVerfuegbar() && seiten.length <= 100) {
        aus = await werteSprachmodellAus(g.ags, a.daten, seiten);
      }
      const probe = aus.belege({} as Dokument);
      if (probe.length > 0) {
        const dok = await archivierePdf(o.wurzel, a.url, a.daten, probe.flatMap((b) => (b.fundstelle.seite ? [b.fundstelle.seite] : [])), abgerufen);
        belege.push(...aus.belege(dok));
      }
      protokoll.push({ url: k.url, ergebnis: aus.notiz });
    } catch (e) {
      protokoll.push({ url: k.url, ergebnis: `Fehler: ${(e as Error).message}` });
    }
  }
  const z = zusammenfuehren(belege);
  return { gemeinde: g, websites, belege: z.belege, widersprueche: z.widersprueche, protokoll };
};
