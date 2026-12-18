/**
 * GENESIS liefert tablefile-Ergebnisse (csv, ffcsv) immer als ZIP mit einer Datei.
 * Minimaler Entpacker über das zentrale Verzeichnis (Methoden 0 = gespeichert, 8 = deflate).
 */
import { inflateRawSync } from "node:zlib";

export const istZip = (b: Uint8Array): boolean => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;

export interface ZipDatei {
  readonly name: string;
  readonly daten: Uint8Array;
}

export const entpacke = (b: Uint8Array): ZipDatei[] => {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("ZIP: Ende des Verzeichnisses fehlt");
  const anzahl = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const dateien: ZipDatei[] = [];
  for (let n = 0; n < anzahl; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error("ZIP: Verzeichniseintrag defekt");
    const methode = v.getUint16(p + 10, true);
    const groesse = v.getUint32(p + 20, true);
    const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), kl = v.getUint16(p + 32, true);
    const lokal = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
    const start = lokal + 30 + v.getUint16(lokal + 26, true) + v.getUint16(lokal + 28, true);
    const roh = b.subarray(start, start + groesse);
    const daten = methode === 0 ? roh : methode === 8 ? new Uint8Array(inflateRawSync(roh)) : (() => { throw new Error(`ZIP: Methode ${methode}`); })();
    dateien.push({ name, daten });
    p += 46 + nl + xl + kl;
  }
  return dateien;
};
