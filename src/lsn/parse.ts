/** Reine Parser für die Seiten von LSN-Online. */

const entities = (s: string): string =>
  s
    .replace(/&nbsp;?/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&([a-z])uml;/gi, (_, c: string) => ({ a: "ä", o: "ö", u: "ü", A: "Ä", O: "Ö", U: "Ü" })[c] ?? c)
    .replace(/&szlig;/g, "ß");

const text = (html: string): string => entities(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

export interface Tabelle {
  readonly code: string;
  readonly titel: string;
}

/** Alle Tabellen aus dem Themenbaum (open_params('K9200002','Titel …')). */
export const katalogAus = (html: string): Tabelle[] => {
  const map = new Map<string, string>();
  for (const m of html.matchAll(/open_params\('([A-Z]\d{7})','([^']*)'/g)) {
    if (!map.has(m[1]!)) map.set(m[1]!, text(m[2]!));
  }
  return [...map].map(([code, titel]) => ({ code, titel })).sort((a, b) => a.code.localeCompare(b.code));
};

export interface Eingabe {
  readonly typ: string;
  readonly name: string;
  readonly wert: string;
  readonly gewaehlt: boolean;
}

const attr = (tag: string, name: string): string | undefined => {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3]) : undefined;
};

export interface Parameterseite {
  readonly eingaben: readonly Eingabe[];
  /** Höchste wählbare Regionalebene (neuEbene(n)). */
  readonly tiefsteEbene: number;
  /** Auswahlfelder mit ihren Optionen (für spätere Varianten). */
  readonly auswahl: ReadonlyArray<{ name: string; optionen: string[]; gewaehlt: string | undefined }>;
}

export const parameterseiteAus = (html: string): Parameterseite => {
  const form = /<form[^>]*name=formweiter[\s\S]*?<\/form>/i.exec(html)?.[0] ?? html;
  const eingaben = [...form.matchAll(/<input\b[^>]*>/gi)].flatMap((m) => {
    const tag = m[0];
    const name = attr(tag, "name");
    if (!name) return [];
    const typ = (attr(tag, "type") ?? "text").toLowerCase();
    return [{ typ, name, wert: attr(tag, "value") ?? "", gewaehlt: /\bchecked\b/i.test(tag) }];
  });
  const auswahl = [...form.matchAll(/<select\b[^>]*>([\s\S]*?)<\/select>/gi)].map((m) => {
    const name = attr(m[0], "name") ?? "";
    const opts = [...m[1]!.matchAll(/<option\b([^>]*)>/gi)];
    return {
      name,
      optionen: opts.map((o) => attr(o[0], "value") ?? ""),
      gewaehlt: opts.find((o) => /\bselected\b/i.test(o[1]!)) ? attr(opts.find((o) => /\bselected\b/i.test(o[1]!))![0], "value") : (opts[0] ? attr(opts[0][0], "value") : undefined),
    };
  });
  const ebenen = [...html.matchAll(/neuEbene\((\d+)\)/g)].map((m) => Number(m[1]));
  return { eingaben, tiefsteEbene: ebenen.length ? Math.max(...ebenen) : 0, auswahl };
};

/** Zeitpunkte (ZEIT-Werte) der Parameterseite, neueste zuerst. */
export const zeitenAus = (p: Parameterseite): string[] => [...new Set(p.eingaben.filter((e) => e.name === "ZEIT").map((e) => e.wert))];

/**
 * Formular für einen Abruf: alle Regionen der Ebene, genau ein Zeitpunkt,
 * sonst die Voreinstellungen der Seite.
 */
export const formularFuer = (p: Parameterseite, zeit: string): URLSearchParams => {
  const f = new URLSearchParams();
  for (const e of p.eingaben) {
    if (e.name === "ZEIT") continue;
    if (e.name === "UG") f.append("UG", e.wert);
    else if (e.typ === "radio" || e.typ === "checkbox") {
      if (e.gewaehlt) f.append(e.name, e.wert);
    } else if (e.typ !== "submit" && e.typ !== "button") f.append(e.name, e.wert);
  }
  for (const a of p.auswahl) if (a.gewaehlt !== undefined) f.append(a.name, a.gewaehlt);
  f.append("ZEIT", zeit);
  return f;
};

/** Zielseite aus der „bitte warten“-Zwischenseite (meta refresh). */
export const weiterleitungAus = (html: string): string | null =>
  /http-equiv=["']?refresh["']?[^>]*url=['"]?([^'">]+)/i.exec(html)?.[1] ?? null;

