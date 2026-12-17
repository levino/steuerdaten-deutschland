import { createHash } from "node:crypto";

export const sha256 = (daten: Uint8Array): string =>
  createHash("sha256").update(daten).digest("hex");
