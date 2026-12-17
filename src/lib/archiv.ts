import { mkdir, writeFile, access, mkdtemp, readFile, rm } from "node:fs/promises";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { dirname, join } from "node:path";
import { sha256 } from "./hash.ts";
import type { Dokument } from "./typen.ts";

const endung = (mime: string): string =>
  mime.includes("pdf") ? "pdf" : mime.includes("csv") ? "csv" : mime.includes("html") ? "html" : "bin";

/** Inhaltsadressierter Pfad: archiv/ab/abcdef….pdf */
export const archivpfad = (hash: string, mime: string): string =>
  join("archiv", hash.slice(0, 2), `${hash}.${endung(mime)}`);

const existiert = (p: string) => access(p).then(() => true, () => false);

/** Legt die Bytes ab (idempotent) und gibt die Dokument-Metadaten zurück. */
export const archivieren = async (
  wurzel: string,
  url: string,
  daten: Uint8Array,
  mime: string,
  abgerufen: Date = new Date(),
): Promise<Dokument> => {
  const hash = sha256(daten);
  const pfad = archivpfad(hash, mime);
  const absolut = join(wurzel, pfad);
  if (!(await existiert(absolut))) {
    await mkdir(dirname(absolut), { recursive: true });
    await writeFile(absolut, daten);
  }
  return { url, abgerufen: abgerufen.toISOString(), sha256: hash, mime, bytes: daten.byteLength, archivpfad: pfad };
};

const exec = promisify(execFile);

/** Ab dieser Größe wird nur ein Seitenauszug archiviert. */
export const AUSZUG_AB_BYTES = 3 * 1024 * 1024;

const auszugErstellen = async (daten: Uint8Array, seiten: readonly number[]): Promise<Uint8Array> => {
  const dir = await mkdtemp(join(tmpdir(), "auszug-"));
  try {
    await writeFile(join(dir, "o.pdf"), daten);
    const teile: string[] = [];
    for (const s of seiten) {
      const t = join(dir, `s${s}.pdf`);
      await exec("pdfseparate", ["-f", String(s), "-l", String(s), join(dir, "o.pdf"), t]);
      teile.push(t);
    }
    const ziel = join(dir, "a.pdf");
    if (teile.length === 1) return new Uint8Array(await readFile(teile[0]!));
    await exec("pdfunite", [...teile, ziel]);
    return new Uint8Array(await readFile(ziel));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

/** Archiviert ein PDF; große Dateien nur als Auszug der angegebenen Seiten. */
export const archivierePdf = async (
  wurzel: string,
  url: string,
  daten: Uint8Array,
  seiten: readonly number[],
  abgerufen: Date,
): Promise<Dokument> => {
  if (daten.byteLength <= AUSZUG_AB_BYTES || seiten.length === 0) return archivieren(wurzel, url, daten, "application/pdf", abgerufen);
  const sortiert = [...new Set(seiten)].sort((a, b) => a - b);
  const auszug = await auszugErstellen(daten, sortiert);
  const a = await archivieren(wurzel, url, auszug, "application/pdf", abgerufen);
  return { ...a, sha256: sha256(daten), bytes: daten.byteLength, auszug: { seiten: sortiert, sha256: a.sha256 } };
};
