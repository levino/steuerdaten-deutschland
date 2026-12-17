import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { merkmaleAus, regionAus, schluesselAus } from "../src/lsn/normalisieren.ts";
import { spaltenAus } from "../src/lsn/parse.ts";

describe("Normalisierung LSN", () => {
  it("liest Spaltennamen mit ROWSPAN/COLSPAN, Einheit und Fußnote", () => {
    const s = spaltenAus(readFileSync("test/fixtures/lsn-kopf.html", "utf8"));
    expect(s.map((x) => x.name)).toEqual([
      "Einwohner am 30.06.",
      "Hebesätze – Grundsteuer – A",
      "Hebesätze – Grundsteuer – B",
      "Hebesätze – Gewerbesteuer",
      "Realsteueraufbringungskraft",
      "Steuereinnahmekraft",
    ]);
    expect(s[2]!.einheit).toBe("%");
    expect(s[4]).toMatchObject({ einheit: "Euro je Einw.", fussnoten: ["1"] });
  });

  it("bildet maschinenlesbare Schlüssel", () => {
    expect(schluesselAus("Hebesätze – Grundsteuer – B")).toBe("hebesaetze_grundsteuer_b");
    expect(schluesselAus("Einwohner am 30.06.")).toBe("einwohner_am_30_06");
    expect(schluesselAus("2. Halbjahr")).toBe("m_2_halbjahr");
    const m = merkmaleAus([{ name: "Anzahl", einheit: null, fussnoten: [] }, { name: "Anzahl", einheit: null, fussnoten: [] }], []);
    expect(m.map((x) => x.schluessel)).toEqual(["anzahl", "anzahl_2"]);
    expect(merkmaleAus([{ name: "Einwohner am 30.06.", einheit: null, fussnoten: [] }], ["einwohner"])[0]!.schluessel).toBe("einwohner");
  });

  it("ordnet Regionalschlüssel ein", () => {
    expect(regionAus("0").typ).toBe("land");
    expect(regionAus("101")).toEqual({ region: "101", ags: "03101000", typ: "kreisfreie_stadt", kreis: "03101" });
    expect(regionAus("254")).toMatchObject({ ags: "03254", typ: "kreis" });
    expect(regionAus(" 254026")).toEqual({ region: "254026", ags: "03254026", typ: "gemeinde", kreis: "03254" });
    expect(regionAus("254406").typ).toBe("samtgemeinde");
    expect(regionAus("255502").typ).toBe("gemeindefrei");
  });
});