export const downloadAus = (html: string): string | null => /id=["']?tab_download["']?[^>]*href=["']([^"']+)/i.exec(html)?.[1] ?? null;

export interface Ergebniszeile {
  readonly region: string;
  readonly name: string;
  /**
   * Nur bei Tabellen, die je Region mehrere Zeilen haben (Kopfzeile „0 Niedersachsen“, darunter
   * Kategorien wie „Europa“, „20 - 25“): Zeilenbeschriftung wie veröffentlicht; kommt sie in der Region
   * zweimal vor, mit den übergeordneten Zeilen davor („Afrika – Sonstige“).
   */
  readonly kategorie?: string;
  readonly werte: readonly string[];
}

/** Führende Leerzeichen (&nbsp;) einer Zelle: zeigt die Gliederungstiefe der Kategorie. */
const einrueckung = (html: string): number => (/^(?:\s|&nbsp;?)*/.exec(html.replace(/<[^>]*>/g, ""))?.[0].match(/&nbsp;?/g)?.length ?? 0);

/** Bindewörter, die nur eine Unterliste einleiten („darunter“, „davon“). */
const istUeberleitung = (t: string): boolean => t === "" || /^(darunter|davon|und zwar|dar\.)\s*:?$/i.test(t);

export interface Ergebnistabelle {
  readonly titel: readonly string[];
  readonly kopf: readonly (readonly string[])[];
  readonly spalten: number;
  readonly zeilen: ReadonlyArray<Ergebniszeile>;
  readonly fussnoten: readonly string[];
}

/** Liest die Ergebnistabelle (DABANK-HTML) in Kopf und Zeilen. */
export const ergebnisAus = (html: string): Ergebnistabelle => {
  const zeilenHtml = html.replace(/\r/g, "").split(/<tr\b/i).slice(1);
  const zellen = zeilenHtml.map((z) =>
    [...z.matchAll(/<t([dh])\b([^>]*)>([\s\S]*?)<\/t[dh]>/gi)].map((c) => ({ th: c[1]!.toLowerCase() === "h", attr: c[2]!, roh: c[3]!, text: text(c[3]!) })),
  );
  const nummernIndex = zellen.findIndex((z) => z.length > 1 && z.every((c, i) => c.text === String(i + 1)));
  const spalten = nummernIndex >= 0 ? zellen[nummernIndex]!.length : 0;
  const kopf = (nummernIndex >= 0 ? zellen.slice(0, nummernIndex) : []).map((z) => z.map((c) => c.text)).filter((z) => z.some((t) => t));
  const daten = (nummernIndex >= 0 ? zellen.slice(nummernIndex + 1) : zellen).filter((z) => z.length >= 1 && !z[0]!.th);
  // Zwei Formen: (a) je Zeile „<Schlüssel> <Name>“ und Werte; (b) eine Kopfzeile je Region
  // (eine Zelle mit COLSPAN) und darunter Kategoriezeilen mit Werten.
  const zeilen: Ergebniszeile[] = [];
  let region: { region: string; name: string } | null = null;
  let pfad: { tiefe: number; name: string }[] = [];
  let vergeben = new Set<string>();
  for (const z of daten) {
    const erste = z[0]!.text;
    const m = /^(\d+)\s+(.*)$/.exec(erste);
    if (z.length === 1) {
      if (m && /colspan/i.test(z[0]!.attr)) {
        region = { region: m[1]!, name: m[2]!.trim() };
        pfad = [];
        vergeben = new Set();
      }
      continue;
    }
    // Innerhalb eines Regionsblocks ist jede Zeile eine Kategorie, auch wenn sie mit Ziffern beginnt („20 - 25“).
    if (!region) {
      if (m) zeilen.push({ region: m[1]!, name: m[2]!.trim(), werte: z.slice(1).map((c) => c.text) });
      continue;
    }
    if (istUeberleitung(erste)) continue;
    const tiefe = einrueckung(z[0]!.roh);
    pfad = [...pfad.filter((p) => p.tiefe < tiefe), { tiefe, name: erste }];
    // Die Einrückung ist bei LSN nicht streng hierarchisch; der Pfad dient nur zur Unterscheidung gleichnamiger Kategorien.
    const kategorie = vergeben.has(erste) ? pfad.map((p) => p.name).join(" – ") : erste;
    vergeben.add(kategorie);
    zeilen.push({ ...region, kategorie, werte: z.slice(1).map((c) => c.text) });
  }
  const ohneSkript = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, "");
  const vorErsterZeile = text(ohneSkript.split(/<tr\b/i)[0] ?? "");
  const ab = vorErsterZeile.indexOf("LSN-Online: Tabelle");
  const titel = [(ab >= 0 ? vorErsterZeile.slice(ab) : vorErsterZeile.slice(-400)).trim()].filter(Boolean);
  const nach = html.split(/<\/table>/i).slice(-1)[0] ?? "";
  const fussnoten = text(nach.replace(/<script[\s\S]*?<\/script>/gi, "")).split(/(?=\d\)\s)/).map((s) => s.trim()).filter(Boolean);
  return { titel, kopf, spalten, zeilen, fussnoten };
};

