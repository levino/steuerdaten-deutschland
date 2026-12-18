/**
 * Tabellen aus GENESIS-Datenbanken abrufen: Regionaldatenbank (regionalstatistik.de) und Destatis.
 *
 *   pnpm genesis logincheck [--db regionalstatistik|destatis]
 *   pnpm genesis abruf --tabelle 71231-01-03-5 [--db regionalstatistik] [--von 1990] [--bis 2025]
 *     [--schluessel "03254*,03255*"]   nur diese Regionen (regionalkey, mit *), je Schlüssel eine Anfrage
 *     [--land 03]                       je Landkreis eine Anfrage (Kreise aus LSN K9200002; der Server lehnt
 *                                       schon ein ganzes Land als „zu groß für den Dialog“ ab)
 *     [--regionalvariable GEMEIN] [--parallel 4]
 *   pnpm genesis neu-einlesen [--db …] [--tabelle …]   TSV aus dem Archiv neu erzeugen (ohne Netz)
 *
 * Zugang (Header username/password, nie als Authorization):
 *   Regionaldatenbank: eigenes Konto, REGIONALSTATISTIK_USER und REGIONALSTATISTIK_PASSWORT (Tokens gehen dort nicht).
 *   Destatis: GENESIS_TOKEN (als Benutzername, Passwort leer) oder GENESIS_USER/GENESIS_PASSWORT.
 *   Ohne Variablen werden keine Header gesetzt, dann kann ein Proxy sie einfügen (Network Secrets).
 * Der vorgeschaltete Filter der Regionaldatenbank lehnt viele Browser-User-Agents ab; deshalb "Mozilla/5.0".
 *
 * Ablage: data/genesis/<db>/<TABELLE>/werte.tsv (Langformat, src/genesis/ffcsv.ts) und meta.json (Quelle),
 * Rohantwort (ZIP wie geliefert) in archiv/genesis/ mit SHA-256.
 */
