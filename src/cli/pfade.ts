import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdir, readFile, writeFile } from "node:fs/promises";

export const WURZEL = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const DATEN = join(WURZEL, "data");
export const GSB = join(DATEN, "grundsteuer-b");
/** Aus der LSN-Datenbank abgeleitet (pnpm seed), nicht committet. */
export const VERGLEICHSBASIS = join(WURZEL, ".cache", "vergleichsbasis.json");

export const leseJson = async <T>(p: string): Promise<T> => JSON.parse(await readFile(p, "utf8")) as T;
export const schreibeJson = async (p: string, x: unknown): Promise<void> => {
  await mkdir(dirname(p), { recursive: true });
  await writeFile(p, `${JSON.stringify(x, null, 2)}\n`);
};

export const argument = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
export const schalter = (name: string): boolean => process.argv.includes(`--${name}`);
