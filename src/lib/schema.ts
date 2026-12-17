/**
 * Zod-Schema der Gemeindedateien unter data/grundsteuer-b/gemeinden/<AGS>.json.
 * Die Dateien sind die maßgebliche Datenquelle. Das Schema lässt sich direkt
 * in einer Astro Content Collection verwenden:
 *
 *   import { glob } from "astro/loaders";
 *   import { gemeindeDatei } from "steuerdaten-deutschland/schema";
 *   defineCollection({ loader: glob({ pattern: "*.json", base: "data/grundsteuer-b/gemeinden" }), schema: gemeindeDatei });
 */
import { z } from "zod";

export const steuerart = z.enum(["grundsteuer_a", "grundsteuer_b", "gewerbesteuer", "hundesteuer"]);

export const dokument = z.object({
  url: z.string().url(),
  abgerufen: z.string().datetime(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  mime: z.string(),
  bytes: z.number().int().positive(),
  archivpfad: z.string().startsWith("archiv/"),
  auszug: z.object({ seiten: z.array(z.number().int().positive()), sha256: z.string().regex(/^[0-9a-f]{64}$/) }).optional(),
});

export const beleg = z.object({
  ags: z.string().regex(/^\d{8}$/),
  steuerart,
  jahr: z.number().int().min(1990).max(2100),
  wert: z.number().positive(),
  methode: z.enum(["regel", "sprachmodell", "datensatz"]),
  fundstelle: z.object({
    dokument,
    seite: z.number().int().positive().nullable(),
    zitat: z.string().min(1),
    jahresangabe: z.string().optional(),
  }),
});

export const gemeindeDatei = z.object({
  gemeinde: z.object({ ags: z.string().regex(/^\d{8}$/), name: z.string(), landkreis: z.string() }),
  websites: z.array(z.string()),
  lauf: z.string().datetime(),
  belege: z.array(beleg),
  widersprueche: z.array(z.array(beleg)),
  abgleich: z.array(
    z.object({
      jahr: z.number().int(),
      status: z.enum(["bestaetigt", "abweichend", "neu", "unbelegt"]),
      erwartet: z.number().optional(),
      gefunden: z.number().optional(),
    }),
  ),
  protokoll: z.array(z.object({ url: z.string(), ergebnis: z.string() })),
});

export type GemeindeDatei = z.infer<typeof gemeindeDatei>;
