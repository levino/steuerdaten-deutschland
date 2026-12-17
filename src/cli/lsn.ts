/**
 * Abzug von LSN-Online (Landesamt für Statistik Niedersachsen).
 *
 *   pnpm lsn katalog                         Tabellenverzeichnis in die Datenbank (Tabelle katalog)
 *   pnpm lsn abruf --tabelle K9200002        eine oder mehrere Tabellen (Komma-getrennt)
 *   pnpm lsn abruf --alle                    alle Tabellen des Katalogs (dauert Tage)
 *   pnpm lsn commit                          neue Daten in der Datenbank committen
 *   Optionen: --pause 3000 (ms zwischen Anfragen), --max-zeiten 5 (nur die neuesten n)
 *
 * Die Daten landen in einer Dolt-Datenbank (src/lsn/dolt.ts, docs/DOLT.md).
 * Fortsetzbar: Bereits abgerufene Tabelle/Zeitpunkt-Paare werden übersprungen.
 * Jede Rohantwort wird gzip-komprimiert mit SHA-256 im Git-Archiv abgelegt.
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
import { oeffneDolt, type Dolt } from "../lsn/dolt.ts";
import { abrufSql, katalogSql } from "../lsn/sql.ts";
import { WURZEL, argument, schalter } from "./pfade.ts";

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

const katalog = async (s: Sitzung, db: Dolt) => {
  const a = await s.get("/statistik/html/haupt_neu.asp");
  const tabellen = katalogAus(a.text);
  const quelle = await archiviereRoh(a.url, a.bytes, new Date());
  await db.ausfuehren(katalogSql(tabellen));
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

const abrufTabelle = async (s: Sitzung, db: Dolt, t: Tabelle, erledigt: ReadonlySet<string>) => {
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
    if (erledigt.has(`${t.code}/${schluessel}`)) continue;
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
    await db.ausfuehren(abrufSql({
      tabelle: t.code,
      zeit: schluessel,
      ebene,
      auswahl: seite.auswahl,
      excel: excel ? new URL(excel, a.url).toString() : null,
      quelle,
      ergebnis: e,
    }));
    neu++;
    console.log(`  ${t.code} ${schluessel}: ${e.zeilen.length} Zeilen`);
  }
  return neu;
};

const befehl = process.argv[2];
const db = await oeffneDolt(WURZEL);
if (befehl === "commit") {
  const [z] = await db.abfrage<{ abrufe: number; tabellen: number }>("SELECT COUNT(*) AS abrufe, COUNT(DISTINCT tabelle) AS tabellen FROM abrufe");
  const ok = await db.commit(argument("m") ?? `LSN-Abzug ${new Date().toISOString().slice(0, 10)}: ${z?.abrufe ?? 0} Abrufe aus ${z?.tabellen ?? 0} Tabellen`);
  console.log(ok ? "committet" : "nichts zu committen");
} else if (befehl === "katalog") {
  await katalog(await neueSitzung(pause), db);
} else if (befehl === "abruf") {
  const s = await neueSitzung(pause);
  const imKatalog = await db.abfrage<Tabelle>("SELECT code, titel FROM katalog ORDER BY code");
  const kat = imKatalog.length > 0 ? imKatalog : await katalog(s, db);
  const wahl = argument("tabelle")?.split(",");
  const liste = schalter("alle") ? kat : kat.filter((t) => wahl?.includes(t.code));
  if (liste.length === 0) throw new Error("Keine Tabelle gewählt (--tabelle CODE oder --alle)");
  const erledigt = new Set((await db.abfrage<{ tabelle: string; zeit: string }>("SELECT tabelle, zeit FROM abrufe")).map((r) => `${r.tabelle}/${r.zeit}`));
  for (const [i, t] of liste.entries()) {
    console.log(`[${i + 1}/${liste.length}] ${t.code} ${t.titel}`);
    try {
      await abrufTabelle(s, db, t, erledigt);
    } catch (e) {
      console.error(`  Fehler: ${(e as Error).message}`);
    }
  }
} else {
  console.log("Befehle: katalog | abruf --tabelle CODE[,CODE] | abruf --alle | commit [--m Nachricht]");
}
