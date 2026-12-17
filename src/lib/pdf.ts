import { execFile } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

/** Text eines PDFs, eine Zeichenkette je Seite (pdftotext aus poppler-utils). */
export const pdfSeiten = async (daten: Uint8Array): Promise<string[]> => {
  const dir = await mkdtemp(join(tmpdir(), "pdf-"));
  try {
    const datei = join(dir, "d.pdf");
    await writeFile(datei, daten);
    const { stdout } = await exec("pdftotext", ["-layout", "-enc", "UTF-8", datei, "-"], { maxBuffer: 64 * 1024 * 1024 });
    const seiten = stdout.split("\f");
    return seiten.at(-1)?.trim() === "" ? seiten.slice(0, -1) : seiten;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};
