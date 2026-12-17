/**
 * Findet Kandidaten-Dokumente (Haushaltssatzungen, Hebesatzsatzungen) auf
 * der Website einer Gemeinde. Bewertung der Links ist rein, das Crawlen
 * ist der einzige Effekt.
 */
import { abrufen } from "./netz.ts";

export interface Link {
  readonly url: string;
  readonly text: string;
}

const GEWICHTE: ReadonlyArray<[RegExp, number]> = [
  [/hebes[aä]tz/i, 12],
  [/haushaltssatzung/i, 10],
  [/grundsteuer/i, 7],
  [/realsteuer|steuers[aä]tze/i, 6],
  [/ortsrecht|satzungen|stadtrecht|gemeinderecht/i, 5],
  [/haushalt(?!sbuch)/i, 3],
  [/amtsblatt|bekanntmachung/i, 3],
  [/steuer|abgaben|finanzen|kämmerei/i, 2],
  [/rathaus|verwaltung|bürgerservice|politik/i, 1],
  [/202[3-6]/, 2],
];

const ABWERTUNG = /impressum|datenschutz|kontakt|facebook|instagram|youtube|mailto:|tel:|\.jpe?g$|\.png$|veranstaltung|kita|stellenangebot|tourismus/i;

const dekodiere = (u: string): string => {
  try {
    return decodeURIComponent(u);
  } catch {
    return u;
  }
};

/** "Alfeld (Leine)" -> /\bAlfeld\b/i */
export const kernname = (name: string): RegExp =>
  new RegExp(`\\b${name.replace(/\s*\(.*\)\s*/g, "").replace(/,.*$/, "").trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");

export const bewerte = (l: Link): number => {
  const s = `${l.text} ${dekodiere(l.url).replace(/[-_/]/g, " ")}`;
  if (ABWERTUNG.test(s)) return -10;
  return GEWICHTE.reduce((summe, [re, g]) => (re.test(s) ? summe + g : summe), 0);
};

export const istPdf = (l: Link): boolean =>
  /\.pdf(?:$|[?#])/i.test(l.url) ||
  /\/downloads?\/(?:datei|file)\/|download\.php|getfile|\/download\//i.test(l.url) ||
  /\.pdf\b|\(pdf\b|\bpdf\s*\(?\d/i.test(l.text);

const ATTR = /<a\b[^>]*?href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;

export const linksAus = (html: string, basis: string): Link[] =>
  [...html.matchAll(ATTR)].flatMap((m) => {
    try {
      const url = new URL(m[1]!.replace(/&amp;/g, "&"), basis).toString();
      const text = m[2]!.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      return url.startsWith("http") ? [{ url, text }] : [];
    } catch {
      return [];
    }
  });

const host = (u: string) => new URL(u).hostname.replace(/^www\./, "");
/** Registrierbare Domain grob: die letzten zwei Labels. */
const domain = (u: string) => host(u).split(".").slice(-2).join(".");

/** Externe Ortsrecht- und Ratsinfoportale, die viele Gemeinden nutzen. */
const PORTALE = /ratsinfo|sessionnet|allris|buergerinfo|bürgerinfo|ortsrecht|kdo\.de|regisafe|more-rubin|sitzungsdienst|kommune365/i;

export interface Kandidat extends Link {
  readonly punkte: number;
}

export interface Suchoptionen {
  readonly maxSeiten: number;
  readonly maxKandidaten: number;
  readonly holeHtml?: Holer;
  /** Name der Gemeinde: Links, die ihn nennen, werden bevorzugt (wichtig auf Samtgemeinde-Seiten). */
  readonly gemeinde?: string;
}

/** Ergebnis eines Seitenabrufs: HTML zum Weitersuchen oder ein PDF als Kandidat. */
export type Seite = { readonly art: "html"; readonly html: string; readonly url: string } | { readonly art: "pdf"; readonly url: string };
export type Holer = (url: string) => Promise<Seite | null>;

const holeHtmlPerFetch: Holer = async (url) => {
  try {
    const a = await abrufen(url, 20_000);
    if (a.status >= 400) return null;
    if (a.mime.includes("pdf")) return { art: "pdf", url: a.url };
    return a.mime.includes("html") ? { art: "html", html: new TextDecoder().decode(a.daten), url: a.url } : null;
  } catch {
    return null;
  }
};

type Gecacht = { readonly art: "pdf"; readonly url: string } | { readonly art: "html"; readonly links: readonly Link[] } | null;
const CACHE = new Map<string, Promise<Gecacht>>();
const CACHE_MAX = 30_000;

/**
 * Samtgemeinde-Seiten werden für jede Mitgliedsgemeinde durchsucht; die
 * Links einer Seite werden deshalb pro Lauf nur einmal abgerufen.
 */
const mitCache = (hole: Holer, url: string): Promise<Gecacht> => {
  const alt = CACHE.get(url);
  if (alt) return alt;
  if (CACHE.size > CACHE_MAX) CACHE.clear();
  const neu = hole(url).then((s): Gecacht => (s === null ? null : s.art === "pdf" ? s : { art: "html", links: linksAus(s.html, s.url) }));
  CACHE.set(url, neu);
  return neu;
};

/** Bestensuche über die Website: immer den vielversprechendsten Link zuerst. */
export const sucheKandidaten = async (start: string, o: Suchoptionen): Promise<Kandidat[]> => {
  const hole = o.holeHtml ?? holeHtmlPerFetch;
  const besucht = new Set<string>();
  const pdfs = new Map<string, Kandidat>();
  let warteschlange: Kandidat[] = [{ url: start, text: "Start", punkte: 100 }];
  const heimat = domain(start);

  while (warteschlange.length > 0 && besucht.size < o.maxSeiten) {
    const [naechste, ...rest] = warteschlange;
    warteschlange = rest;
    if (!naechste || besucht.has(naechste.url)) continue;
    besucht.add(naechste.url);
    const seite = await mitCache(hole, naechste.url);
    if (!seite) continue;
    if (seite.art === "pdf") {
      pdfs.set(seite.url, { url: seite.url, text: naechste.text, punkte: naechste.punkte });
      continue;
    }
    for (const l of seite.links) {
      const nennt = o.gemeinde && kernname(o.gemeinde).test(`${l.text} ${dekodiere(l.url)}`) ? 8 : 0;
      const punkte = bewerte(l) + nennt + (naechste.punkte >= 100 ? 0 : Math.floor(naechste.punkte / 4));
      if (punkte <= 0) continue;
      if (istPdf(l)) {
        const alt = pdfs.get(l.url);
        if (!alt || alt.punkte < punkte) pdfs.set(l.url, { ...l, punkte });
      } else if ((domain(l.url) === heimat || PORTALE.test(l.url)) && !besucht.has(l.url)) {
        warteschlange.push({ ...l, punkte });
      }
    }
    warteschlange.sort((a, b) => b.punkte - a.punkte);
  }
  return [...pdfs.values()].sort((a, b) => b.punkte - a.punkte).slice(0, o.maxKandidaten);
};
