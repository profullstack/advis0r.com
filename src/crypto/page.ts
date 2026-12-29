/**
 * Server-rendered crypto pages: `/crypto/<PAIR>`.
 *
 * Same reasoning as the stock report pages, and the same chrome — a URL that
 * renders without running JavaScript is what makes a link shareable into a
 * chat, an email, or a search index. The interactive candlestick view is a
 * progressive enhancement, not the only way to see the data.
 *
 * One deliberate difference from the stock page: a stock report is a *stored
 * snapshot* and says when it was taken. Crypto trades 24/7 and is rendered
 * live on each request, so this page states the fetch time instead. Neither
 * page ever shows a stale price wearing the costume of a live one.
 */
import { CRYPTO_DISCLAIMER } from "../compliance.ts";
import { escapeHtml, escapeXml } from "../util/html.ts";
import { absoluteTime, num, shell, sparkline } from "../reports/page.ts";
import type { CryptoAnalysis } from "./analysis.ts";
import type { CryptoAiRead, CryptoAiState } from "./ai.ts";
import type { CryptoOrderbook, CryptoSnapshot } from "./client.ts";
import type { AssetFundamentals } from "./fundamentals.ts";
import type { CryptoPerformance } from "./performance.ts";
import type { CryptoPair } from "./pairs.ts";
import type { MarketBar, TechnicalIndicatorSet, TechnicalScore } from "../types.ts";

const e = escapeHtml;

/**
 * Crypto spans $0.00001 to $60,000; the equity formatter's 2dp renders the
 * bottom of that range as "$0.00". Precision scales with magnitude instead.
 */
