/**
 * Optionaler zweiter Weg: Ein Sprachmodell liest das PDF, wenn die Regeln
 * nichts Eindeutiges finden (Tabellen, Scans, ungewöhnliche Formulierungen).
 * Jede Antwort muss ein wörtliches Zitat enthalten, das wir im Seitentext
 * wiederfinden; sonst wird sie verworfen. Nur aktiv mit ANTHROPIC_API_KEY.
 */
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { Steuerart } from "./typen.ts";

export const MODELL = process.env.STEUERDATEN_MODELL ?? "claude-opus-5-5";

const Antwort = z.object({
  dokumenttyp: z.enum(["haushaltssatzung", "hebesatzsatzung", "sonstiges"]),
  gemeinde: z.string(),
  hebesaetze: z.array(
    z.object({
      steuerart: z.enum(["grundsteuer_a", "grundsteuer_b", "gewerbesteuer"]),
      jahr: z.number().int(),
      wert: z.number(),
      seite: z.number().int(),
      zitat: z.string(),
    }),
  ),
});
export type SprachmodellAntwort = z.infer<typeof Antwort>;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["dokumenttyp", "gemeinde", "hebesaetze"],
  properties: {
    dokumenttyp: { type: "string", enum: ["haushaltssatzung", "hebesatzsatzung", "sonstiges"] },
    gemeinde: { type: "string" },
    hebesaetze: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["steuerart", "jahr", "wert", "seite", "zitat"],
        properties: {
          steuerart: { type: "string", enum: ["grundsteuer_a", "grundsteuer_b", "gewerbesteuer"] },
          jahr: { type: "integer" },
          wert: { type: "number" },
          seite: { type: "integer" },
          zitat: { type: "string" },
        },
      },
    },
  },
} as const;

const PROMPT = `Dies ist ein amtliches Dokument einer Kommune in Niedersachsen.
Lies die darin festgesetzten Hebesätze der Realsteuern (Grundsteuer A, Grundsteuer B, Gewerbesteuer) aus.
Gib nur Sätze an, die das Dokument für ein bestimmtes Haushaltsjahr festsetzt, nicht Vorjahreswerte, Vergleichszahlen oder Entwürfe.
Bei Doppelhaushalten gib jedes Jahr einzeln an.
"seite" ist die 1-basierte PDF-Seite, "zitat" ein wörtlicher, zusammenhängender Ausschnitt von höchstens 200 Zeichen, der Steuerart und Wert enthält.
Wenn das Dokument keine Hebesätze festsetzt, gib eine leere Liste zurück.`;

export const sprachmodellVerfuegbar = (): boolean => !!process.env.ANTHROPIC_API_KEY;

export const lesePdfMitSprachmodell = async (daten: Uint8Array): Promise<SprachmodellAntwort | null> => {
  const client = new Anthropic();
  const res = await client.beta.messages.create({
    model: MODELL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
    messages: [
      {
        role: "user",
        content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: Buffer.from(daten).toString("base64") } },
          { type: "text", text: PROMPT },
        ],
      },
    ],
  } as unknown as Anthropic.Beta.MessageCreateParamsNonStreaming);
  if (res.stop_reason === "refusal") return null;
  const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  const parsed = Antwort.safeParse(JSON.parse(text));
  return parsed.success ? parsed.data : null;
};

const kompakt = (s: string) => s.replace(/\u00ad/g, "").replace(/\s+/g, "").toLowerCase();

/** Prüft, ob das Zitat wörtlich (bis auf Leerraum) auf der angegebenen Seite steht und den Wert enthält. */
export const zitatGeprueft = (seiten: readonly string[], h: { seite: number; zitat: string; wert: number }): boolean => {
  const seite = seiten[h.seite - 1];
  if (!seite) return false;
  const z = kompakt(h.zitat);
  return z.length >= 8 && kompakt(seite).includes(z) && z.includes(String(h.wert).replace(".", ","));
};

export type { Steuerart };
