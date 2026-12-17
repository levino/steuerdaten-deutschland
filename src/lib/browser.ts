/**
 * Headless Chrome für Seiten, die ihre Links erst per JavaScript erzeugen
 * oder einfache Abrufe blockieren. Nutzt ein installiertes Chrome.
 */
import { chromium, type Browser } from "playwright-core";
import { UA } from "./netz.ts";
import type { Holer } from "./suche.ts";

const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";

const proxy = (): { server: string } | undefined => {
  const p = process.env.HTTPS_PROXY ?? process.env.https_proxy;
  return p ? { server: p } : undefined;
};

export const mitBrowser = async <T>(f: (hole: Holer) => Promise<T>): Promise<T> => {
  const browser: Browser = await chromium.launch({ executablePath: CHROME, headless: true, proxy: proxy() });
  try {
    const ctx = await browser.newContext({ userAgent: UA, ignoreHTTPSErrors: false });
    const hole: Holer = async (url) => {
      const page = await ctx.newPage();
      try {
        const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25_000 });
        if (!res || res.status() >= 400) return null;
        const ct = res.headers()["content-type"] ?? "";
        if (ct.includes("pdf")) return { art: "pdf", url: page.url() };
        if (!ct.includes("html")) return null;
        await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => undefined);
        return { art: "html", html: await page.content(), url: page.url() };
      } catch {
        return null;
      } finally {
        await page.close();
      }
    };
    return await f(hole);
  } finally {
    await browser.close();
  }
};