export function cryptoMoney(n: unknown): string {
  const v = Number(n);
  if (n == null || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  const dp = a >= 1000 ? 2 : a >= 1 ? 4 : a >= 0.01 ? 5 : 8;
  return `$${v.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
}

/*
 * The pair page uses the app's own markup (the stock detail view in
 * public/app.js: dl-head, chartbox, dl-section, grid2/kv, chips, thesis) and
 * the app's top bar, so a crypto pair and a stock look like the same product.
 * Everything is server-rendered; /charts.js only upgrades the static chart to
 * the interactive candlestick, RSI and MACD panes.
 */
const kv = (k: string, v: string, cls = "") =>
  `<div class="kv"><div class="k">${e(k)}</div><div class="v ${cls}">${v}</div></div>`;

const chips = (items: string[], cls: string, mark: string): string =>
  !items.length
    ? ""
    : `<div class="chips">${items.slice(0, 8).map((x) => `<span class="chip ${cls}">${mark} ${e(x)}</span>`).join("")}</div>`;

const section = (title: string, inner: string, extra = "") =>
  `<div class="dl-section"${extra}><h3 class="an-head">${title}</h3>${inner}</div>`;

const note = (html: string) => `<p class="src-note">${html}</p>`;

export interface CryptoPageData {
  pair: CryptoPair;
  snapshot?: CryptoSnapshot;
  bars: MarketBar[];
  technical?: TechnicalIndicatorSet;
  technicalScore?: TechnicalScore;
  analysis: CryptoAnalysis | null;
  performance?: CryptoPerformance;
  /** Market cap / supply / ATH. Null when the second source was unreachable. */
  fundamentals?: AssetFundamentals | null;
  /** Top of book, when the upstream returned one. */
  orderbook?: CryptoOrderbook;
  /** Cached AI read state; undefined hides the AI controls (AI not configured). */
  ai?: CryptoAiState;
  caveats: readonly string[];
  fetchedAt: string;
  /** Set when market data could not be reached, so the page can say so. */
  marketError?: string;
}

export interface CryptoPageOptions {
  appUrl: string;
  now?: Date;
}

const signed = (n: number, dp = 2) => `${n >= 0 ? "+" : ""}${n.toFixed(dp)}%`;

/** Compact currency for figures in the billions. */
function bigMoney(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const a = Math.abs(n);
  if (a >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  return cryptoMoney(n);
}

/** Supply counts are token units, not currency. */
function tokens(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const a = Math.abs(n);
  if (a >= 1e12) return `${(n / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
}

/**
 * Market cap, supply and all-time high: the one section sourced from
 * CoinGecko rather than Alpaca, and labelled as such.
 */
function fundamentalsSection(f: AssetFundamentals | null, base: string): string {
  const title = "Supply &amp; valuation";
  if (!f) {
    return section(title, note("Unavailable right now: this is the one figure set that does not come from the market-data feed, and its source could not be reached. Nothing is estimated in the meantime."));
  }
  if (f.unavailableReason) {
    return section(title, note(`Not shown for ${e(base)}: ${e(f.unavailableReason)}. A market capitalisation cannot be computed without a circulating supply, and estimating one would be a guess presented as a fact.`));
  }
  const pctFromAth = f.athChangePercent != null ? signed(f.athChangePercent) : "—";
  return section(
    `${title} <span class="badge conservative">CoinGecko</span>`,
    `<div class="grid2">
      ${kv("Market cap", bigMoney(f.marketCap))}
      ${kv("Rank", f.marketCapRank != null ? `#${f.marketCapRank}` : "—")}
      ${kv("Fully diluted", bigMoney(f.fullyDilutedValuation))}
      ${kv("Circulating supply", `${tokens(f.circulatingSupply)} ${e(base)}`)}
      ${kv("Total supply", `${tokens(f.totalSupply)} ${e(base)}`)}
      ${kv("Max supply", f.maxSupply == null ? "uncapped" : `${tokens(f.maxSupply)} ${e(base)}`)}
      ${kv("All-time high", `${cryptoMoney(f.ath)}${f.athDate ? ` <span class="rp-when">${e(String(f.athDate).slice(0, 10))}</span>` : ""}`)}
      ${kv("From ATH", pctFromAth, f.athChangePercent != null && f.athChangePercent < 0 ? "neg" : "")}
      ${kv("24h volume (all venues)", bigMoney(f.volume24h))}
    </div>
    ${note(`Source: CoinGecko${f.lastUpdated ? `, as of ${e(absoluteTime(f.lastUpdated))}` : ""}. Market-wide figures; every other number here comes from Alpaca's US venue, so the 24h volume above is not comparable to the venue volume under Market.`)}`,
  );
}

/** Multi-period performance. */
function performanceSection(p: CryptoPerformance | undefined, quote: string): string {
  if (!p) return "";
  const cells = p.changes
    .map((c) => kv(c.label, c.percent == null ? "—" : signed(c.percent), c.percent == null ? "" : c.percent >= 0 ? "pos" : "neg"))
    .join("");
  const thin = p.changes.some((c) => c.percent == null);
  return section(
    "Performance",
    `<div class="grid2">${cells}
      ${kv("52-week high", `${cryptoMoney(p.high52)}${p.high52At ? ` <span class="rp-when">${e(p.high52At)}</span>` : ""}`)}
      ${kv("52-week low", `${cryptoMoney(p.low52)}${p.low52At ? ` <span class="rp-when">${e(p.low52At)}</span>` : ""}`)}
      ${kv(`Session volume (${e(quote)})`, p.volumeQuote == null ? "—" : cryptoMoney(p.volumeQuote))}
      ${kv("Daily bars", String(p.barCount))}
    </div>
    ${thin ? note("A period showing “—” has less history than it needs. Measuring it from the oldest bar available would report a change over a window that does not exist.") : ""}
    ${note("Prices and volume in this section are Alpaca's US venue. Market-wide figures are under Supply &amp; valuation.")}`,
  );
}

/** Top of book. */
function orderbookSection(ob: CryptoOrderbook | undefined): string {
  if (!ob || (!ob.bids?.length && !ob.asks?.length)) return "";
  const side = (levels: Array<{ price: number; size: number }>, cls: string) =>
    levels.slice(0, 8)
      .map((l) => `<div class="ob-row ${cls}"><span class="ob-p">${cryptoMoney(l.price)}</span><span class="ob-s">${num(l.size, 4)}</span></div>`)
      .join("");
  return section(
    "Order book",
    `<div class="obgrid">
      <div><div class="ob-head">Bids</div>${side(ob.bids ?? [], "bid")}</div>
      <div><div class="ob-head">Asks</div>${side(ob.asks ?? [], "ask")}</div>
    </div>
    ${note(`Top of book as of ${e(String(ob.timestamp ?? "").slice(11, 19))} UTC. A book moves continuously; this one is as of page load, not live.`)}`,
  );
}

/** The AI read's body; /crypto-ai.js swaps this area while a run is going. */
export function aiReadBody(ai: CryptoAiRead): string {
  const cited = ai.sources.filter((s) => s.cited);
  const shown = cited.length ? cited : ai.sources;
  return `<p class="thesis">${e(ai.thesis)}</p>
    ${ai.catalysts.length ? `<div class="an-sub">Catalysts</div>${chips(ai.catalysts, "pos", "▲")}` : ""}
    ${ai.risks.length ? `<div class="an-sub">Risks</div>${chips(ai.risks, "neg", "▼")}` : ""}
    ${ai.bullCase || ai.bearCase ? `<div class="an-sub">Scenarios</div><p class="thesis">${ai.bullCase ? `<span class="sig-dir positive">Bull:</span> ${e(ai.bullCase)}` : ""}${ai.bullCase && ai.bearCase ? "<br>" : ""}${ai.bearCase ? `<span class="sig-dir negative">Bear:</span> ${e(ai.bearCase)}` : ""}</p>` : ""}
    ${ai.missingData.length ? `<div class="an-sub">Missing data</div>${note(ai.missingData.map(e).join(" · "))}` : ""}
    ${shown.length ? `<div class="an-sub">Sources</div><ul class="ai-sources">${shown.map((s) => `<li><a href="${e(s.url)}" rel="nofollow noopener" target="_blank">${e(s.title)}</a> <span class="dim">${e(s.publisher)}</span></li>`).join("")}</ul>` : ""}
    ${note(`Written by ${e(ai.provider)} (${e(ai.model)}) at ${e(absoluteTime(ai.generatedAt))} from the figures on this page and recent coverage. Prose only: every number here is computed, not generated.`)}`;
}

/** The deterministic read, shown until (or instead of) an AI read. */
function deterministicBody(a: CryptoAnalysis): string {
  return `<p class="thesis">${e(a.thesis)}</p>
    <div class="grid2">
      ${kv("Technical score", a.technicalScore != null ? `${Math.round(a.technicalScore)}/100` : "—")}
      ${kv("Indicators read", a.basedOn.length ? e(a.basedOn.join(", ")) : "—")}
    </div>
    ${a.supportSummary.length ? `<div class="an-sub">Constructive</div>${chips(a.supportSummary, "pos", "▲")}` : ""}
    ${a.riskSummary.length ? `<div class="an-sub">Cautionary</div>${chips(a.riskSummary, "neg", "▼")}` : ""}
    <div class="an-sub">What this cannot see</div>
    <ul class="ai-sources">${a.missingData.map((x) => `<li>${e(x)}</li>`).join("")}</ul>`;
}

/**
 * One Analysis block, like the stock view's: the AI read when there is one
 * (badge names the provider, Regenerate button), else the deterministic read
 * with "Analyze with AI". The id/data-* hooks are what /crypto-ai.js drives.
 */
function analysisBlock(pair: CryptoPair, a: CryptoAnalysis | null, state: CryptoAiState | undefined): string {
  const ready = state?.status === "ready" ? state.ai : null;
  const head = ready
    ? `<span class="badge audio">✨ AI · ${e(ready.provider)}:${e(ready.model)}</span>`
    : `<span class="badge conservative">offline · deterministic</span>`;
  const btn = !state
    ? ""
    : ready
      ? `<button type="button" class="sharpen-btn" data-ai-regen data-regen-at="${e(state.status === "ready" ? state.regenerateAt : "")}">↻ Regenerate</button>`
      : `<button type="button" class="sharpen-btn" data-ai-run>✨ Analyze with AI</button>`;
  const pending = state?.status === "pending"
    ? note("An AI read is being written now. c0mpute goes first and can queue, so this can take a few minutes.")
    : "";
  const body = ready
    ? aiReadBody(ready)
    : a
      ? pending + deterministicBody(a)
      : note("Not enough price history to compute indicators for this pair yet, so there is nothing to analyze. Nothing is inferred in the meantime.");
  return `<div class="dl-section" id="ai-read" data-symbol="${e(pair.slug)}" data-status="${e(state?.status ?? "none")}">
    <h3 class="an-head">Analysis ${head} <span class="an-spacer"></span> ${btn}</h3>
    <div data-ai-body>${body}</div>
  </div>`;
}

/** Bars for /charts.js, in the {t,o,h,l,c,v} shape the stock view uses. */
function chartBars(bars: MarketBar[]): string {
  const rows = bars.map((b) => ({ t: String(b.timestamp).slice(0, 10), o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume }));
  // Inside <script>: escape "<" so no value can close the tag.
  return JSON.stringify(rows).replace(/</g, "\\u003c");
}

/** The app's chrome (top bar + tabs) around a server-rendered page. */
function appShell(meta: { title: string; description: string; canonical: string; jsonLd?: unknown }, body: string, active: string): string {
  const tab = (view: string, label: string) =>
    `<a href="/${view}"${view === active ? ` class="active" aria-current="page"` : ""}>${label}</a>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0a0e14">
<title>${e(meta.title)}</title>
<meta name="description" content="${e(meta.description)}">
<link rel="canonical" href="${e(meta.canonical)}">
<meta property="og:type" content="article">
<meta property="og:title" content="${e(meta.title)}">
<meta property="og:description" content="${e(meta.description)}">
<meta property="og:url" content="${e(meta.canonical)}">
<meta property="og:site_name" content="advis0r.com">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${e(meta.title)}">
<meta name="twitter:description" content="${e(meta.description)}">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/icon-192.png">
<link rel="stylesheet" href="/styles.css">
${meta.jsonLd ? `<script type="application/ld+json">${JSON.stringify(meta.jsonLd).replace(/</g, "\\u003c")}</script>` : ""}
</head>
<body>
<header class="topbar">
  <a class="brand" href="/"><img src="/icon.svg" alt="" width="28" height="28"><span>advis0r<span class="dim">.com</span></span></a>
  <nav class="tabs">
    ${tab("discover", "Discover")}${tab("watchlist", "Watchlist")}${tab("search", "Search")}${tab("signals", "Signals")}${tab("crypto", "Crypto")}${tab("about", "About")}${tab("pricing", "Pricing")}
  </nav>
</header>
<main>
${body}
</main>
<!--pfs-footer-->
</body>
</html>`;
}

export function renderCryptoPage(data: CryptoPageData, opts: CryptoPageOptions): string {
  const { pair, snapshot: s, technical: t, analysis } = data;
  const base = opts.appUrl.replace(/\/$/, "");
  const canonical = `${base}/crypto/${pair.slug}`;

  const price = s?.latestTrade?.price ?? s?.dailyBar?.close ?? data.bars.at(-1)?.close ?? null;
  const prev = s?.prevDailyBar?.close ?? null;
  const changePct = price != null && prev ? ((price - prev) / prev) * 100 : null;
  const q = s?.latestQuote;
  const mid = q ? (q.askPrice + q.bidPrice) / 2 : null;
  const spreadBps = q && mid ? ((q.askPrice - q.bidPrice) / mid) * 10_000 : null;

  const ready = data.ai?.status === "ready" ? data.ai.ai : null;
  const lead = ready?.thesis ?? analysis?.thesis;
  const description = lead
    ? `${pair.symbol}: ${lead.slice(0, 180)}`
    : `Live ${pair.name} (${pair.symbol}) price, technical indicators and order book from Alpaca's US crypto venue.`;

  // Static chart for no-JS readers and crawlers; /charts.js replaces it.
  const sparkBars = data.bars.map((b) => ({ t: String(b.timestamp).slice(0, 10), c: b.close }));
  const hasBars = data.bars.length >= 2;

  const body = `
<article class="detail-page">
  <div class="dl-head">
    <div>
      <span class="tkr">${e(pair.symbol)}</span> <span class="badge conservative">crypto</span>
      <div class="cname">${e(pair.name)} · Alpaca US crypto venue</div>
    </div>
    <div class="dl-price">
      <div class="p">${cryptoMoney(price)}</div>
      <div class="sub">${changePct != null ? `<span class="sig-dir ${changePct >= 0 ? "positive" : "negative"}">${changePct >= 0 ? "+" : ""}${changePct.toFixed(2)}%</span> · ` : ""}live · trades 24/7</div>
    </div>
  </div>
  <div class="rp-meta"><span>Fetched <strong>${e(absoluteTime(data.fetchedAt))}</strong>. Rendered live on request: crypto has no market close, so there is no daily snapshot to store. <a href="/crypto">All crypto pairs</a></span></div>
  ${data.marketError ? note(`Market data was unavailable for part of this page (${e(data.marketError)}).`) : ""}

  <div class="chartbox">
    <div id="lwc-price" class="lwchart">${sparkline(sparkBars as any, { format: cryptoMoney })}</div>
    <div class="legend"><span><i style="background:#22c55e"></i>Candles</span><span><i style="background:#4c8dff"></i>SMA20</span><span><i style="background:#ffb454"></i>SMA50</span><span><i style="background:rgba(150,160,190,.8)"></i>Bollinger 20/2</span><span><i style="background:rgba(76,141,255,.34)"></i>Vol profile</span><span><i style="background:rgba(255,180,84,.8)"></i>POC</span><span><i style="background:rgba(34,197,94,.55)"></i>Support</span><span><i style="background:rgba(248,113,113,.55)"></i>Resistance</span></div>
  </div>
  ${hasBars ? `<div class="chartbox js-only">
    <div id="lwc-rsi" class="lwchart rsi"></div>
    <div class="legend"><span><i style="background:#c48dff"></i>RSI(14)</span><span>oversold 30 · overbought 70</span></div>
  </div>
  <div class="chartbox js-only">
    <div id="lwc-macd" class="lwchart macd"></div>
    <div class="legend"><span><i style="background:#4c8dff"></i>MACD</span><span><i style="background:#ffb454"></i>Signal</span><span><i style="background:rgba(120,120,140,.6)"></i>Histogram</span><span>12 / 26 / 9</span></div>
  </div>` : ""}

  ${section("Technical", `<div class="grid2">
      ${kv("Trend", e(t?.trend ?? "—"), t?.trend === "bullish" ? "pos" : t?.trend === "bearish" ? "neg" : "")}
      ${kv("Tech score", data.technicalScore?.score != null ? `${Math.round(data.technicalScore.score)}/100` : "—")}
      ${kv("RSI(14)", num(t?.rsi14, 1))}
      ${kv("SMA 20/50/200", `${num(t?.sma?.[20])} / ${num(t?.sma?.[50])} / ${num(t?.sma?.[200])}`)}
      ${kv("MACD", num(t?.macd?.macd, 3))}
      ${kv("ATR(14)", num(t?.atr14, 3))}
      ${kv("Mom 20/60/120d", `${num(t?.momentum?.[20], 1)}% / ${num(t?.momentum?.[60], 1)}% / ${num(t?.momentum?.[120], 1)}%`)}
      ${kv("From 52w high", t?.distanceFrom52WeekHigh != null ? `${num(t.distanceFrom52WeekHigh, 1)}%` : "—")}
      ${kv("Golden cross", t?.goldenCross ? "yes" : "no", t?.goldenCross ? "pos" : "")}
      ${kv("Volatility", e(t?.volatilityRegime ?? "—"))}
    </div>
    ${data.caveats.length ? note(data.caveats.map(e).join(" ")) : ""}`)}

  ${section("Market", `<div class="grid2">
      ${kv("Last trade", cryptoMoney(s?.latestTrade?.price))}
      ${kv("Bid", cryptoMoney(q?.bidPrice))}
      ${kv("Ask", cryptoMoney(q?.askPrice))}
      ${kv("Mid", cryptoMoney(mid))}
      ${kv("Spread", spreadBps != null ? `${spreadBps.toFixed(1)} bps` : "—")}
      ${kv("Day high", cryptoMoney(s?.dailyBar?.high))}
      ${kv("Day low", cryptoMoney(s?.dailyBar?.low))}
      ${kv("Previous close", cryptoMoney(prev))}
      ${kv("Venue volume", num(s?.dailyBar?.volume, 4))}
    </div>`)}

  ${performanceSection(data.performance, pair.quote)}

  ${fundamentalsSection(data.fundamentals ?? null, pair.base)}

  ${analysisBlock(pair, analysis, data.ai)}

  ${orderbookSection(data.orderbook)}

  ${note(`Price data: Alpaca US crypto venue (real-time). Supply: CoinGecko. Indicators computed locally from daily bars; the AI read is prose only. JSON for this pair: <a href="/api/crypto/${e(pair.slug)}">/api/crypto/${e(pair.slug)}</a>.`)}
  <div class="disclaimer">${e(CRYPTO_DISCLAIMER)}</div>
</article>
${hasBars ? `<script type="application/json" id="pair-bars">${chartBars(data.bars)}</script>
<script src="/vendor/lightweight-charts.js" defer></script>
<script src="/charts.js" defer></script>
<script src="/crypto-page.js" defer></script>` : ""}
${data.ai ? `<script src="/crypto-ai.js" defer></script>` : ""}`;

  return appShell(
    {
      title: `${pair.symbol} — ${pair.name} price & technicals | advis0r.com`,
      description,
      canonical,
      jsonLd: {
        "@context": "https://schema.org",
        "@type": "FinancialProduct",
        name: `${pair.name} (${pair.symbol})`,
        category: "Cryptocurrency",
        url: canonical,
      },
    },
    body,
    "crypto",
  );
}

/**
 * `/crypto` — every supported pair, linked. Prices are best-effort: the page
 * is useful as a directory even when the upstream is down, so a missing price
 * renders as a dash rather than failing the request.
 */
export function renderCryptoIndexPage(
  pairs: CryptoPair[],
  prices: Map<string, { price: number; changePct: number | null }>,
  opts: CryptoPageOptions,
): string {
  const base = opts.appUrl.replace(/\/$/, "");
  const byQuote = new Map<string, CryptoPair[]>();
  for (const p of pairs) {
    (byQuote.get(p.quote) ?? byQuote.set(p.quote, []).get(p.quote)!).push(p);
  }

  const row = (p: CryptoPair) => {
    const q = prices.get(p.symbol);
    const chg = q?.changePct;
    return `<li class="rp-row">
      <a class="rp-row-tick" href="/crypto/${e(p.slug)}">${e(p.symbol)}</a>
      <span class="rp-row-name">${e(p.name)}</span>
      <span class="rp-row-score">${q ? cryptoMoney(q.price) : "—"}</span>
      <span class="rp-row-when ${chg == null ? "" : chg >= 0 ? "pos" : "neg"}">${
        chg == null ? "" : `${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%`
      }</span>
    </li>`;
  };

  const sections = [...byQuote.entries()]
    .sort(([a], [b]) => (a === "USD" ? -1 : b === "USD" ? 1 : a.localeCompare(b)))
    .map(
      ([quote, list]) =>
        `<section class="rp-section"><h2>Quoted in ${e(quote)} <span class="rp-count">${list.length}</span></h2>
         <ul class="rp-list">${list.map(row).join("")}</ul></section>`,
    )
    .join("");

  const body = `<article class="rp-report">
    <header class="rp-head">
      <div class="rp-id">
        <h1>Crypto</h1>
        <p class="rp-company">${pairs.length} pairs · Alpaca US crypto venue · trades 24/7</p>
      </div>
    </header>
    <p class="rp-stamp">
      Every pair links to a live page with price, technicals and analysis.
      <a class="rp-open" href="/#crypto">Open the interactive grid ↗</a>
    </p>
    ${sections}
    <p class="rp-note">JSON for this directory: <a href="/api/crypto/assets">/api/crypto/assets</a>.</p>
    <p class="rp-disclaimer">${e(CRYPTO_DISCLAIMER.replace(/\s+/g, " "))}</p>
  </article>`;

  return shell(
    {
      title: "Crypto prices & technicals | advis0r.com",
      description: `Live prices, technical indicators and analysis for ${pairs.length} crypto pairs.`,
      canonical: `${base}/crypto`,
    },
    body,
  );
}

/** Shown when the pair is not one Alpaca serves. */
export function renderMissingCryptoPage(
  raw: string,
  suggestion: CryptoPair | undefined,
  opts: CryptoPageOptions,
): string {
  const base = opts.appUrl.replace(/\/$/, "");
  const body = `<article class="rp-report rp-missing">
    <h1>${e(raw)}</h1>
    <p class="rp-company">Not a crypto pair advis0r covers.</p>
    ${suggestion ? `<p class="rp-thesis">Did you mean <a href="/crypto/${e(suggestion.slug)}">${e(suggestion.symbol)}</a> (${e(suggestion.name)})?</p>` : ""}
    <p><a class="rp-open" href="/api/crypto/assets">See every supported pair</a> · <a class="rp-open" href="/#crypto">Browse the crypto tab</a></p>
  </article>`;
  return shell(
    {
      title: `${raw} — not a supported crypto pair | advis0r.com`,
      description: `advis0r.com does not cover ${raw}.`,
      canonical: `${base}/crypto/${encodeURIComponent(raw)}`,
      robots: "noindex",
    },
    body,
  );
}

/** Sitemap entries for every supported pair, so the pages are discoverable. */
export function cryptoSitemapEntries(pairs: CryptoPair[], appUrl: string): string {
  const base = appUrl.replace(/\/$/, "");
  return pairs
    .map(
      (p) =>
        `<url><loc>${escapeXml(base)}/crypto/${escapeXml(p.slug)}</loc>` +
        `<changefreq>hourly</changefreq><priority>0.6</priority></url>`,
    )
    .join("");
}
