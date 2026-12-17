import { describe, expect, it } from "vitest";
import { ergebnisTsv, katalogAusTsv, katalogTsv, metaMit, zeilenAusTsv } from "../src/lsn/tsv.ts";

describe("LSN-Ablage als TSV", () => {
  it("schreibt eine Zeile je Region, sortiert, und liest sie zurück", () => {
    const text = ergebnisTsv({
      titel: [], kopf: [], spalten: 3, fussnoten: [],
      zeilen: [
        { region: "254026", name: "Nordstemmen", werte: ["11854", "370", "-"] },
        { region: "0", name: "Nieder\tsachsen", werte: ["7999736", "414", "435"] },
      ],
    });
    expect(text.split("\n")[0]).toBe("region\tname\ts0\ts1\ts2");
    expect(text.split("\n")[1]).toBe("0\tNieder sachsen\t7999736\t414\t435");
    expect(zeilenAusTsv(text)[1]).toEqual({ region: "254026", name: "Nordstemmen", werte: ["11854", "370", "-"] });
  });

  it("Katalog und Meta bleiben sortiert", () => {
    const k = katalogTsv([{ code: "Z1", titel: "b" }, { code: "A1", titel: "a" }]);
    expect(katalogAusTsv(k).map((t) => t.code)).toEqual(["A1", "Z1"]);
    const a = { abgerufen: "", url: "", sha256: "", archivpfad: "", excel: null, ebene: 5, tabellentitel: [], kopf: [], fussnoten: [], auswahl: [] };
    const m = metaMit(metaMit(null, { code: "K", titel: "T" }, "202506", a), { code: "K", titel: "T" }, "202406", a);
    expect(Object.keys(m.abrufe)).toEqual(["202406", "202506"]);
  });
});
