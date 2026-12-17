import type { Ags } from "./typen.ts";
import { UA } from "./netz.ts";

/**
 * Offizielle Websites der Gemeinden aus Wikidata (P439 Gemeindeschlüssel,
 * P856 offizielle Website). Für Mitgliedsgemeinden einer Samtgemeinde liegt
 * das Ortsrecht oft bei der Samtgemeinde (P131 "liegt in").
 */
const SPARQL = `
SELECT ?ags ?item ?name ?site ?sgSite WHERE {
  ?item wdt:P439 ?ags .
  FILTER(STRSTARTS(?ags, "03"))
  OPTIONAL { ?item rdfs:label ?name . FILTER(LANG(?name) = "de") }
  OPTIONAL { ?item wdt:P856 ?site . }
  OPTIONAL { ?item wdt:P131 ?sg . ?sg wdt:P31 wd:Q447523 ; wdt:P856 ?sgSite . }
}`;

export interface Website {
  readonly ags: Ags;
  readonly wikidata: string;
  readonly name?: string;
  readonly urls: readonly string[];
}

interface Bindung { ags: { value: string }; item: { value: string }; name?: { value: string }; site?: { value: string }; sgSite?: { value: string } }

export const ladeWebsites = async (): Promise<readonly Website[]> => {
  const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(SPARQL)}`;
  const res = await fetch(url, { headers: { "user-agent": UA, accept: "application/sparql-results+json" } });
  if (!res.ok) throw new Error(`Wikidata ${res.status}`);
  const json = (await res.json()) as { results: { bindings: Bindung[] } };
  return gruppiere(json.results.bindings);
};

export const gruppiere = (bs: readonly Bindung[]): readonly Website[] => {
  const map = new Map<Ags, { wikidata: string; name?: string; urls: Set<string> }>();
  for (const b of bs) {
    const e = map.get(b.ags.value) ?? { wikidata: b.item.value, name: b.name?.value, urls: new Set<string>() };
    if (b.site) e.urls.add(b.site.value);
    if (b.sgSite) e.urls.add(b.sgSite.value);
    map.set(b.ags.value, e);
  }
  return [...map.entries()]
    .map(([ags, e]) => ({ ags, wikidata: e.wikidata, ...(e.name ? { name: e.name } : {}), urls: [...e.urls].sort() }))
    .sort((a, b) => a.ags.localeCompare(b.ags));
};
