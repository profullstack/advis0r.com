import { afterEach, describe, expect, test } from "bun:test";
import { extractPublishedDate } from "../src/providers/news/article.ts";
import { DEFAULT_WEB_SEARCH_URL, isCoverage, webSearchNews, webSearchUrlFromEnv } from "../src/providers/news/websearch.ts";

describe("free web search for news", () => {
  test("on by default, pit.world, with an off switch", () => {
    expect(webSearchUrlFromEnv({})).toBe(DEFAULT_WEB_SEARCH_URL);
    expect(webSearchUrlFromEnv({ WEB_SEARCH_DISABLED: "1" })).toBe("");
    expect(webSearchUrlFromEnv({ WEB_SEARCH_URL: "" })).toBe("");
    expect(webSearchUrlFromEnv({ WEB_SEARCH_URL: "http://x/api/search" })).toBe("http://x/api/search");
  });

  test("drops quote pages, ticker profiles and home pages", () => {
    expect(isCoverage("https://finance.yahoo.com/quote/WCC/", "WCC")).toBe(false);
    expect(isCoverage("https://www.marketwatch.com/investing/stock/wcc", "WCC")).toBe(false);
    expect(isCoverage("https://www.wesco.com/", "WCC")).toBe(false);
    expect(isCoverage("https://www.cnbc.com/quotes/WCC", "WCC")).toBe(false);
    expect(isCoverage("not a url", "WCC")).toBe(false);
    expect(isCoverage("https://investors.wesco.com/news/2026/wesco-reports-q3", "WCC")).toBe(true);
    expect(isCoverage("https://www.reuters.com/business/wesco-raises-outlook-2026-11-01/", "WCC")).toBe(true);
  });

  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  test("maps pit.world results to undated news hits", async () => {
    let asked = "";
    globalThis.fetch = (async (u: string) => {
      asked = String(u);
      return new Response(JSON.stringify({ results: [
        { url: "https://finance.yahoo.com/quote/WCC/", title: "WCC quote", host: "finance.yahoo.com" },
        { url: "https://investors.wesco.com/news/q3", title: "Wesco reports Q3", description: "Sales up", host: "investors.wesco.com" },
      ] }), { headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
    const hits = await webSearchNews("https://pit.world/api/search", '"WESCO" WCC news', "WCC");
    expect(asked).toBe("https://pit.world/api/search?q=%22WESCO%22%20WCC%20news");
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ url: "https://investors.wesco.com/news/q3", title: "Wesco reports Q3", snippet: "Sales up" });
    expect(hits[0]!.publishedAt).toBeUndefined();
  });

  test("reads a page's own publication date", () => {
    expect(extractPublishedDate('<meta property="article:published_time" content="2026-11-17T08:00:00Z">')).toBe("2026-11-17");
    expect(extractPublishedDate('<script type="application/ld+json">{"datePublished":"2026-10-02T12:00:00-04:00"}</script>')).toBe("2026-10-02");
    expect(extractPublishedDate('<p>x</p><time datetime="2026-09-30">Sept 30</time>')).toBe("2026-09-30");
    expect(extractPublishedDate('<meta name="date" content="2999-01-01">')).toBeUndefined();
    expect(extractPublishedDate("<p>no date</p>")).toBeUndefined();
  });
});
