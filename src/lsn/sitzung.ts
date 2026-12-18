/**
 * Sitzung bei LSN-Online (Landesamt für Statistik Niedersachsen).
 * Die Oberfläche besteht aus klassischen ASP-Formularen mit Sitzungs-Cookie;
 * ein Browser ist nicht nötig. Zwischen zwei Anfragen wird gewartet, um den
 * Server nicht zu belasten.
 */
export const BASIS = "https://www1.nls.niedersachsen.de";
const UA = "steuerdaten-deutschland/0.1 (+https://forge.levinkeller.de/levino/steuerdaten-deutschland)";

export interface Antwort {
  readonly url: string;
  readonly status: number;
  readonly bytes: Uint8Array;
  readonly text: string;
}

const warte = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** LSN liefert ISO-8859-1, außer wenn die Seite UTF-8 deklariert. */
export const dekodiere = (b: Uint8Array, contentType: string): string => {
  const kopf = new TextDecoder("latin1").decode(b.slice(0, 2048));
  const utf8 = /charset=utf-?8/i.test(contentType) || /<meta[^>]+charset=["']?utf-?8/i.test(kopf);
  return new TextDecoder(utf8 ? "utf-8" : "latin1").decode(b);
};

export interface Sitzung {
  readonly get: (pfad: string) => Promise<Antwort>;
  readonly post: (pfad: string, formular: URLSearchParams) => Promise<Antwort>;
}

export const neueSitzung = async (pauseMs: number): Promise<Sitzung> => {
  const kekse = new Map<string, string>();
  let letzte = 0;

  const anfrage = async (pfad: string, init: RequestInit, versuch = 0): Promise<Antwort> => {
    const jetzt = Date.now();
    if (jetzt - letzte < pauseMs) await warte(pauseMs - (jetzt - letzte));
    letzte = Date.now();
    const url = pfad.startsWith("http") ? pfad : `${BASIS}${pfad}`;
    try {
      const res = await fetch(url, {
        ...init,
        redirect: "manual",
        headers: {
          "user-agent": UA,
          cookie: [...kekse].map(([k, v]) => `${k}=${v}`).join("; "),
          ...(init.headers ?? {}),
        },
        signal: AbortSignal.timeout(120_000),
      });
      for (const c of res.headers.getSetCookie()) {
        const [paar] = c.split(";");
        const [k, ...v] = (paar ?? "").split("=");
        if (k) kekse.set(k.trim(), v.join("="));
      }
      if (res.status >= 300 && res.status < 400) {
        const ziel = new URL(res.headers.get("location") ?? "/", url).toString();
        return anfrage(ziel, { method: "GET" });
      }
      if (res.status >= 500 && versuch < 4) {
        await warte(pauseMs * 5 * (versuch + 1));
        return anfrage(pfad, init, versuch + 1);
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      return { url, status: res.status, bytes, text: dekodiere(bytes, res.headers.get("content-type") ?? "") };
    } catch (e) {
      if (versuch < 4) {
        await warte(pauseMs * 10 * (versuch + 1));
        return anfrage(pfad, init, versuch + 1);
      }
      throw e;
    }
  };

  const s: Sitzung = {
    get: (pfad) => anfrage(pfad, { method: "GET" }),
    post: (pfad, formular) =>
      anfrage(pfad, { method: "POST", body: formular.toString(), headers: { "content-type": "application/x-www-form-urlencoded" } }),
  };
  // Anonyme Anmeldung („Weiter“ ohne Benutzerkennung)
  await s.get("/statistik/default.asp");
  await s.post("/statistik/default.asp", new URLSearchParams({ LOGIN1: "WEITER" }));
  return s;
};
