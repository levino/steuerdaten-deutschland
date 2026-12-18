/**
 * GENESIS-Webservice (Regionaldatenbank und Destatis): Anfragen und das Flat-File-CSV (ffcsv). Reine Funktionen.
 *
 * Ein ffcsv hat eine Zeile je Wert. Die Spalten werden über ihre Namen erkannt, nicht über ihre Position:
 *   time / time_label                    Zeitpunkt (z. B. "2025" oder "31.12.2025")
 *   <n>_variable_code                    Merkmal n (z. B. GEMEIN, KREISE, DLAND oder ein Sachmerkmal)
 *   <n>_variable_attribute_code/_label   Ausprägung (bei Regionen: Schlüssel und Name)
 *   value_variable_code/_label           Wertmerkmal (z. B. Hebesatz Grundsteuer B)
 *   value, value_unit, value_q           Wert als Rohtext, Einheit, Qualitätskennzeichen
 * Ältere Varianten heißen statt value_* auch <CODE>__<Bezeichnung>__<Einheit>-Spalten; die werden
 * hier ebenfalls in das Langformat überführt.
 */

export type Datenbank = "regionalstatistik" | "destatis";

export const BASIS: Record<Datenbank, string> = {
  regionalstatistik: "https://www.regionalstatistik.de/genesisws/rest/2020",
  destatis: "https://genesis.destatis.de/genesisWS/rest/2020",
};

/** Regionale Merkmale in GENESIS, von grob nach fein. */
export const REGIONALE_MERKMALE = ["DINSG", "DLAND", "REGBEZ", "KREISE", "GEMEIN"] as const;

export interface Zugang {
  readonly username: string;
  readonly password: string;
}

/**
 * Zugang aus der Umgebung. Regionaldatenbank: eigenes Konto (REGIONALSTATISTIK_USER, REGIONALSTATISTIK_PASSWORT),
 * Tokens nimmt sie nicht. Destatis: GENESIS_TOKEN als Benutzername ohne Passwort, sonst GENESIS_USER/_PASSWORT.
 */
export const zugangAus = (db: Datenbank, env: Readonly<Record<string, string | undefined>>): Zugang | null => {
  if (db === "regionalstatistik") {
    const u = env.REGIONALSTATISTIK_USER, p = env.REGIONALSTATISTIK_PASSWORT;
    return u && p ? { username: u, password: p } : null;
  }
  if (env.GENESIS_TOKEN) return { username: env.GENESIS_TOKEN, password: "" };
  const u = env.GENESIS_USER, p = env.GENESIS_PASSWORT;
  return u && p ? { username: u, password: p } : null;
};

/** Formularfelder für data/tablefile. Zugangsdaten gehören in die Header, nicht hierher. */
export const tablefileFormular = (tabelle: string, optionen: { von?: string; bis?: string } = {}): Record<string, string> => ({
  name: tabelle,
  area: "all",
  compress: "false",
  transpose: "false",
  format: "ffcsv",
  language: "de",
  ...(optionen.von ? { startyear: optionen.von } : {}),
  ...(optionen.bis ? { endyear: optionen.bis } : {}),
});

export type Antwortart =
  | { readonly art: "csv" }
  | { readonly art: "fehler"; readonly code: number | null; readonly text: string };

/** GENESIS antwortet bei Fehlern mit JSON ({Code, Content, Type}) oder einer HTML-Fehlerseite, sonst mit CSV. */
export const antwortart = (text: string): Antwortart => {
  const t = text.trimStart();
  if (t.startsWith("{")) {
    try {
      const j = JSON.parse(t) as { Code?: number; Content?: string; Status?: { Code?: number; Content?: string } };
      return { art: "fehler", code: j.Code ?? j.Status?.Code ?? null, text: j.Content ?? j.Status?.Content ?? t.slice(0, 300) };
    } catch {
      return { art: "fehler", code: null, text: t.slice(0, 300) };
    }
  }
  if (/^<(!doctype|html)/i.test(t)) return { art: "fehler", code: null, text: "HTML-Fehlerseite" };
  return { art: "csv" };
};

/** Semikolon-CSV mit Anführungszeichen ("" = ein "). */
export const csvZeilen = (text: string, trenner = ";"): string[][] => {
  const zeilen: string[][] = [];
  let zeile: string[] = [], feld = "", inQ = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (inQ) {
      if (c === '"' && s[i + 1] === '"') { feld += '"'; i++; }
      else if (c === '"') inQ = false;
      else feld += c;
    } else if (c === '"') inQ = true;
    else if (c === trenner) { zeile.push(feld); feld = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      zeile.push(feld); feld = "";
      if (zeile.some((x) => x !== "")) zeilen.push(zeile);
      zeile = [];
    } else feld += c;
  }
  zeile.push(feld);
  if (zeile.some((x) => x !== "")) zeilen.push(zeile);
  return zeilen;
};

