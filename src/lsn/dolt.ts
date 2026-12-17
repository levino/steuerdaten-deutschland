/**
 * Zugriff auf die LSN-Datenbank (Dolt). Effekte: startet das Programm `dolt`.
 *
 * Ort der Datenbank: Umgebungsvariable LSN_DOLT, sonst `<repo>/lsn-dolt`
 * (eigenes Dolt-Repo, von Git ignoriert). Installation von Dolt: docs/DOLT.md.
 */
import { spawn } from "node:child_process";
import { access, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { SCHEMA } from "./sql.ts";

export const doltOrdner = (wurzel: string): string => process.env.LSN_DOLT ?? join(wurzel, "lsn-dolt");

const lauf = (ordner: string, args: readonly string[], eingabe?: string): Promise<string> =>
  new Promise((ok, fehler) => {
    const p = spawn(process.env.DOLT ?? "dolt", args, { cwd: ordner, stdio: ["pipe", "pipe", "pipe"] });
    const aus: Buffer[] = [];
    const err: Buffer[] = [];
    p.stdout.on("data", (d: Buffer) => aus.push(d));
    p.stderr.on("data", (d: Buffer) => err.push(d));
    p.on("error", fehler);
    p.on("close", (code) =>
      code === 0 ? ok(Buffer.concat(aus).toString("utf8")) : fehler(new Error(`dolt ${args.join(" ")}: ${Buffer.concat(err).toString("utf8").trim()}`)),
    );
    p.stdin.end(eingabe ?? "");
  });

const gitWert = (schluessel: string): Promise<string> =>
  new Promise((ok) => {
    const p = spawn("git", ["config", schluessel]);
    let s = "";
    p.stdout.on("data", (d: Buffer) => (s += d.toString()));
    p.on("close", () => ok(s.trim()));
    p.on("error", () => ok(""));
  });

export interface Dolt {
  readonly ordner: string;
  /** SQL-Skript ausführen (mehrere Anweisungen). */
  readonly ausfuehren: (sql: string) => Promise<void>;
  /** Abfrage, Ergebnis als Objekte. */
  readonly abfrage: <T>(sql: string) => Promise<T[]>;
  /** Alle Änderungen committen; false, wenn es nichts zu committen gab. */
  readonly commit: (nachricht: string) => Promise<boolean>;
}

/** Öffnet die Datenbank; legt sie samt Schema an, wenn es sie noch nicht gibt. */
export const oeffneDolt = async (wurzel: string): Promise<Dolt> => {
  const ordner = doltOrdner(wurzel);
  const vorhanden = await access(join(ordner, ".dolt")).then(() => true, () => false);
  if (!vorhanden) {
    await mkdir(ordner, { recursive: true });
    const name = (await gitWert("user.name")) || "steuerdaten-deutschland";
    const email = (await gitWert("user.email")) || "noreply@forge.levinkeller.de";
    await lauf(ordner, ["init", "--name", name, "--email", email]);
  }
  const ausfuehren = async (sql: string) => {
    await lauf(ordner, ["sql"], sql);
  };
  await ausfuehren(SCHEMA);
  return {
    ordner,
    ausfuehren,
    abfrage: async <T>(sql: string) => {
      const aus = await lauf(ordner, ["sql", "-r", "json", "-q", sql]);
      return aus.trim() ? ((JSON.parse(aus) as { rows?: T[] }).rows ?? []) : [];
    },
    commit: async (nachricht: string) => {
      await lauf(ordner, ["add", "-A"]);
      const vorher = await lauf(ordner, ["log", "-n", "1", "--oneline"]);
      await lauf(ordner, ["commit", "--skip-empty", "-m", nachricht]);
      return (await lauf(ordner, ["log", "-n", "1", "--oneline"])) !== vorher;
    },
  };
};
