/**
 * Free web search for news discovery: our own pit.world search (SearXNG on
 * vienna + Exa, `GET /api/search?q=`), no key, no credits.
 *
 * On by default (WEB_SEARCH_URL, default https://pit.world/api/search; set it
 * to "" or WEB_SEARCH_DISABLED=1 to turn it off). ValueSERP stays opt-in: it is
 * metered, and its account is unpaid as of 2026-12-02.
 *
 * Discovery only, like ValueSERP: we keep the URL, title and snippet, and the
 * article fetcher retrieves and dates the page itself. Web results are general,
 * so quote pages, ticker profiles and bare home pages are dropped: they are
 * not coverage.
 */
import type { NewsHit } from "./valueserp.ts";
import { normalizeHost, tierFor } from "./tiers.ts";

export const DEFAULT_WEB_SEARCH_URL = "https://pit.world/api/search";

export function webSearchUrlFromEnv(env: Record<string, string | undefined> = process.env): string {
  if (/^(1|true|on|yes)$/i.test(env.WEB_SEARCH_DISABLED ?? "")) return "";
  return env.WEB_SEARCH_URL ?? DEFAULT_WEB_SEARCH_URL;
}

/** Pages a web search returns for a ticker that are not news about it. */
export function isCoverage(url: string, ticker: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (!/^https?:$/.test(u.protocol)) return false;
  const path = u.pathname.replace(/\/+$/, "");
  if (!path) return false; // a home page
  const t = ticker.toLowerCase();
  const segs = path.toLowerCase().split("/").filter(Boolean);
  // /quote/WCC, /stocks/wcc, /symbol/WCC, /markets/stocks/wcc ... : price pages, not articles.
  if (segs.some((s) => /^(quote|quotes|symbol|symbols|stock-price|chart|charts|financials|key-statistics|holders|profile|options|historical|history)$/.test(s))) return false;
  if (segs[segs.length - 1] === t || segs[segs.length - 1] === `${t}:us`) return false;
  return true;
}

export async function webSearchNews(
  endpoint: string,
  query: string,
  ticker: string,
  opts: { timeoutMs?: number; limit?: number } = {},
): Promise<NewsHit[]> {
  const url = `${endpoint}${endpoint.includes("?") ? "&" : "?"}q=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    headers: { accept: "application/json", "user-agent": "advis0r-news/1.0" },
    signal: AbortSignal.timeout(opts.timeoutMs ?? 12_000),
  });
  if (!res.ok) throw new Error(`web search ${res.status}`);
  const body = (await res.json()) as { results?: Array<{ url?: string; title?: string; description?: string; host?: string }> };
  const out: NewsHit[] = [];
  for (const r of body.results ?? []) {
    if (!r.url || !r.title || !isCoverage(r.url, ticker)) continue;
    const host = normalizeHost(r.host || new URL(r.url).hostname);
    out.push({
      title: r.title,
      url: r.url,
      publisher: host,
      host,
      tier: tierFor(r.url),
      snippet: r.description,
    });
    if (out.length >= (opts.limit ?? 10)) break;
  }
  return out;
}
