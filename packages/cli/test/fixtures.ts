// Fixtures and a fake fetch so tests never touch the network.
// File names avoid `.test.`/`.spec.` on purpose: the app's `bun test` at the
// repository root must not pick these node:test files up.

import { Advis0rClient, type FetchLike } from "../src/api.js";

export const NOW = Date.parse("2026-12-02T15:00:00Z");

export const STOCK = {
  ticker: "WCC",
  companyName: "WESCO International, Inc.",
  exchange: "NYSE",
  lastPrice: 328,
  priceTimestamp: "2026-12-01T20:59:53.540Z",
  delayed: true,
  technicalScore: { score: 41.23 },
  overallScore: 57.24,
  confidence: 80,
  classification: "conservative",
  analysis: {
    thesis: "Offline thesis.",
    catalystSummary: ["Offline catalyst"],
    riskSummary: ["Offline risk"],
  },
  aiAnalysis: {
    provider: "c0mpute",
    model: "qwen-test",
    analysis: {
      thesis: "Data center demand drives Wesco&#x27;s raised guidance.",
      catalystSummary: ["Raised 2026 guidance", "Data center growth above 40%", "Record backlog", "Fourth catalyst"],
      riskSummary: ["Utility margin pressure"],
    },
  },
  bars: Array.from({ length: 50 }, (_, i) => ({ t: `2026-10-${String((i % 28) + 1).padStart(2, "0")}`, c: 300 + i })),
  sources: [
    { title: "Old article", publisher: "Old Pub", publishedAt: "2026-01-01" },
    { title: "Newest article", publisher: "New Pub", publishedAt: "2026-12-01" },
    { title: "A", publishedAt: "2026-11-01" },
    { title: "B", publishedAt: "2026-11-02" },
    { title: "C", publishedAt: "2026-11-03" },
    { title: "D", publishedAt: "2026-11-04" },
  ],
  disclaimer: "API disclaimer text.",
  reportGeneratedAt: "2026-12-02T13:00:00Z",
};

export const ROUTES: Record<string, unknown> = {
  "/api/ticker": STOCK,
  "/api/reports": {
    total: 2,
    reports: [
      { ticker: "WCC", companyName: "WESCO", lastPrice: 328, overallScore: 57.2, confidence: 80, generatedAt: "2026-12-02T13:00:00Z" },
      { ticker: "NVDA", companyName: "NVIDIA", lastPrice: 225, overallScore: 66.2, confidence: 80, generatedAt: "2026-08-16T00:00:00Z" },
    ],
  },
  "/api/discover": {
    topic: "uranium",
    horizonQuarters: 2,
    provider: "offline",
    candidates: [{ rank: 1, ticker: "VST", overallScore: 44.7, confidence: 72.5, technicalScore: { score: 40 }, lastPrice: 131, primaryCatalyst: "Power demand" }],
    disclaimer: "x",
  },
  "/api/lookup": { query: "rivian", matches: [{ symbol: "RIVN", name: "Rivian Automotive, Inc.", exchange: "NASDAQ", hasReport: true }] },
  "/api/search": { query: "data center", results: [{ text: "We build data centers.", ticker: "RIOT", event_date: "2026-04-30" }] },
  "/api/signals": { ticker: "WCC", signals: [{ signal_type: "raised_guidance", direction: "positive", strength: 0.9, quote: "We raised guidance.", event_date: "2026-10-29" }] },
  "/api/crypto/assets": { count: 1, assets: [{ symbol: "BTC/USD", name: "Bitcoin", status: "live" }] },
  "/api/crypto/report": {
    symbol: "BTC/USD",
    name: "Bitcoin",
    snapshot: { latestTrade: { price: 59779.7, timestamp: "2026-12-02T13:07:36Z" }, change: { percent: 0.25 } },
    technicalScore: { score: 21 },
    technical: { rsi14: 29.6, trend: "neutral", volatilityRegime: "normal" },
    fundamentals: { marketCap: 1.2e12, marketCapRank: 1 },
    generatedAt: "2026-12-02T13:08:29Z",
  },
};

export interface Recorded {
  urls: URL[];
}

export function fakeClient(routes: Record<string, unknown> = ROUTES): { client: Advis0rClient; calls: Recorded } {
  const calls: Recorded = { urls: [] };
  const fetch: FetchLike = async (input) => {
    const url = new URL(input);
    calls.urls.push(url);
    const body = routes[url.pathname];
    const ok = body !== undefined;
    return {
      ok,
      status: ok ? 200 : 404,
      statusText: ok ? "OK" : "Not Found",
      headers: { get: () => "application/json" },
      text: async () => JSON.stringify(ok ? body : { error: "not found" }),
    };
  };
  return { client: new Advis0rClient({ baseUrl: "https://api.example.test/", fetch }), calls };
}
