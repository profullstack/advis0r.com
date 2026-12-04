import { describe, expect, test } from "bun:test";
import { CryptoAiService, publicError, FAILURE_COOLDOWN_MS, MAX_INFLIGHT, READY_TTL_MS, REGENERATE_AFTER_MS, buildCryptoPrompt, type CryptoAiInput } from "../src/crypto/ai.ts";
import { getPair, SUPPORTED_PAIRS } from "../src/crypto/pairs.ts";
import { renderCryptoPage } from "../src/crypto/page.ts";

const sol = getPair("SOL/USD")!;

const input = (pair = sol): CryptoAiInput => ({
  pair,
  price: 72.34,
  changePct: -0.06,
  analysis: null,
  technical: {
    lastClose: 72.34, trend: "bearish", volatilityRegime: "high", rsi14: 38.2,
    sma: { 20: 80, 50: 95, 200: 140 }, macd: { macd: -2, signal: -1, histogram: -1 },
    momentum: { 20: -9.5, 60: -20, 120: -40 }, deathCross: true,
  } as any,
  fundamentals: { marketCap: 4e10, marketCapRank: 7, circulatingSupply: 5.5e8, maxSupply: null, ath: 294, athDate: "2025-01-19T00:00:00Z", athChangePercent: -75 } as any,
});

const news = [{ title: "Solana validators ship upgrade", url: "https://example.com/a", publisher: "example.com", host: "example.com", tier: "web" as any, snippet: "details" }];

const narrative = {
  thesis: "Solana is in a clear downtrend below all major averages, with a death cross and high volatility, while news points to a network upgrade.",
  catalysts: ["Validator upgrade [N1]"], risks: ["Death cross"], bullCase: "Upgrade lifts usage.", bearCase: "Trend continues.",
  missingData: ["On-chain flows"], evidenceIds: ["N1", "T-cross"],
};

describe("buildCryptoPrompt", () => {
  test("tags every fact and treats news as cited sources", () => {
    const { user, sources } = buildCryptoPrompt(input(), news, new Date("2026-12-02T00:00:00Z"));
    expect(user).toContain("[M1] Last price 72.34 USD");
    expect(user).toContain("[T-rsi] RSI(14) 38.2.");
    expect(user).toContain("[T-cross] Death cross");
    expect(user).toContain("[F-cap] Market cap 40,000,000,000 USD, rank 7.");
    expect(user).toContain("[N1] News (example.com): Solana validators ship upgrade");
    expect(sources).toEqual([{ id: "N1", title: news[0]!.title, url: news[0]!.url, publisher: "example.com" }]);
  });

  test("says when there is no news", () => {
    expect(buildCryptoPrompt(input(), []).user).toContain("No recent news coverage");
  });
});

describe("CryptoAiService", () => {
  test("pending, then ready and cached for the TTL", async () => {
    let now = 1_000_000;
    let calls = 0;
    const svc = new CryptoAiService({
      gather: async (p) => input(p),
      searchNews: async () => news,
      generate: async () => { calls++; return { narrative, provider: "c0mpute", model: "qwen" }; },
      now: () => now,
    });
    expect(svc.peek(sol.symbol).status).toBe("none");
    expect(svc.request(sol).status).toBe("pending");
    expect(svc.request(sol).status).toBe("pending"); // deduped
    const done = await svc.settle(sol.symbol);
    expect(done.status).toBe("ready");
    if (done.status !== "ready") throw new Error();
    expect(done.ai.provider).toBe("c0mpute");
    expect(done.ai.sources[0]!.cited).toBe(true);
    expect(calls).toBe(1);
    now += READY_TTL_MS + 1;
    expect(svc.peek(sol.symbol).status).toBe("none");
  });

  test("a failure cools down instead of retrying on every request", async () => {
    let now = 0;
    const svc = new CryptoAiService({
      gather: async (p) => input(p),
      searchNews: async () => [],
      generate: async () => { throw new Error("no free inference slot"); },
      now: () => now,
    });
    svc.request(sol);
    const st = await svc.settle(sol.symbol);
    expect(st.status).toBe("failed");
    expect(svc.request(sol).status).toBe("failed");
    now += FAILURE_COOLDOWN_MS + 1;
    expect(svc.request(sol).status).toBe("pending");
  });

  test("caps jobs in flight across pairs", () => {
    const svc = new CryptoAiService({
      gather: () => new Promise(() => {}),
      searchNews: async () => [],
    });
    const pairs = SUPPORTED_PAIRS.slice(0, MAX_INFLIGHT + 1);
    const states = pairs.map((p) => svc.request(p).status);
    expect(states.slice(0, MAX_INFLIGHT).every((s) => s === "pending")).toBe(true);
    expect(states[MAX_INFLIGHT]).toBe("busy");
  });
});