export interface Wert {
  readonly zeit: string;
  /** Regionales Merkmal, z. B. GEMEIN */
  readonly ebene: string;
  /** Regionalschlüssel wie veröffentlicht, z. B. 03254026 */
  readonly region: string;
  readonly name: string;
  /** Weitere Merkmale "CODE=Ausprägung", mit "|" verbunden, sonst "" */
  readonly kategorie: string;
  readonly merkmal: string;
  readonly bezeichnung: string;
  readonly einheit: string;
  /** Rohtext wie veröffentlicht */
  readonly wert: string;
  readonly q: string;
}

/** ffcsv ins Langformat (eine Zeile je Region, Zeit, Kategorie und Merkmal). */
export const werteAusFfcsv = (text: string): Wert[] => {
  const [kopf = [], ...daten] = csvZeilen(text);
  const k = kopf.map((x) => x.trim());
  const idx = (n: string) => k.indexOf(n);
  const zeitI = [idx("time"), idx("time_label"), idx("time_code")].find((i) => i >= 0) ?? -1;
  const vars = [...new Set(k.map((x) => /^(\d+)_variable_code$/.exec(x)?.[1]).filter((x): x is string => !!x))].map((n) => ({
    code: idx(`${n}_variable_code`),
    aCode: idx(`${n}_variable_attribute_code`),
    aLabel: idx(`${n}_variable_attribute_label`),
  }));
  const vI = { code: idx("value_variable_code"), label: idx("value_variable_label"), wert: idx("value"), einheit: idx("value_unit"), q: idx("value_q") };
  // Breitformat: Wertspalten "<CODE>__<Bezeichnung>__<Einheit>" (ggf. mit _q-Spalte dahinter)
  const breit = vI.wert < 0
    ? k.flatMap((x, i) => {
        const m = /^([A-Z0-9_]+?)__(.+?)(?:__(.*))?$/.exec(x);
        return m && !x.endsWith("__q") ? [{ i, code: m[1]!, bezeichnung: m[2]!.replace(/_/g, " "), einheit: (m[3] ?? "").replace(/_/g, " ") }] : [];
      })
    : [];
  const zelle = (z: readonly string[], i: number) => (i >= 0 ? (z[i] ?? "").trim() : "");
  return daten.flatMap((z) => {
    const merkmale = vars.map((v) => ({ code: zelle(z, v.code), a: zelle(z, v.aCode), l: zelle(z, v.aLabel) }));
    const reg = merkmale.filter((m) => (REGIONALE_MERKMALE as readonly string[]).includes(m.code)).at(-1);
    const kategorie = merkmale.filter((m) => m !== reg && m.code).map((m) => `${m.code}=${m.a}`).join("|");
    const basis = { zeit: zelle(z, zeitI), ebene: reg?.code ?? "", region: reg?.a ?? "", name: reg?.l ?? "", kategorie };
    if (vI.wert >= 0)
      return [{ ...basis, merkmal: zelle(z, vI.code), bezeichnung: zelle(z, vI.label), einheit: zelle(z, vI.einheit), wert: zelle(z, vI.wert), q: zelle(z, vI.q) }];
    return breit.map((b) => ({ ...basis, merkmal: b.code, bezeichnung: b.bezeichnung, einheit: b.einheit, wert: zelle(z, b.i), q: zelle(z, idx(`${k[b.i]}__q`)) }));
  });
};

const SPALTEN = ["zeit", "ebene", "region", "name", "kategorie", "merkmal", "bezeichnung", "einheit", "wert", "q"] as const;
const sauber = (s: string) => s.replace(/[\t\r\n]+/g, " ").trim();

/** Ablage in Git: sortiert, damit Diffs zwischen Abrufen ruhig bleiben. */
export const werteTsv = (werte: readonly Wert[]): string => {
  const schl = (w: Wert) => [w.zeit, w.ebene, w.region, w.kategorie, w.merkmal].join("\u0000");
  const sortiert = [...werte].sort((a, b) => (schl(a) < schl(b) ? -1 : schl(a) > schl(b) ? 1 : 0));
  return [SPALTEN.join("\t"), ...sortiert.map((w) => SPALTEN.map((s) => sauber(w[s])).join("\t"))].join("\n") + "\n";
};

export const werteAusTsv = (text: string): Wert[] => {
  const [kopf = "", ...zeilen] = text.replace(/\r/g, "").split("\n").filter((z) => z !== "");
  const k = kopf.split("\t");
  return zeilen.map((z) => {
    const f = z.split("\t");
    return Object.fromEntries(SPALTEN.map((s) => [s, f[k.indexOf(s)] ?? ""])) as unknown as Wert;
  });
};

/** Jahr aus "2025", "31.12.2025" oder "2025-12-31". */
export const jahrAus = (zeit: string): number | null => {
  const m = /(\d{4})/.exec(zeit);
  return m ? Number(m[1]) : null;
};

/** Regionalschlüssel -> AGS (8 Stellen bei Gemeinden; 12-stellige ARS werden auf Land+Kreis+Gemeinde gekürzt). */
export const agsAusSchluessel = (ebene: string, region: string): string | null => {
  const r = region.replace(/\s/g, "");
  if (ebene !== "GEMEIN") return r || null;
  if (/^\d{8}$/.test(r)) return r;
  if (/^\d{12}$/.test(r)) return r.slice(0, 5) + r.slice(9);
  return null;
};
