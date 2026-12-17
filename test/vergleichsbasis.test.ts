import { describe, expect, it } from "vitest";
import { agsAusRegion, baueVergleichsbasis, type LsnTabelle } from "../src/lib/vergleichsbasis.ts";

const tabelle = (zeit: string, zeilen: string[][]): LsnTabelle => ({ tabelle: "K9200002", zeit, quelle: { url: "u", sha256: "s" }, zeilen });

describe("Vergleichsbasis aus LSN", () => {
  it("übersetzt Regionalschlüssel in AGS und lässt Samtgemeinden und gemeindefreie Gebiete weg", () => {
    expect(agsAusRegion("101")).toBe("03101000");
    expect(agsAusRegion(" 254026")).toBe("03254026");
    expect(agsAusRegion("254406")).toBeNull();
    expect(agsAusRegion("255502")).toBeNull();
    expect(agsAusRegion("254")).toBeNull();
  });

  it("liest Hebesatz B je Jahr, Kreis und Namen", () => {
    const t24 = tabelle("202406", [["254", "Hildesheim", "1", "1", "1", "1"], ["254026", "Nordstemmen", "11854", "420", "420", "400"]]);
    const t25 = tabelle("202506", [
      ["101", "Braunschweig,Stad", "253016", "400", "750", "450"],
      ["254", "Hildesheim", "1", "1", "1", "1"],
      ["254026", "Nordstemmen", "11854", "370", "370", "400"],
      ["255502", "Eimen, gemeindefr", "-", "-", "-", "-"],
    ]);
    const b = baueVergleichsbasis([t25, t24], new Map([["03101000", "Braunschweig"]]));
    expect(b.gemeinden).toEqual([
      { ags: "03101000", name: "Braunschweig", landkreis: "kreisfrei" },
      { ags: "03254026", name: "Nordstemmen", landkreis: "Hildesheim" },
    ]);
    expect(b.erwartungen.map((e) => [e.ags, e.jahr, e.wert])).toEqual([
      ["03254026", 2024, 420],
      ["03101000", 2025, 750],
      ["03254026", 2025, 370],
    ]);
  });
});
