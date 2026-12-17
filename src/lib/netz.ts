/** HTTP-Abruf mit Zeitlimit und erkennbarem User-Agent. */
export const UA = "steuerdaten-deutschland/0.1 (+https://forge.levinkeller.de/levino/steuerdaten-deutschland)";

export interface Antwort {
  readonly url: string;
  readonly status: number;
  readonly mime: string;
  readonly daten: Uint8Array;
}

export const abrufen = async (url: string, timeoutMs = 30_000): Promise<Antwort> => {
  const res = await fetch(url, {
    headers: { "user-agent": UA, accept: "text/html,application/pdf,*/*" },
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
  });
  const daten = new Uint8Array(await res.arrayBuffer());
  return {
    url: res.url || url,
    status: res.status,
    mime: (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase(),
    daten,
  };
};

/** Führt Aufgaben mit begrenzter Parallelität aus. */
export const mitLimit = async <A, B>(xs: readonly A[], n: number, f: (a: A) => Promise<B>): Promise<B[]> => {
  const out: B[] = new Array(xs.length);
  let i = 0;
  const worker = async () => {
    while (i < xs.length) {
      const k = i++;
      out[k] = await f(xs[k]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, xs.length) }, worker));
  return out;
};
