/**
 * Datenmodell. Grundsatz: Es gibt keine Zahl ohne Beleg.
 * Ein Wert wird nur zusammen mit dem Dokument gespeichert, aus dem er stammt.
 */

/** Amtlicher Gemeindeschlüssel, 8-stellig, z. B. "03254028". */
export type Ags = string;

export type Steuerart = "grundsteuer_a" | "grundsteuer_b" | "gewerbesteuer" | "hundesteuer";

export interface Gemeinde {
  readonly ags: Ags;
  readonly name: string;
  readonly landkreis: string;
}

/** Ein abgerufenes Dokument, eindeutig über seinen Hash. */
export interface Dokument {
  readonly url: string;
  /** ISO-Zeitpunkt des Abrufs. */
  readonly abgerufen: string;
  readonly sha256: string;
  readonly mime: string;
  readonly bytes: number;
  /** Pfad im Repo (Git LFS), relativ zur Wurzel. */
  readonly archivpfad: string;
  /**
   * Bei großen Dokumenten (ganze Haushaltspläne) wird nur ein Auszug mit den
   * belegenden Seiten archiviert. sha256 oben bezieht sich immer auf das
   * Original, damit jeder den Abruf nachprüfen kann.
   */
  readonly auszug?: { readonly seiten: readonly number[]; readonly sha256: string };
}

/** Fundstelle innerhalb eines Dokuments. */
export interface Fundstelle {
  readonly dokument: Dokument;
  /** 1-basierte Seite (PDF) oder null bei HTML/CSV. */
  readonly seite: number | null;
  /** Wörtlicher Textausschnitt, der den Wert enthält. */
  readonly zitat: string;
  /** Textstelle, aus der das Haushaltsjahr hervorgeht (falls nicht im Zitat). */
  readonly jahresangabe?: string;
}

export type Methode = "regel" | "sprachmodell" | "datensatz";

export interface Beleg {
  readonly ags: Ags;
  readonly steuerart: Steuerart;
  readonly jahr: number;
  /** Hebesatz in Prozent (v. H.). */
  readonly wert: number;
  readonly fundstelle: Fundstelle;
  readonly methode: Methode;
}

export type Abgleich =
  | { readonly status: "bestaetigt"; readonly beleg: Beleg }
  | { readonly status: "abweichend"; readonly beleg: Beleg; readonly erwartet: number }
  | { readonly status: "neu"; readonly beleg: Beleg }
  | { readonly status: "unbelegt"; readonly jahr: number; readonly erwartet: number };
