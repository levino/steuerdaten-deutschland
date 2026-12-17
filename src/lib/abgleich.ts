import type { Erwartung } from "./vergleichsbasis.ts";
import type { Abgleich, Beleg } from "./typen.ts";

/** Vergleicht gefundene Belege (Grundsteuer B) mit den Hebesätzen der Vergleichsbasis. */
export const abgleichen = (erwartungen: readonly Erwartung[], belege: readonly Beleg[]): Abgleich[] => {
  const gsb = belege.filter((b) => b.steuerart === "grundsteuer_b");
  const jahre = [...new Set([...erwartungen.map((e) => e.jahr), ...gsb.map((b) => b.jahr)])].sort();
  return jahre.flatMap((jahr): Abgleich[] => {
    const e = erwartungen.find((x) => x.jahr === jahr);
    const b = gsb.find((x) => x.jahr === jahr);
    if (b && e) return [b.wert === e.wert ? { status: "bestaetigt", beleg: b } : { status: "abweichend", beleg: b, erwartet: e.wert }];
    if (b) return [{ status: "neu", beleg: b }];
    if (e) return [{ status: "unbelegt", jahr, erwartet: e.wert }];
    return [];
  });
};

export const jahrVon = (a: Abgleich): number => ("beleg" in a ? a.beleg.jahr : a.jahr);

/** Form, in der der Abgleich in der Gemeindedatei steht. */
export const kompakt = (abgleich: readonly Abgleich[]) =>
  abgleich.map((a) => ({
    jahr: jahrVon(a),
    status: a.status,
    erwartet: "erwartet" in a ? a.erwartet : undefined,
    gefunden: "beleg" in a ? a.beleg.wert : undefined,
  }));
