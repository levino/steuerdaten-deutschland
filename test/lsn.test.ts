import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { agsAus, ergebnisAus, formularFuer, parameterseiteAus, weiterleitungAus, zahl, zeitenAus } from "../src/lsn/parse.ts";

const latin1 = (p: string) => new TextDecoder("latin1").decode(readFileSync(new URL(p, import.meta.url)));

describe("LSN-Parameterseite", () => {
  const p = parameterseiteAus(latin1("./fixtures/lsn-parameter.html"));
  it("findet Zeitpunkte und Ebenen", () => {
    expect(zeitenAus(p)[0]).toMatch(/^202506/);
    expect(p.tiefsteEbene).toBe(5);
  });
  it("baut ein Formular mit genau einem Zeitpunkt", () => {
    const f = formularFuer(p, zeitenAus(p)[1]!);
    expect(f.getAll("ZEIT")).toHaveLength(1);
    expect(f.get("DT")).toBe("K9200002");
  });
});

describe("LSN-Ergebnis", () => {
  const e = ergebnisAus(latin1("./fixtures/lsn-ergebnis.html"));
  it("liest Gemeindezeilen", () => {
    const n = e.zeilen.find((z) => z.region === "254026");
    expect(n?.name).toBe("Nordstemmen");
    expect(n?.werte.slice(1, 4).map(zahl)).toEqual([370, 370, 400]);
    expect(e.spalten).toBe(6);
    expect(agsAus("254026")).toBe("03254026");
  });
  it("erkennt die Weiterleitung", () =>
    expect(weiterleitungAus(`<meta http-equiv="refresh" content="1; url='/Statistik/pool/X/Y.asp'">`)).toBe("/Statistik/pool/X/Y.asp"));
});
