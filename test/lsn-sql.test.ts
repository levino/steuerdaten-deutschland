import { describe, expect, it } from "vitest";
import { abrufSql, lit } from "../src/lsn/sql.ts";

describe("SQL für die LSN-Datenbank", () => {
  it("maskiert Literale", () => {
    expect(lit("O'Brien \\ x")).toBe("'O''Brien \\\\ x'");
    expect(lit(null)).toBe("NULL");
  });

  it("schreibt jede Zelle als eigene Zeile und löscht vorher den Stichtag", () => {
    const sql = abrufSql({
      tabelle: "K9200002",
      zeit: "202506",
      ebene: 5,
      auswahl: [],
      excel: null,
      quelle: { url: "https://x", abgerufen: "2026-12-17T00:00:00Z", sha256: "a".repeat(64), archivpfad: "archiv/lsn/aa/a.html.gz" },
      ergebnis: { titel: ["T"], kopf: [["K"]], spalten: 3, fussnoten: [], zeilen: [{ region: " 254026", name: "Nordstemmen", werte: ["11854", "370", "-"] }] },
    });
    expect(sql.indexOf("DELETE FROM werte")).toBe(0);
    expect(sql).toContain("('254026', 'Nordstemmen')");
    expect(sql).toContain("('K9200002', '202506', '254026', 0, '11854')");
    expect(sql).toContain("('K9200002', '202506', '254026', 2, '-')");
    expect(sql).toContain("REPLACE INTO abrufe");
  });
});
