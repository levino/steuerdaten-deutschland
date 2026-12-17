/**
 * Abzug von LSN-Online (Landesamt für Statistik Niedersachsen).
 *
 *   pnpm lsn katalog                         Tabellenverzeichnis nach data/lsn/katalog.json
 *   pnpm lsn abruf --tabelle K9200002        eine oder mehrere Tabellen (Komma-getrennt)
 *   pnpm lsn abruf --alle                    alle Tabellen des Katalogs (dauert Tage)
 *   Optionen: --pause 3000 (ms zwischen Anfragen), --max-zeiten 5 (nur die neuesten n)
 *
 * Fortsetzbar: Bereits abgerufene Tabelle/Zeitpunkt-Paare werden übersprungen.
 * Jede Rohantwort wird gzip-komprimiert mit SHA-256 im Archiv abgelegt.
 */
import { access, mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { gzipSync } from "node:zlib";
import { sha256 } from "../lib/hash.ts";
import { neueSitzung, type Sitzung } from "../lsn/sitzung.ts";
import {
  downloadAus,
  ergebnisAus,
  formularFuer,
  katalogAus,
  parameterseiteAus,
  weiterleitungAus,
  zeitenAus,
  type Tabelle,
} from "../lsn/parse.ts";
import { DATEN, WURZEL, argument, leseJson, schalter, schreibeJson } from "./pfade.ts";

/** Wie schreibeJson, aber jede Tabellenzeile in einer Zeile (kleinere Dateien, lesbare Diffs). */
const schreibeTabelle = async (p: string, x: { zeilen: unknown[] } & Record<string, unknown>) => {
  const { zeilen, ...rest } = x;
  const kopf = JSON.stringify(rest, null, 2).replace(/\n}$/, "");
  const body = zeilen.map((z) => `    ${JSON.stringify(z)}`).join(",\n");
  await mkdir(dirname(p), { recursive: true });
  await writeFile(p, `${kopf},\n  "zeilen": [\n${body}\n  ]\n}\n`);
};

const LSN = join(DATEN, "lsn");
const pause = Number(argument("pause") ?? "3000");
const maxZeiten = Number(argument("max-zeiten") ?? "1000");
const existiert = (p: string) => access(p).then(() => true, () => false);

const archiviereRoh = async (url: string, bytes: Uint8Array, abgerufen: Date) => {
  const hash = sha256(bytes);
  const pfad = join("archiv", "lsn", hash.slice(0, 2), `${hash}.html.gz`);
  const abs = join(WURZEL, pfad);
  if (!(await existiert(abs))) {
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, gzipSync(bytes, { level: 9 }));
  }
  return { url, abgerufen: abgerufen.toISOString(), sha256: hash, bytes: bytes.byteLength, archivpfad: pfad, kodierung: "gzip" };
};

const katalog = async (s: Sitzung) => {
  const a = await s.get("/statistik/html/haupt_neu.asp");
  const tabellen = katalogAus(a.text);
  const quelle = await archiviereRoh(a.url, a.bytes, new Date());
  await schreibeJson(join(LSN, "katalog.json"), { quelle, tabellen });
  console.log(`${tabellen.length} Tabellen im Katalog`);
  return tabellen;
};

const zeitSchluessel = (zeit: string) => zeit.trim().split(/\s+/)[0]!;

const holeErgebnis = async (s: Sitzung, formular: URLSearchParams) => {
  let a = await s.post("/statistik/html/mustertabelle.asp", formular);
  for (let i = 0; i < 30; i++) {
    const weiter = weiterleitungAus(a.text);
    if (!weiter) break;
    a = await s.get(new URL(weiter, a.url).toString());
  }
  return a;
};

const abrufTabelle = async (s: Sitzung, t: Tabelle) => {
  const ziel = join(LSN, "tabellen", t.code);
  const start = parameterseiteAus((await s.get(`/statistik/html/param_haupt.asp?DT=${t.code}&IFR=1`)).text);
  const ebene = start.tiefsteEbene;
  const seite = ebene > 0
    ? parameterseiteAus((await s.get(`/statistik/html/param_haupt.asp?DT=${t.code}&IFR=1&LN=${ebene}&RANGE0=&RANGE1=&VAW=&TEXTSORT=`)).text)
    : start;
  const zeiten = zeitenAus(seite).slice(0, maxZeiten);
  if (zeiten.length === 0) {
    // Tabellen ohne Zeitauswahl: ein Abruf mit Voreinstellungen
    zeiten.push("");
  }
  let neu = 0;
  for (const zeit of zeiten) {
    const datei = join(ziel, `${zeit ? zeitSchluessel(zeit) : "ohne-zeit"}.json`);
    if (await existiert(datei)) continue;
    const abgerufen = new Date();
    const formular = formularFuer(seite, zeit);
    if (!zeit) formular.delete("ZEIT");
    const a = await holeErgebnis(s, formular);
    if (a.status >= 400) {
      console.error(`  ${t.code} ${zeit}: HTTP ${a.status}`);
      continue;
    }
    const e = ergebnisAus(a.text);
    const quelle = await archiviereRoh(a.url, a.bytes, abgerufen);
    await schreibeTabelle(datei, {
      tabelle: t.code,
      titel: t.titel,
      zeit: zeit ? zeitSchluessel(zeit) : null,
      ebene,
      quelle,
      excel: downloadAus(a.text) ? new URL(downloadAus(a.text)!, a.url).toString() : null,
      auswahl: seite.auswahl,
      kopf: e.kopf,
      tabellentitel: e.titel,
      spalten: e.spalten,
      fussnoten: e.fussnoten,
      // kompakt: [Regionalschlüssel, Name, Werte …] als Rohtext, wie veröffentlicht
      zeilen: e.zeilen.map((z) => [z.region, z.name, ...z.werte]),
    });
    neu++;
    console.log(`  ${t.code} ${zeit ? zeitSchluessel(zeit) : "-"}: ${e.zeilen.length} Zeilen`);
  }
  return neu;
};

const befehl = process.argv[2];
const s = await neueSitzung(pause);
if (befehl === "katalog") {
  await katalog(s);
} else if (befehl === "abruf") {
  const kat = (await existiert(join(LSN, "katalog.json")))
    ? (await leseJson<{ tabellen: Tabelle[] }>(join(LSN, "katalog.json"))).tabellen
    : await katalog(s);
  const wahl = argument("tabelle")?.split(",");
  const liste = schalter("alle") ? kat : kat.filter((t) => wahl?.includes(t.code));
  if (liste.length === 0) throw new Error("Keine Tabelle gewählt (--tabelle CODE oder --alle)");
  for (const [i, t] of liste.entries()) {
    console.log(`[${i + 1}/${liste.length}] ${t.code} ${t.titel}`);
    try {
      await abrufTabelle(s, t);
    } catch (e) {
      console.error(`  Fehler: ${(e as Error).message}`);
    }
  }
} else {
  console.log("Befehle: katalog | abruf --tabelle CODE[,CODE] | abruf --alle");
}
