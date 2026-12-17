/**
 * Regelbasierte Extraktion von Hebesätzen aus dem Text amtlicher Dokumente
 * (Haushaltssatzung, Hebesatzsatzung). Reine Funktionen, ohne Ein-/Ausgabe.
 */
import type { Steuerart } from "./typen.ts";

export interface Treffer {
  readonly steuerart: Steuerart;
  readonly wert: number;
  /** 1-basiert */
  readonly seite: number;
  readonly zitat: string;
}

export interface Jahresangabe {
  readonly jahre: readonly number[];
  readonly zitat: string;
}

const normalisiere = (s: string): string =>
  s
    .replace(/\u00ad/g, "") // weiches Trennzeichen
    .replace(/-\n(?=[a-zäöü])/g, "") // Silbentrennung am Zeilenende
    .replace(/[\u00a0\t\r\n ]+/g, " ")
    .trim();

const EINHEIT = String.raw`(?:v\s?\.\s?H\.?|vom\s+Hundert|%|Prozent|v\.\s?Hd\.)`;
const ZAHL = String.raw`(\d{2,4}(?:,\d{1,2})?)`;

const BEZEICHNER: ReadonlyArray<{ art: Steuerart; muster: RegExp }> = [
  { art: "grundsteuer_b", muster: /Grundsteuer\s*B\b|\(Grundsteuer\s*B\)|Grundsteuer\s+für\s+die\s+(?:sonstigen\s+)?Grundstücke/gi },
  { art: "grundsteuer_a", muster: /Grundsteuer\s*A\b|land-?\s*und\s+forstwirtschaftlichen\s+Betriebe/gi },
  { art: "gewerbesteuer", muster: /Gewerbesteuer/gi },
];

const FENSTER = 220;
const STOPP = /Grundsteuer\s*[AB]\b|Gewerbesteuer|§\s*\d/i;

/** Findet zu jeder Erwähnung einer Steuerart den ersten folgenden Prozentsatz im Fenster. */
export const findeHebesaetze = (seiten: readonly string[]): Treffer[] =>
  seiten.flatMap((roh, i) => {
    const text = normalisiere(roh);
    return BEZEICHNER.flatMap(({ art, muster }) =>
      [...text.matchAll(muster)].flatMap((m) => {
        const start = (m.index ?? 0) + m[0].length;
        const rest = text.slice(start, start + FENSTER);
        // Fenster am nächsten anderen Bezeichner abschneiden (nach mind. 1 Zeichen)
        const stopp = rest.slice(1).search(STOPP);
        const ausschnitt = stopp >= 0 ? rest.slice(0, stopp + 1) : rest;
        const z = new RegExp(`${ZAHL}\\s*${EINHEIT}`, "i").exec(ausschnitt);
        if (!z) return [];
        const wert = Number(z[1]!.replace(",", "."));
        if (!plausibel(art, wert)) return [];
        // Vergleichswerte wie der aufkommensneutrale Hebesatz sind keine Festsetzung
        const vorher = text.slice(Math.max(0, (m.index ?? 0) - 160), m.index ?? 0);
        if (/aufkommensneutral|neutrale[nr]?\s+Hebesatz|Landesdurchschnitt|fiktive/i.test(vorher + ausschnitt.slice(0, (z.index ?? 0) + z[0].length))) return [];
        const ende = start + (z.index ?? 0) + z[0].length;
        return [{ steuerart: art, wert, seite: i + 1, zitat: text.slice(m.index ?? 0, ende) }];
      }),
    );
  });

const plausibel = (art: Steuerart, wert: number): boolean =>
  art === "gewerbesteuer" ? wert >= 200 && wert <= 900 : wert >= 50 && wert <= 2500;

const JAHR_MUSTER: readonly RegExp[] = [
  /Haushaltsjahre\s+(20\d\d)\s*(?:und|\/|bis|-)\s*(20\d\d)/i,
  /Haushaltsjahr(?:es)?\s+(20\d\d)(?:\s*\/\s*(20\d\d))?/i,
  /(?:tritt|treten)\s+(?:am|mit\s+Wirkung\s+vom)\s+0?1\.\s*(?:0?1\.|Januar)\s*(20\d\d)\s+in\s+Kraft/i,
  /mit\s+Wirkung\s+(?:vom|ab)\s+(?:dem\s+)?0?1\.\s*(?:0?1\.|Januar)\s*(20\d\d)/i,
  /ab\s+(?:dem\s+)?0?1\.\s*(?:0?1\.|Januar)\s*(20\d\d)/i,
  /Haushaltssatzung\s+(?:\S+\s+){0,4}?(?:für\s+(?:das|die)\s+(?:Haushaltsjahr|Jahr)e?\s+)?(20\d\d)/i,
];

const jahreIn = (text: string): Jahresangabe | null => {
  for (const m of JAHR_MUSTER) {
    const r = m.exec(text);
    if (r) {
      const jahre = [r[1], r[2]].filter((x): x is string => !!x).map(Number);
      const voll = jahre.length === 2 ? spanne(jahre[0]!, jahre[1]!) : jahre;
      return { jahre: voll, zitat: r[0] };
    }
  }
  return null;
};

/** Haushaltsjahr(e) aus den ersten Seiten des Dokuments. */
export const findeJahre = (seiten: readonly string[]): Jahresangabe | null =>
  jahreIn(normalisiere(seiten.slice(0, 2).join(" ")));

