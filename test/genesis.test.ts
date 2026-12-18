import { describe, expect, it } from "vitest";
import { agsAusSchluessel, antwortart, csvZeilen, jahrAus, tablefileFormular, werteAusFfcsv, werteAusTsv, werteTsv, zugangAus } from "../src/genesis/ffcsv.ts";

// Aufbau nach dem GENESIS-Flat-File-Format; Zahlen erfunden, nur für den Test.
const ffcsv = [
  "statistics_code;statistics_label;time_code;time_label;time;1_variable_code;1_variable_label;1_variable_attribute_code;1_variable_attribute_label;value_variable_code;value_variable_label;value;value_unit;value_q",
  '71231;Realsteuervergleich;JAHR;Jahr;2025;GEMEIN;Gemeinden;03254026;"Nordstemmen";HEBSA2;Hebesatz Grundsteuer B;999;%;e',
  "71231;Realsteuervergleich;JAHR;Jahr;2025;GEMEIN;Gemeinden;03254026;Nordstemmen;HEBSA3;Hebesatz Gewerbesteuer;-;%;",
  "",
].join("\r\n");

describe("GENESIS ffcsv", () => {
  it("liest das Langformat über die Spaltennamen", () => {
    const w = werteAusFfcsv(ffcsv);
    expect(w).toHaveLength(2);
    expect(w[0]).toEqual({
      zeit: "2025", ebene: "GEMEIN", region: "03254026", name: "Nordstemmen", kategorie: "",
      merkmal: "HEBSA2", bezeichnung: "Hebesatz Grundsteuer B", einheit: "%", wert: "999", q: "e",
    });
  });

  it("nimmt weitere Merkmale als Kategorie auf", () => {
    const text = [
      "time;1_variable_code;1_variable_attribute_code;1_variable_attribute_label;2_variable_code;2_variable_attribute_code;2_variable_attribute_label;value_variable_code;value;value_unit",
      "2024;KREISE;03254;Hildesheim;GES;GESM;männlich;BEV001;1;Anzahl",
    ].join("\n");
    expect(werteAusFfcsv(text)[0]).toMatchObject({ ebene: "KREISE", region: "03254", kategorie: "GES=GESM" });
  });

  it("TSV hin und zurück, sortiert", () => {
    const w = werteAusFfcsv(ffcsv);
    const t = werteTsv([...w].reverse());
    expect(t.split("\n")[1]!.split("\t")[5]).toBe("HEBSA2");
    expect(werteAusTsv(t)).toEqual(w);
  });

  it("erkennt Fehlerantworten", () => {
    expect(antwortart('{"Code":15,"Content":"nicht berechtigt","Type":"ERROR"}')).toEqual({ art: "fehler", code: 15, text: "nicht berechtigt" });
    expect(antwortart("<!doctype html><html>").art).toBe("fehler");
    expect(antwortart(ffcsv).art).toBe("csv");
  });

  it("CSV mit Anführungszeichen", () => {
    expect(csvZeilen('a;"b;""c""";d\n')).toEqual([["a", 'b;"c"', "d"]]);
  });

  it("Zugang: Regionaldatenbank nur mit Konto, Destatis auch mit Token", () => {
    expect(zugangAus("regionalstatistik", { GENESIS_TOKEN: "t" })).toBeNull();
    expect(zugangAus("regionalstatistik", { REGIONALSTATISTIK_USER: "u", REGIONALSTATISTIK_PASSWORT: "p" })).toEqual({ username: "u", password: "p" });
    expect(zugangAus("destatis", { GENESIS_TOKEN: "t" })).toEqual({ username: "t", password: "" });
  });

  it("Formular, Jahr und AGS", () => {
    expect(tablefileFormular("71231-01-03-5", { von: "1990" })).toMatchObject({ name: "71231-01-03-5", format: "ffcsv", startyear: "1990" });
    expect(jahrAus("31.12.2025")).toBe(2025);
    expect(agsAusSchluessel("GEMEIN", "032540026026")).toBe("03254026");
    expect(agsAusSchluessel("GEMEIN", "03254026")).toBe("03254026");
  });
});

import { readFileSync } from "node:fs";
import { entpacke, istZip } from "../src/genesis/zip.ts";

describe("GENESIS-Antwort als ZIP (echter Abruf 18.12.2026, Landkreis Hildesheim, 2024)", () => {
  const zip = new Uint8Array(readFileSync(new URL("./fixtures/genesis-71231-01-03-5-03254-2024.zip", import.meta.url)));
  it("entpackt und liest das ffcsv", () => {
    expect(istZip(zip)).toBe(true);
    const [d] = entpacke(zip);
    expect(d!.name).toMatch(/71231-01-03-5_.*_flat\.csv$/);
    const w = werteAusFfcsv(new TextDecoder().decode(d!.daten));
    expect(w).toHaveLength(690);
    expect(w.find((x) => x.region === "03254026" && x.merkmal === "STNW08")).toMatchObject({
      zeit: "2024", ebene: "GEMEIN", name: "Nordstemmen", bezeichnung: "Grundsteuer B Hebesatz", einheit: "Prozent", wert: "420",
    });
  });
});