import { mkdir, readFile, readdir, writeFile, access } from "node:fs/promises";
import { dirname, join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { sha256 } from "../lib/hash.ts";
import { entpacke, istZip } from "../genesis/zip.ts";
import { mitLimit } from "../lib/netz.ts";
import { BASIS, antwortart, tablefileFormular, werteAusFfcsv, werteTsv, zugangAus, type Datenbank } from "../genesis/ffcsv.ts";
import { DATEN, WURZEL, argument, leseJson, schreibeJson } from "./pfade.ts";

const db = (argument("db") ?? "regionalstatistik") as Datenbank;
if (!(db in BASIS)) throw new Error(`--db muss regionalstatistik oder destatis sein, nicht ${db}`);
const ZIEL = join(DATEN, "genesis", db);

export interface GenesisQuelle {
  readonly abgerufen: string;
  readonly url: string;
  readonly formular: Record<string, string>;
  readonly sha256: string;
  readonly bytes: number;
  readonly archivpfad: string;
  readonly kodierung: "zip" | "gzip";
}

export interface GenesisMeta {
  readonly datenbank: Datenbank;
  readonly tabelle: string;
  /** Eine Anfrage je Regionalschlüssel; zusammen ergeben sie werte.tsv */
  readonly quellen: readonly GenesisQuelle[];
  readonly werte: number;
}

const kopfzeilen = (): Record<string, string> => {
  const z = zugangAus(db, process.env);
  return {
    "user-agent": "Mozilla/5.0",
    "content-type": "application/x-www-form-urlencoded",
    ...(z ? { username: z.username, password: z.password } : {}),
  };
};

const post = async (pfad: string, formular: Record<string, string>) => {
  const url = `${BASIS[db]}${pfad}`;
  const res = await fetch(url, { method: "POST", headers: kopfzeilen(), body: new URLSearchParams(formular), signal: AbortSignal.timeout(600_000) });
  return { url, status: res.status, bytes: new Uint8Array(await res.arrayBuffer()) };
};

const existiert = (p: string) => access(p).then(() => true, () => false);

const logincheck = async () => {
  const a = await post("/helloworld/logincheck", { language: "de" });
  const j = JSON.parse(new TextDecoder().decode(a.bytes)) as { Status: string; Username: string };
  console.log(`${db}: ${j.Username} – ${j.Status}`);
  if (j.Username === "GAST") {
    console.error("Nur Gastzugang: Zugangsdaten kamen nicht an (Variablen oder Network Secret prüfen).");
    process.exitCode = 1;
  }
};

/** Rohantwort -> CSV-Text (tablefile liefert immer ZIP mit einer Datei). */
const csvAus = (bytes: Uint8Array): string =>
  new TextDecoder("utf-8").decode(istZip(bytes) ? entpacke(bytes)[0]!.daten : bytes);

const schreibe = async (tabelle: string, csvs: readonly string[], quellen: readonly GenesisQuelle[]) => {
  const werte = csvs.flatMap(werteAusFfcsv);
  if (werte.length === 0) throw new Error(`${tabelle}: keine Werte im ffcsv erkannt (Kopf: ${csvs[0]?.split("\n")[0]})`);
  await mkdir(join(ZIEL, tabelle), { recursive: true });
  await writeFile(join(ZIEL, tabelle, "werte.tsv"), werteTsv(werte));
  const meta: GenesisMeta = { datenbank: db, tabelle, quellen: [...quellen].sort((x, y) => (x.formular.regionalkey ?? "").localeCompare(y.formular.regionalkey ?? "")), werte: werte.length };
  await schreibeJson(join(ZIEL, tabelle, "meta.json"), meta);
  console.log(`${tabelle}: ${werte.length} Werte aus ${quellen.length} Anfrage(n)`);
};

const kreiseAusLsn = async (land: string): Promise<string[]> => {
  if (land !== "03") throw new Error("--land: bisher nur 03 (Niedersachsen, Kreise aus LSN)");
  const dir = join(DATEN, "lsn", "K9200002");
  const datei = (await readdir(dir)).filter((f) => f.endsWith(".tsv")).sort().at(-1)!;
  const zeilen = (await readFile(join(dir, datei), "utf8")).split("\n").slice(1);
  return [...new Set(zeilen.map((z) => z.split("\t")[0]!).filter((r) => /^\d{3}$/.test(r)).map((r) => `03${r}*`))].sort();
};

const holeEine = async (tabelle: string, formular: Record<string, string>): Promise<{ csv: string; quelle: GenesisQuelle }> => {
  for (let versuch = 1; ; versuch++) {
    const abgerufen = new Date();
    const t0 = Date.now();
    const a = await post("/data/tablefile", formular);
    const text = istZip(a.bytes) ? "" : new TextDecoder().decode(a.bytes);
    const art = istZip(a.bytes) ? ({ art: "csv" } as const) : antwortart(text);
    const dauer = ((Date.now() - t0) / 1000).toFixed(0);
    if (a.status === 200 && art.art === "csv") {
      const hash = sha256(a.bytes);
      const zip = istZip(a.bytes);
      const archivpfad = join("archiv", "genesis", hash.slice(0, 2), `${hash}.${zip ? "zip" : "csv.gz"}`);
      if (!(await existiert(join(WURZEL, archivpfad)))) {
        await mkdir(dirname(join(WURZEL, archivpfad)), { recursive: true });
        await writeFile(join(WURZEL, archivpfad), zip ? a.bytes : gzipSync(a.bytes, { level: 9 }));
      }
      console.log(`  ${formular.regionalkey ?? "alle"}: ${a.bytes.byteLength} B in ${dauer} s`);
      return { csv: csvAus(a.bytes), quelle: { abgerufen: abgerufen.toISOString(), url: a.url, formular, sha256: hash, bytes: a.bytes.byteLength, archivpfad, kodierung: zip ? "zip" : "gzip" } };
    }
    const grund = art.art === "fehler" ? `Code ${art.code}: ${art.text}` : text.slice(0, 200);
    if (versuch >= 3 || (art.art === "fehler" && art.code === 98)) throw new Error(`${tabelle} ${formular.regionalkey ?? ""}: HTTP ${a.status}, ${grund}`);
    console.warn(`  ${formular.regionalkey ?? "alle"}: HTTP ${a.status} nach ${dauer} s (${grund}), neuer Versuch`);
  }
};

const abruf = async (tabelle: string) => {
  const basis = tablefileFormular(tabelle, { von: argument("von"), bis: argument("bis") });
  const land = argument("land");
  const schluessel = land ? await kreiseAusLsn(land) : (argument("schluessel")?.split(",").map((x) => x.trim()) ?? []);
  const rv = argument("regionalvariable") ?? "GEMEIN";
  const formulare = schluessel.length ? schluessel.map((k) => ({ ...basis, regionalvariable: rv, regionalkey: k })) : [basis];
  const ergebnisse = await mitLimit(formulare, Number(argument("parallel") ?? "4"), (f) => holeEine(tabelle, f));
  await schreibe(tabelle, ergebnisse.map((e) => e.csv), ergebnisse.map((e) => e.quelle));
};

const neuEinlesen = async (nur?: string) => {
  const tabellen = nur ? [nur] : (await readdir(ZIEL, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  for (const t of tabellen) {
    const m = await leseJson<GenesisMeta>(join(ZIEL, t, "meta.json"));
    const csvs = await Promise.all(m.quellen.map(async (q) => {
      const roh = new Uint8Array(await readFile(join(WURZEL, q.archivpfad)));
      return csvAus(q.kodierung === "gzip" ? new Uint8Array(gunzipSync(roh)) : roh);
    }));
    await schreibe(t, csvs, m.quellen);
  }
};

const befehl = process.argv[2];
if (befehl === "logincheck") await logincheck();
else if (befehl === "abruf") {
  const t = argument("tabelle");
  if (!t) throw new Error("--tabelle fehlt");
  for (const code of t.split(",")) await abruf(code.trim());
} else if (befehl === "neu-einlesen") await neuEinlesen(argument("tabelle"));
else console.log("pnpm genesis logincheck | abruf --tabelle CODE | neu-einlesen   [--db regionalstatistik|destatis]");
