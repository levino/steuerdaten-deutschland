import { describe, expect, it } from "vitest";
import { eindeutig, eindeutigJeJahr, festsetzungen, findeHebesaetze, findeJahre } from "../src/lib/extraktion.ts";

const HAUSHALTSSATZUNG = `Haushaltssatzung der Gemeinde Musterstadt
für das Haushaltsjahr 2025
Aufgrund des § 112 NKomVG ...
§ 6
Die Steuersätze (Hebesätze) für die Realsteuern werden für das Haushaltsjahr wie folgt festgesetzt:
1. Grundsteuer
a) für die land- und forstwirtschaftlichen Betriebe (Grundsteuer A) 380 v. H.
b) für die Grundstücke (Grundsteuer B) 450 v. H.
2. Gewerbesteuer 390 v. H.`;

const HEBESATZSATZUNG = `Satzung über die Festsetzung der Hebesätze
für die Grund- und Gewerbesteuer (Hebesatzsatzung)
§ 1 Die Hebesätze werden mit Wirkung vom 1. Januar 2025 wie folgt festgesetzt:
Grundsteuer A 420 %
Grundsteuer B 515 %
Gewerbesteuer 400 %`;

describe("findeHebesaetze", () => {
  it("liest die klassische Haushaltssatzung", () => {
    const t = findeHebesaetze([HAUSHALTSSATZUNG]);
    expect(eindeutig(t, "grundsteuer_b")).toMatchObject({ wert: 450, seite: 1 });
    expect(eindeutig(t, "grundsteuer_a")).toMatchObject({ wert: 380 });
    expect(eindeutig(t, "gewerbesteuer")).toMatchObject({ wert: 390 });
  });

  it("liest eine Hebesatzsatzung mit Prozentzeichen", () => {
    const t = findeHebesaetze(["Deckblatt", HEBESATZSATZUNG]);
    expect(eindeutig(t, "grundsteuer_b")).toMatchObject({ wert: 515, seite: 2 });
  });

  it("verwechselt A und B nicht, wenn A keinen Satz hat", () => {
    const t = findeHebesaetze(["Grundsteuer A entfällt. Grundsteuer B 600 v.H."]);
    expect(eindeutig(t, "grundsteuer_a")).toBeNull();
    expect(eindeutig(t, "grundsteuer_b")).toMatchObject({ wert: 600 });
  });

  it("meldet widersprüchliche Werte als mehrdeutig", () => {
    const t = findeHebesaetze(["Grundsteuer B 500 v. H. ... bisher Grundsteuer B 450 v. H."]);
    expect(eindeutig(t, "grundsteuer_b")).toBe("mehrdeutig");
  });
});

describe("findeJahre", () => {
  it("Haushaltsjahr", () => expect(findeJahre([HAUSHALTSSATZUNG])?.jahre).toEqual([2025]));
  it("Doppelhaushalt", () =>
    expect(findeJahre(["Haushaltssatzung für die Haushaltsjahre 2025 und 2026"])?.jahre).toEqual([2025, 2026]));
  it("Wirkung ab", () => expect(findeJahre([HEBESATZSATZUNG])?.jahre).toEqual([2025]));
});

const LAYOUT = `§ 1 Steuersätze
1. Grundsteuer
1.1. für die land- und forstwirtschaftlichen Betriebe (Grundsteuer A)      370 v. H
1.2. für die Grundstücke (Grundsteuer B)                                  370 v. H.
2. Gewerbesteuer                                                           400 v. H.
§ 2 Inkrafttreten
Diese Satzung tritt am 01.01.2026 in Kraft`;

describe("festsetzungen", () => {
  it("nimmt das Jahr aus dem Inkrafttreten", () => {
    const m = eindeutigJeJahr(festsetzungen([LAYOUT]), "grundsteuer_b");
    expect(m.get(2026)).toMatchObject({ wert: 370 });
  });

  it("ignoriert Erläuterungsseiten, wenn es eine Satzungsseite gibt", () => {
    const vorbericht = "Im Vergleich: Grundsteuer B 420 v. H. im Haushaltsjahr 2025 (Vorjahr).";
    const satzung = `Haushaltssatzung für das Haushaltsjahr 2025\nDie Steuersätze (Hebesätze) werden wie folgt festgesetzt:\nGrundsteuer B 370 v. H.`;
    const m = eindeutigJeJahr(festsetzungen([vorbericht, satzung]), "grundsteuer_b");
    expect(m.get(2025)).toMatchObject({ wert: 370, seite: 2 });
  });
});

describe("Jahreszuordnung", () => {
  it("nimmt das Jahr direkt vor dem Treffer, nicht ein früheres auf der Seite", () => {
    const seite = `§4 Der Höchstbetrag, bis zu dem im Haushaltsjahr 2022 Liquiditätskredite ... festgesetzt.
§5 Die Steuersätze (Hebesätze) für die Realsteuern werden für das Haushaltsjahr 2023 wie folgt festgesetzt:
1.2 für die Grundstücke (Grundsteuer B) 440 v. H.`;
    expect(eindeutigJeJahr(festsetzungen([seite]), "grundsteuer_b").get(2023)).toMatchObject({ wert: 440 });
  });

  it("nimmt bei Lesefassungen das späteste Inkrafttreten", () => {
    const seite = `Satzung über die Festsetzung der Hebesätze (in Kraft ab 01.01.2012)
(2. Änderung, in Kraft seit 01.01.2025)
§ 1 Steuersätze
Grundsteuer B 822 v. H.`;
    const m = eindeutigJeJahr(festsetzungen([seite]), "grundsteuer_b");
    expect([...m.keys()]).toEqual([2025]);
  });

  it("ignoriert den aufkommensneutralen Hebesatz", () => {
    const seite = `Die Hebesätze werden für das Haushaltsjahr 2025 wie folgt festgesetzt: Grundsteuer B 470 v. H.
Zum Vergleich lag der aufkommensneutrale Hebesatz für die Grundsteuer B bei 387 %.`;
    expect(eindeutigJeJahr(festsetzungen([seite]), "grundsteuer_b").get(2025)).toMatchObject({ wert: 470 });
  });
});

import { kernname } from "../src/lib/suche.ts";
import { betrifftGemeinde } from "../src/lib/pipeline.ts";

describe("Gemeindebezug", () => {
  it("Kernname ohne Klammerzusatz", () => expect(kernname("Alfeld (Leine)").test("Stadt Alfeld")).toBe(true));
  it("erkennt Dokumente anderer Mitgliedsgemeinden", () => {
    expect(betrifftGemeinde("Eime", ["Haushaltssatzung der Gemeinde Duingen für das Haushaltsjahr 2025"])).toBe(false);
    expect(betrifftGemeinde("Eime", ["Haushaltssatzung der Gemeinde Eime für das Haushaltsjahr 2025"])).toBe(true);
  });
});