/** "5,30" -> 5.3; "-", ".", "x" usw. -> null (Zeichen bleiben im Rohwert erhalten). */
export const zahl = (s: string): number | null => {
  const t = s.replace(/\s/g, "").replace(/\./g, "").replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
};

/** LSN-Regionalschlüssel (z. B. "254026") -> AGS ("03254026"); kürzere Schlüssel sind Kreise, Regionen, Land. */
export const agsAus = (region: string): string | null => (region.length === 6 ? `03${region}` : null);

export interface Spalte {
  /** z. B. "Hebesätze – Grundsteuer – B" */
  readonly name: string;
  /** z. B. "%" oder "Euro je Einw.", sonst null */
  readonly einheit: string | null;
  /** Fußnotenzeichen, z. B. ["1"] */
  readonly fussnoten: readonly string[];
}

/** Zelltext mit Zeilenumbrüchen: Silbentrennung am Zeilenende auflösen ("Ge-<br>werbe-<br>steuer" -> "Gewerbesteuer"). */
const kopfText = (html: string): string => {
  const zeilen = html.split(/<br\s*\/?>/i).map((z) => text(z)).filter(Boolean);
  return zeilen.reduce((acc, z) => (acc === "" ? z : /[a-zäöüß]-$/.test(acc) && /^[a-zäöüß]/.test(z) ? acc.slice(0, -1) + z : `${acc} ${z}`), "");
};

const zerlege = (roh: string): Spalte => {
  const fussnoten = [...roh.matchAll(/(?:^|\s)(\d)\)(?=\s|$)/g)].map((m) => m[1]!);
  const ohneFn = roh.replace(/(?:^|\s)\d\)(?=\s|$)/g, " ");
  const einheiten = [...ohneFn.matchAll(/\(([^)]+)\)/g)].map((m) => m[1]!.trim());
  const name = ohneFn.replace(/\s*\([^)]*\)/g, "").replace(/\s+/g, " ").replace(/\s*–\s*$/, "").trim();
  return { name, einheit: einheiten.at(-1) ?? null, fussnoten };
};

/**
 * Spaltennamen der Werte aus dem Tabellenkopf (mit ROWSPAN/COLSPAN), ohne die erste Spalte (Region).
 * Übereinanderliegende Kopfzellen werden mit " – " verbunden.
 */
export const spaltenAus = (html: string): Spalte[] => {
  const zeilen = html.replace(/\r/g, "").split(/<tr\b/i).slice(1);
  const kopfZeilen: { html: string; rs: number; cs: number }[][] = [];
  for (const z of zeilen) {
    const zellen = [...z.matchAll(/<th\b([^>]*)>([\s\S]*?)<\/th>/gi)].map((c) => ({
      html: c[2]!,
      rs: Number(/rowspan\s*=\s*["']?(\d+)/i.exec(c[1]!)?.[1] ?? 1),
      cs: Number(/colspan\s*=\s*["']?(\d+)/i.exec(c[1]!)?.[1] ?? 1),
    }));
    if (zellen.length === 0) {
      if (kopfZeilen.length > 0) break;
      continue;
    }
    if (zellen.every((c, i) => text(c.html) === String(i + 1))) break; // Nummernzeile beendet den Kopf
    kopfZeilen.push(zellen);
  }
  // Raster füllen
  const raster: string[][] = [];
  kopfZeilen.forEach((zellen, r) => {
    raster[r] ??= [];
    let c = 0;
    for (const z of zellen) {
      while (raster[r]![c] !== undefined) c++;
      for (let dr = 0; dr < z.rs; dr++)
        for (let dc = 0; dc < z.cs; dc++) {
          raster[r + dr] ??= [];
          raster[r + dr]![c + dc] = kopfText(z.html);
        }
      c += z.cs;
    }
  });
  const breite = Math.max(0, ...raster.map((r) => r.length));
  return Array.from({ length: Math.max(0, breite - 1) }, (_, i) => {
    const teile = raster.map((r) => r[i + 1] ?? "").filter(Boolean);
    const eindeutig = teile.filter((t, j) => t !== teile[j - 1]);
    return zerlege(eindeutig.join(" – "));
  });
};
