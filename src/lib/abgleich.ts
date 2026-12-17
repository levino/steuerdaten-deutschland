import type { Erwartung } from "./ausgangsdaten.ts";
import type { Abgleich, Beleg } from "./typen.ts";

/** Vergleicht gefundene Belege mit den festgesetzten Werten des Ausgangsdatensatzes. */
export const abgleichen = (erwartungen: readonly Erwartung[], belege: readonly Beleg[]): Abgleich[] => {
  const fest = erwartungen.filter((e) => e.art === "festgesetzt");
  const jahre = [...new Set([...fest.map((e) => e.jahr), ...belege.map((b) => b.jahr)])].sort();
  return jahre.flatMap((jahr): Abgleich[] => {
    const e = fest.find((x) => x.jahr === jahr);
    const b = belege.find((x) => x.jahr === jahr && x.steuerart === "grundsteuer_b");
    if (b && e) return [b.wert === e.wert ? { status: "bestaetigt", beleg: b } : { status: "abweichend", beleg: b, erwartet: e.wert }];
    if (b) return [{ status: "neu", beleg: b }];
    if (e) return [{ status: "unbelegt", jahr, erwartet: e.wert }];
    return [];
  });
};
