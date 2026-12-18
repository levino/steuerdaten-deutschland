/**
 * Tabellen aus GENESIS-Datenbanken abrufen: Regionaldatenbank (regionalstatistik.de) und Destatis.
 *
 *   pnpm genesis logincheck [--db regionalstatistik|destatis]
 *   pnpm genesis abruf --tabelle 71231-01-03-5 [--db regionalstatistik] [--von 1990] [--bis 2025]
 *   pnpm genesis neu-einlesen [--db …] [--tabelle …]   TSV aus dem Archiv neu erzeugen (ohne Netz)
 *
 * Zugang (Header username/password, nie als Authorization):
 *   Regionaldatenbank: eigenes Konto, REGIONALSTATISTIK_USER und REGIONALSTATISTIK_PASSWORT (Tokens gehen dort nicht).
 *   Destatis: GENESIS_TOKEN (als Benutzername, Passwort leer) oder GENESIS_USER/GENESIS_PASSWORT.
 *   Ohne Variablen werden keine Header gesetzt, dann kann ein Proxy sie einfügen (Network Secrets).
 * Der vorgeschaltete Filter der Regionaldatenbank lehnt viele Browser-User-Agents ab; deshalb "Mozilla/5.0".
 *
 * Ablage: data/genesis/<db>/<TABELLE>/werte.tsv (Langformat, src/genesis/ffcsv.ts) und meta.json (Quelle),
 * Rohantwort gzip-komprimiert in archiv/genesis/ mit SHA-256.
 */
import { mkdir, readFile, readdir, writeFile, access } from "node:fs/promises";
import { dirname, join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { sha256 } from "../lib/hash.ts";
import { BASIS, antwortart, tablefileFormular, werteAusFfcsv, werteTsv, zugangAus, type Datenbank } from "../genesis/ffcsv.ts";
import { DATEN, WURZEL, argument, leseJson, schreibeJson } from "./pfade.ts";

const db = (argument("db") ?? "regionalstatistik") as Datenbank;
if (!(db in BASIS)) throw new Error(`--db muss regionalstatistik oder destatis sein, nicht ${db}`);
const ZIEL = join(DATEN, "genesis", db);

export interface GenesisMeta {
  readonly datenbank: Datenbank;
  readonly tabelle: string;
  readonly abgerufen: string;
  readonly url: string;
  readonly formular: Record<string, string>;
  readonly sha256: string;
  readonly bytes: number;
  readonly archivpfad: string;
  readonly kodierung: "gzip";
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

const schreibe = async (tabelle: string, csv: string, meta: Omit<GenesisMeta, "werte">) => {
  const werte = werteAusFfcsv(csv);
  if (werte.length === 0) throw new Error(`${tabelle}: keine Werte im ffcsv erkannt (Kopf: ${csv.split("\n")[0]})`);
  await mkdir(join(ZIEL, tabelle), { recursive: true });
  await writeFile(join(ZIEL, tabelle, "werte.tsv"), werteTsv(werte));
  await schreibeJson(join(ZIEL, tabelle, "meta.json"), { ...meta, werte: werte.length });
  console.log(`${tabelle}: ${werte.length} Werte`);
};

const abruf = async (tabelle: string) => {
  const formular = tablefileFormular(tabelle, { von: argument("von"), bis: argument("bis") });
  const abgerufen = new Date();
  const a = await post("/data/tablefile", formular);
  const text = new TextDecoder("utf-8").decode(a.bytes);
  const art = antwortart(text);
  if (a.status !== 200 || art.art === "fehler")
    throw new Error(`${tabelle}: HTTP ${a.status}, ${art.art === "fehler" ? `Code ${art.code}: ${art.text}` : text.slice(0, 200)}`);
  const hash = sha256(a.bytes);
  const archivpfad = join("archiv", "genesis", hash.slice(0, 2), `${hash}.csv.gz`);
  if (!(await existiert(join(WURZEL, archivpfad)))) {
    await mkdir(dirname(join(WURZEL, archivpfad)), { recursive: true });
    await writeFile(join(WURZEL, archivpfad), gzipSync(a.bytes, { level: 9 }));
  }
  await schreibe(tabelle, text, {
    datenbank: db, tabelle, abgerufen: abgerufen.toISOString(), url: a.url, formular,
    sha256: hash, bytes: a.bytes.byteLength, archivpfad, kodierung: "gzip",
  });
};

const neuEinlesen = async (nur?: string) => {
  const tabellen = nur ? [nur] : (await readdir(ZIEL, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  for (const t of tabellen) {
    const m = await leseJson<GenesisMeta>(join(ZIEL, t, "meta.json"));
    const text = new TextDecoder().decode(gunzipSync(await readFile(join(WURZEL, m.archivpfad))));
    const { werte: _, ...rest } = m;
    await schreibe(t, text, rest);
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
