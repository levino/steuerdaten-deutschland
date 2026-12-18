import { describe, expect, it } from "vitest";
import { ergebnisTsv, katalogAusTsv, katalogTsv, metaMit, zeilenAusTsv } from "../src/lsn/tsv.ts";
import { ergebnisAus } from "../src/lsn/parse.ts";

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

describe("LSN-Tabellen mit Kategorien je Region", () => {
  const html = `<table>
<tr><td>1</td><td>2</td><td>3</td></tr>
<TR class=line1><TD class=left COLSPAN=3>0       Niedersachsen</TD>
<TR class=line2><TD class=left>&nbsp;&nbsp;Insgesamt</TD><TD>15 426</TD><TD>8 254</TD>
<TR class=line1><TD class=left COLSPAN=3>&nbsp;</TD>
<TR class=line2><TD class=left>&nbsp;&nbsp;&nbsp;&nbsp;20 - 25</TD><TD>9 075</TD><TD>-</TD>
<TR class=line1><TD class=left COLSPAN=3>darunter&nbsp;</TD>
<TR class=line2><TD class=left>Afrika</TD><TD>1</TD><TD>2</TD>
<TR class=line2><TD class=left>&nbsp;&nbsp;Sonstige</TD><TD>3</TD><TD>4</TD>
<TR class=line2><TD class=left>Asien</TD><TD>5</TD><TD>6</TD>
<TR class=line2><TD class=left>&nbsp;&nbsp;Sonstige</TD><TD>7</TD><TD>8</TD>
<TR class=line1><TD class=left COLSPAN=3>254026  Nordstemmen</TD>
<TR class=line2><TD class=left>&nbsp;&nbsp;Insgesamt</TD><TD>11</TD><TD>12</TD>
</table>`;

  it("liest Kopfzeile je Region und Kategoriezeilen, auch mit Ziffern am Anfang", () => {
    const e = ergebnisAus(html);
    expect(e.zeilen.map((z) => [z.region, z.kategorie, z.werte[0]])).toEqual([
      ["0", "Insgesamt", "15 426"],
      ["0", "20 - 25", "9 075"],
      ["0", "Afrika", "1"],
      ["0", "Sonstige", "3"],
      ["0", "Asien", "5"],
      ["0", "Asien – Sonstige", "7"],
      ["254026", "Insgesamt", "11"],
    ]);
  });

  it("schreibt und liest die Spalte kategorie in der TSV", () => {
    const text = ergebnisTsv(ergebnisAus(html));
    expect(text.split("\n")[0]).toBe("region\tname\tkategorie\ts0\ts1");
    expect(zeilenAusTsv(text)[1]).toEqual({ region: "0", name: "Niedersachsen", kategorie: "20 - 25", werte: ["9 075", "-"] });
  });
});