const VORLAUF = /Haushaltsjahre?s?\s+(20\d\d)(?:\s*(?:und|\/|bis|-)\s*(20\d\d))?/gi;
const IN_KRAFT = /(?:in\s+Kraft|Wirkung)\s+(?:ab|seit|zum|vom|am)?\s*(?:dem\s+)?0?1\.\s*(?:0?1\.|Januar)\s*(20\d\d)|(?:tritt|treten)\s+(?:am|zum|mit\s+Wirkung\s+vom)\s+0?1\.\s*(?:0?1\.|Januar)\s*(20\d\d)\s+in\s+Kraft/gi;

const ausTreffer = (r: RegExpMatchArray): Jahresangabe => {
  const js = [r[1], r[2]].filter((x): x is string => !!x).map(Number);
  return { jahre: js.length === 2 ? spanne(js[0]!, js[1]!) : js, zitat: r[0] };
};

/**
 * Haushaltsjahr(e) für eine Fundstelle, in dieser Reihenfolge:
 * 1. die letzte Jahresangabe kurz vor dem Treffer ("für das Haushaltsjahr 2023 wie folgt festgesetzt"),
 * 2. das späteste Inkrafttreten auf der Seite (Lesefassungen mit Änderungssatzungen),
 * 3. allgemeine Muster auf der Seite, der vorigen Seite, dem Dokumentanfang.
 */
export const jahreFuerTreffer = (seiten: readonly string[], seite: number, zitat?: string): Jahresangabe | null => {
  const text = normalisiere(seiten[seite - 1] ?? "");
  const imZitat = zitat ? /(?:zum|ab|vom|mit\s+Wirkung\s+vom)\s+0?1\.\s*(?:0?1\.|Januar)\s*(20\d\d)/i.exec(zitat) : null;
  if (imZitat) return { jahre: [Number(imZitat[1])], zitat: imZitat[0] };
  const pos = zitat ? text.indexOf(zitat) : -1;
  if (pos >= 0) {
    const vorlauf = [...text.slice(Math.max(0, pos - 400), pos).matchAll(VORLAUF)].at(-1);
    if (vorlauf) return ausTreffer(vorlauf);
  }
  const kraft = [...text.matchAll(IN_KRAFT)].map((r) => ({ jahr: Number(r[1] ?? r[2]), zitat: r[0] }));
  if (kraft.length > 0) {
    const spaet = kraft.reduce((a, b) => (b.jahr > a.jahr ? b : a));
    return { jahre: [spaet.jahr], zitat: spaet.zitat };
  }
  return jahreIn(text) ?? jahreIn(normalisiere(seiten[seite - 2] ?? "")) ?? findeJahre(seiten);
};

export const jahreFuerSeite = (seiten: readonly string[], seite: number): Jahresangabe | null => jahreFuerTreffer(seiten, seite);

const spanne = (a: number, b: number): number[] =>
  b >= a && b - a <= 3 ? Array.from({ length: b - a + 1 }, (_, k) => a + k) : [a, b];

/** Seiten, auf denen Hebesätze festgesetzt werden (Satzungstext statt Erläuterung). */
export const istSatzungsseite = (text: string): boolean =>
  /(Steuers[äa]tze|Hebes[äa]tze)[^.;]{0,250}(festgesetzt|festzusetzen)/i.test(text) ||
  /Satzung\s+über\s+die\s+Festsetzung\s+der\s+(Steuers[äa]tze|Hebes[äa]tze)/i.test(text) ||
  /§\s*1\s*Steuers[äa]tze/i.test(text);

export interface Festsetzung extends Treffer {
  readonly jahr: number;
  readonly jahresangabe: string;
}

/**
 * Ordnet jedem Treffer seine Haushaltsjahre zu. Gibt es Treffer auf
 * Satzungsseiten, zählen nur diese (Erläuterungen und Vergleichstabellen
 * im Haushaltsplan werden so ignoriert).
 */
export const festsetzungen = (seiten: readonly string[]): Festsetzung[] => {
  const alle = findeHebesaetze(seiten);
  const satzung = alle.filter((t) => istSatzungsseite(normalisiere(seiten[t.seite - 1] ?? "")));
  const basis = satzung.length > 0 ? satzung : alle;
  return basis.flatMap((t) => {
    const j = jahreFuerTreffer(seiten, t.seite, t.zitat);
    return j ? j.jahre.map((jahr) => ({ ...t, jahr, jahresangabe: j.zitat })) : [];
  });
};

/** Je Steuerart und Jahr genau ein Wert, sonst "mehrdeutig". */
export const eindeutigJeJahr = (
  fs: readonly Festsetzung[],
  art: Steuerart,
): ReadonlyMap<number, Festsetzung | "mehrdeutig"> => {
  const out = new Map<number, Festsetzung | "mehrdeutig">();
  for (const f of fs.filter((x) => x.steuerart === art)) {
    const alt = out.get(f.jahr);
    if (alt === undefined) out.set(f.jahr, f);
    else if (alt !== "mehrdeutig" && alt.wert !== f.wert) out.set(f.jahr, "mehrdeutig");
  }
  return out;
};

/** Ein eindeutiger Wert je Steuerart über alle Treffer, sonst "mehrdeutig". */
export const eindeutig = (ts: readonly Treffer[], art: Steuerart): Treffer | "mehrdeutig" | null => {
  const passend = ts.filter((t) => t.steuerart === art);
  const werte = new Set(passend.map((t) => t.wert));
  if (werte.size === 0) return null;
  if (werte.size > 1) return "mehrdeutig";
  return passend[0]!;
};
