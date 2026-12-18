/**
 * Abzug von LSN-Online (Landesamt für Statistik Niedersachsen).
 *
 *   pnpm lsn katalog                         Tabellenverzeichnis nach data/lsn/katalog.tsv
 *   pnpm lsn abruf --tabelle K9200002        eine oder mehrere Tabellen (Komma-getrennt)
 *   pnpm lsn abruf --alle                    alle Tabellen des Katalogs (dauert Tage)
 *   pnpm lsn neu-einlesen [--tabelle CODE]   TSV aus den archivierten Rohantworten neu erzeugen (ohne Netz),
 *                                            z. B. nach einer Verbesserung des Parsers
 *   Optionen: --parallel 6 (Sitzungen gleichzeitig, je eine Tabelle), --pause 500 (ms zwischen
 *   Anfragen je Sitzung), --max-zeiten 5 (nur die neuesten n)
 *   Lasttest 18.12.2026: bis 8 parallele Sitzungen ohne Fehler und ohne längere Antwortzeiten,
 *   ab 16 steigen die Antwortzeiten deutlich. Kein Rate-Limit beobachtet.
 *
 * Ablage als Text in Git (src/lsn/tsv.ts): data/lsn/<CODE>/<ZEIT>.tsv und meta.json.
 * Fortsetzbar: Bereits abgerufene Tabelle/Zeitpunkt-Paare werden übersprungen.
 * Jede Rohantwort wird gzip-komprimiert mit SHA-256 im Git-Archiv abgelegt.
 */
import { access, mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { sha256 } from "../lib/hash.ts";
import { dekodiere, neueSitzung, type Sitzung } from "../lsn/sitzung.ts";
import {
  downloadAus,
  ergebnisAus,
  spaltenAus,
  formularFuer,
  katalogAus,
  parameterseiteAus,
  weiterleitungAus,
  zeitenAus,
  type Tabelle,
} from "../lsn/parse.ts";
import { ergebnisTsv, katalogAusTsv, katalogTsv, metaMit, type Tabellenmeta } from "../lsn/tsv.ts";
import { readFile } from "node:fs/promises";
import { DATEN, WURZEL, argument, leseJson, schalter, schreibeJson } from "./pfade.ts";

const LSN = join(DATEN, "lsn");

const pause = Number(argument("pause") ?? "500");
const parallel = Number(argument("parallel") ?? "6");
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
  await mkdir(LSN, { recursive: true });
  await writeFile(join(LSN, "katalog.tsv"), katalogTsv(tabellen));
  console.log(`${tabellen.length} Tabellen im Katalog (Rohantwort ${quelle.archivpfad})`);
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
  const ziel = join(LSN, t.code);
  const metaPfad = join(ziel, "meta.json");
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
    const schluessel = zeit ? zeitSchluessel(zeit) : "ohne";
    const datei = join(ziel, `${schluessel}.tsv`);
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
    const excel = downloadAus(a.text);
    await mkdir(ziel, { recursive: true });
    await writeFile(datei, ergebnisTsv(e));
    const alt = (await existiert(metaPfad)) ? await leseJson<Tabellenmeta>(metaPfad) : null;
    await schreibeJson(metaPfad, metaMit(alt, t, schluessel, {
      abgerufen: quelle.abgerufen,
      url: quelle.url,
      sha256: quelle.sha256,
      archivpfad: quelle.archivpfad,
      excel: excel ? new URL(excel, a.url).toString() : null,
      ebene,
      tabellentitel: e.titel,
      kopf: e.kopf,
      spalten: spaltenAus(a.text),
      fussnoten: e.fussnoten,
      auswahl: seite.auswahl,
    }));
    neu++;
    console.log(`  ${t.code} ${schluessel}: ${e.zeilen.length} Zeilen`);
  }
  return neu;
};

const befehl = process.argv[2];
if (befehl === "katalog") {
  await katalog(await neueSitzung(pause));
} else if (befehl === "abruf") {
  const s = await neueSitzung(pause);
  const katPfad = join(LSN, "katalog.tsv");
  const kat = (await existiert(katPfad)) ? katalogAusTsv(await readFile(katPfad, "utf8")) : await katalog(s);
  const wahl = argument("tabelle")?.split(",");
  const liste = schalter("alle") ? kat : kat.filter((t) => wahl?.includes(t.code));
  if (liste.length === 0) throw new Error("Keine Tabelle gewählt (--tabelle CODE oder --alle)");
  const sitzungen = [s, ...(await Promise.all(Array.from({ length: Math.max(0, parallel - 1) }, () => neueSitzung(pause))))];
  let naechste = 0;
  await Promise.all(
    sitzungen.map(async (sitzung) => {
      while (naechste < liste.length) {
        const i = naechste++;
        const t = liste[i]!;
        console.log(`[${i + 1}/${liste.length}] ${t.code} ${t.titel}`);
        try {
          await abrufTabelle(sitzung, t);
        } catch (e) {
          console.error(`  ${t.code} Fehler: ${(e as Error).message}`);
        }
      }
    }),
  );
} else if (befehl === "neu-einlesen") {
  const { readdir } = await import("node:fs/promises");
  const wahl = argument("tabelle")?.split(",");
  const codes = (await readdir(LSN, { withFileTypes: true })).filter((d) => d.isDirectory() && (!wahl || wahl.includes(d.name))).map((d) => d.name).sort();
  let geaendert = 0;
  let leer = 0;
  for (const code of codes) {
    const metaPfad = join(LSN, code, "meta.json");
    if (!(await existiert(metaPfad))) continue;
    const meta = await leseJson<Tabellenmeta>(metaPfad);
    for (const [zeit, m] of Object.entries(meta.abrufe)) {
      const datei = join(LSN, code, `${zeit}.tsv`);
      const html = dekodiere(gunzipSync(await readFile(join(WURZEL, m.archivpfad))), "");
      const neu = ergebnisTsv(ergebnisAus(html));
      const alt = (await existiert(datei)) ? await readFile(datei, "utf8") : "";
      if (neu.split("\n").length <= 2) leer++;
      if (neu !== alt) {
        await writeFile(datei, neu);
        geaendert++;
        console.log(`  ${code} ${zeit}: ${alt.split("\n").length - 2} -> ${neu.split("\n").length - 2} Zeilen`);
      }
    }
  }
  console.log(`${geaendert} Dateien neu geschrieben, ${leer} weiterhin ohne Zeilen`);
} else {
  console.log("Befehle: katalog | abruf --tabelle CODE[,CODE] | abruf --alle | neu-einlesen [--tabelle CODE]");
}