describe("crypto page AI section", () => {
  const base = { pair: sol, bars: [], analysis: null, caveats: [], fetchedAt: "2026-12-02T00:00:00Z" };

  test("offers the button and script when nothing is cached", () => {
    const html = renderCryptoPage({ ...base, ai: { status: "none" } }, { appUrl: "https://x.test" });
    expect(html).toContain('id="ai-read"');
    expect(html).toContain("data-ai-run");
    expect(html).toContain('src="/crypto-ai.js"');
  });

  test("renders a cached read server-side, escaped, with a Regenerate button", () => {
    const ai = { ...narrative, thesis: narrative.thesis + " <b>x</b>", symbol: sol.symbol, provider: "c0mpute", model: "qwen", generatedAt: "2026-12-02T00:00:00Z", sources: [{ id: "N1", title: "T", url: "https://example.com/a", publisher: "example.com", cited: true }] };
    const html = renderCryptoPage({ ...base, ai: { status: "ready", ai, regenerateAt: "2026-12-02T00:10:00Z" } }, { appUrl: "https://x.test" });
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(html).toContain("Validator upgrade");
    expect(html).toContain('href="https://example.com/a"');
    expect(html).toContain("data-ai-regen");
    expect(html).not.toContain("data-ai-run");
  });

  test("no AI controls when AI is not configured", () => {
    const html = renderCryptoPage(base, { appUrl: "https://x.test" });
    expect(html).not.toContain("data-ai-run");
    expect(html).not.toContain("data-ai-regen");
    expect(html).not.toContain("crypto-ai.js");
  });
});

test("publicError hides key fragments", () => {
  const msg = publicError(new Error("openai: 401 Incorrect API key provided: sk-proj-abc123****************xyz"));
  expect(msg).not.toContain("sk-proj");
  expect(msg).toContain("[key]");
});

describe("regenerate", () => {
  test("too soon returns the cached read; after the window it reruns", async () => {
    let now = 0;
    let calls = 0;
    const svc = new CryptoAiService({
      gather: async (p) => input(p),
      searchNews: async () => [],
      generate: async () => { calls++; return { narrative, provider: "c0mpute", model: `m${calls}` }; },
      now: () => now,
    });
    svc.request(sol);
    await svc.settle(sol.symbol);
    now += 60_000;
    const early = svc.request(sol, { regenerate: true });
    expect(early.status).toBe("ready");
    expect(calls).toBe(1);
    now += REGENERATE_AFTER_MS;
    expect(svc.request(sol, { regenerate: true }).status).toBe("pending");
    const done = await svc.settle(sol.symbol);
    expect(done.status === "ready" && done.ai.model).toBe("m2");
  });

  test("a failed regeneration keeps the previous read", async () => {
    let now = 0;
    let fail = false;
    const svc = new CryptoAiService({
      gather: async (p) => input(p),
      searchNews: async () => [],
      generate: async () => { if (fail) throw new Error("no slot"); return { narrative, provider: "c0mpute", model: "first" }; },
      now: () => now,
    });
    svc.request(sol);
    await svc.settle(sol.symbol);
    fail = true;
    now += REGENERATE_AFTER_MS;
    svc.request(sol, { regenerate: true });
    const after = await svc.settle(sol.symbol);
    expect(after.status === "ready" && after.ai.model).toBe("first");
  });
});
