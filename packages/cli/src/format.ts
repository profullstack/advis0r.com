// Human renderers. Pure functions from API JSON to text, so they are tested
// without a network or a TTY. Compact by design: no bars, no charts.

import {
  DISCLAIMER,
  type CryptoAssets,
  type CryptoReport,
  type DiscoverResult,
  type LookupResult,
  type ReportsIndex,
  type SearchResult,
  type SignalsResult,
  type StockReport,
} from "./api.js";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** The API stores some quotes HTML-escaped; a terminal wants the characters. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

export function clean(s: unknown): string {
  return decodeEntities(String(s ?? "")).replace(/\s+/g, " ").trim();
}

export function truncate(s: string, max: number): string {
  if (max <= 0) return "";
  return s.length <= max ? s : s.slice(0, Math.max(0, max - 1)) + "…";
}

export function num(n: unknown, digits = 1): string {
  return typeof n === "number" && Number.isFinite(n) ? n.toFixed(digits) : "-";
}

export function price(n: unknown): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return "-";
  const digits = n >= 1000 ? 2 : n >= 1 ? 2 : 6;
  return "$" + n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function compact(n: unknown): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return "-";
  const abs = Math.abs(n);
  for (const [v, suffix] of [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ] as const) {
    if (abs >= v) return (n / v).toFixed(2) + suffix;
  }
  return n.toFixed(0);
}

/** "3h ago", "2d ago". `now` is injectable so tests are deterministic. */
export function age(iso: unknown, now: number = Date.now()): string {
  if (typeof iso !== "string") return "-";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "-";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

/** "2026-12-01 20:59Z": minute precision is plenty for a terminal. */
export function stamp(iso: unknown): string {
  if (typeof iso !== "string") return "-";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return String(iso);
  return new Date(t).toISOString().slice(0, 16).replace("T", " ") + "Z";
}

export function width(): number {
  const cols = process.stdout.columns;
  return typeof cols === "number" && cols > 40 ? Math.min(cols, 140) : 100;
}

export interface Column<Row> {
  title: string;
  value: (row: Row) => string;
  align?: "left" | "right";
  /** Columns marked flex absorb whatever width is left, truncating. */
  flex?: boolean;
}

/** A plain, aligned text table that fits `maxWidth`. */
export function table<Row>(rows: Row[], columns: Column<Row>[], maxWidth = width()): string {
  const cells = rows.map((r) => columns.map((c) => clean(c.value(r))));
  const widths = columns.map((c, i) => Math.max(c.title.length, ...cells.map((row) => row[i]!.length)));
  const gap = 2;
  const fixed = columns.reduce((sum, c, i) => sum + (c.flex ? 0 : widths[i]!), 0) + gap * (columns.length - 1);
  const flexCount = columns.filter((c) => c.flex).length;
  if (flexCount > 0) {
    const room = Math.max(10, Math.floor((maxWidth - fixed) / flexCount));
    columns.forEach((c, i) => {
      if (c.flex) widths[i] = Math.min(widths[i]!, room);
    });
  }
  const line = (values: string[]) =>
    values
      .map((v, i) => {
        const w = widths[i]!;
        const t = truncate(v, w);
        return columns[i]!.align === "right" ? t.padStart(w) : t.padEnd(w);
      })
      .join(" ".repeat(gap))
      .trimEnd();
  const header = line(columns.map((c) => c.title));
  const rule = widths.map((w) => "-".repeat(w)).join(" ".repeat(gap));
  return [header, rule, ...cells.map(line)].join("\n");
}

/** Wrap prose to `w` columns with a hanging indent. */
export function wrap(text: string, w: number, indent = ""): string {
  const words = clean(text).split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const word of words) {
    if (cur && (cur + " " + word).length > w - indent.length) {
      lines.push(cur);
      cur = word;
    } else {
      cur = cur ? cur + " " + word : word;
    }
  }
  if (cur) lines.push(cur);
  return lines.map((l, i) => (i === 0 ? l : indent + l)).join("\n");
}

export function footer(): string {
  return `\n\n${DISCLAIMER}`;
}

/** --json mode: the raw payload, with the disclaimer guaranteed present once. */
export function withDisclaimer(data: unknown): unknown {
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const obj = data as Record<string, unknown>;
    return typeof obj.disclaimer === "string" && obj.disclaimer ? obj : { ...obj, disclaimer: DISCLAIMER };
  }
  return { data, disclaimer: DISCLAIMER };
}

const LABEL = 12;
const kv = (label: string, value: string) => label.padEnd(LABEL) + value;

export function renderStock(r: StockReport, opts: { now?: number; width?: number } = {}): string {
  const w = opts.width ?? width();
  const now = opts.now ?? Date.now();
  const ai = r.aiAnalysis ?? null;
  const aiA = ai?.analysis;
  const base = r.analysis ?? {};
  const thesis = aiA?.thesis || base.thesis || "";
  const catalysts = (aiA?.catalystSummary?.length ? aiA.catalystSummary : base.catalystSummary) ?? [];
  const risks = (aiA?.riskSummary?.length ? aiA.riskSummary : base.riskSummary) ?? [];
  const sources = [...(r.sources ?? [])]
    .sort((a, b) => String(b.publishedAt ?? "").localeCompare(String(a.publishedAt ?? "")))
    .slice(0, 5);
  const bullet = (s: string, mark: string) => `  ${mark} ${truncate(clean(s), w - 4)}`;

  const out: string[] = [];
  out.push(`${r.ticker}  ${clean(r.companyName ?? "")}${r.exchange ? ` (${r.exchange})` : ""}`);
  out.push(
    kv(
      "Price",
      `${price(r.lastPrice)}${r.delayed ? "  delayed" : ""}${r.priceTimestamp ? `  as of ${stamp(r.priceTimestamp)}` : ""}`,
    ),
  );
  out.push(
    kv(
      "Score",
      `${num(r.overallScore)}/100  confidence ${num(r.confidence, 0)}%  technical ${num(r.technicalScore?.score)}  ${r.classification ?? ""}`.trimEnd(),
    ),
  );
  out.push(kv("AI", ai?.provider ? `${ai.provider}${ai.model ? ` / ${ai.model}` : ""}` : "offline (deterministic)"));
  if (thesis) out.push(kv("Thesis", wrap(thesis, w, " ".repeat(LABEL))));
  if (catalysts.length) {
    out.push("Catalysts");
    for (const c of catalysts.slice(0, 3)) out.push(bullet(c, "+"));
  }
  if (risks.length) {
    out.push("Risks");
    for (const c of risks.slice(0, 3)) out.push(bullet(c, "-"));
  }
  if (sources.length) {
    out.push(`Sources (newest ${sources.length} of ${r.sources?.length ?? sources.length})`);
    for (const s of sources) {
      const head = `  ${String(s.publishedAt ?? "").slice(0, 10).padEnd(10)}  `;
      const who = s.publisher ? `${clean(s.publisher)}: ` : "";
      out.push(head + truncate(who + clean(s.title ?? s.url ?? ""), w - head.length));
    }
  }
  out.push(kv("Report", r.reportGeneratedAt ? `${age(r.reportGeneratedAt, now)} (${stamp(r.reportGeneratedAt)})` : "-"));
  return out.join("\n") + footer();
}

export function renderReports(r: ReportsIndex, opts: { now?: number } = {}): string {
  const now = opts.now ?? Date.now();
  const body = table(r.reports, [
    { title: "Ticker", value: (x) => x.ticker },
    { title: "Company", value: (x) => x.companyName ?? "", flex: true },
    { title: "Score", value: (x) => num(x.overallScore), align: "right" },
    { title: "Conf", value: (x) => num(x.confidence, 0), align: "right" },
    { title: "Price", value: (x) => price(x.lastPrice), align: "right" },
    { title: "Class", value: (x) => x.classification ?? "" },
    { title: "Age", value: (x) => age(x.generatedAt, now), align: "right" },
  ]);
  const total = r.total !== undefined ? `\n${r.reports.length} of ${r.total} reports` : "";
  return body + total + footer();
}

export function renderDiscover(r: DiscoverResult): string {
  const tech = (t: DiscoverResult["candidates"][number]["technicalScore"]) =>
    typeof t === "number" ? t : t?.score;
  const head = `Topic: ${r.topic ?? "-"}  horizon ${r.horizonQuarters ?? "-"}q  provider ${r.provider ?? "-"}\n`;
  if (!r.candidates.length) return head + "No candidates." + footer();
  return (
    head +
    table(r.candidates, [
      { title: "#", value: (x) => String(x.rank ?? ""), align: "right" },
      { title: "Ticker", value: (x) => x.ticker },
      { title: "Score", value: (x) => num(x.overallScore), align: "right" },
      { title: "Conf", value: (x) => num(x.confidence, 0), align: "right" },
      { title: "Tech", value: (x) => num(tech(x.technicalScore)), align: "right" },
      { title: "Price", value: (x) => price(x.lastPrice), align: "right" },
      { title: "Catalyst", value: (x) => x.primaryCatalyst ?? x.companyName ?? "", flex: true },
    ]) +
    footer()
  );
}

export function renderLookup(r: LookupResult): string {
  if (!r.matches.length) return `No ticker matches "${r.query ?? ""}".` + footer();
  return (
    table(r.matches, [
      { title: "Symbol", value: (x) => x.symbol },
      { title: "Name", value: (x) => x.name ?? "", flex: true },
      { title: "Exchange", value: (x) => x.exchange ?? "" },
      { title: "Report", value: (x) => (x.hasReport ? "yes" : "no") },
    ]) + footer()
  );
}

export function renderSearch(r: SearchResult): string {
  if (!r.results.length) return `No transcript matches for "${r.query ?? ""}".` + footer();
  return (
    table(r.results, [
      { title: "Date", value: (x) => String(x.event_date ?? "").slice(0, 10) },
      { title: "Ticker", value: (x) => x.ticker ?? "" },
      { title: "Excerpt", value: (x) => x.text ?? "", flex: true },
    ]) + footer()
  );
}

export function renderSignals(r: SignalsResult): string {
  if (!r.signals.length) return `No signals for ${r.ticker ?? "that ticker"}.` + footer();
  const dir = (d?: string) => (d === "positive" ? "+" : d === "negative" ? "-" : "~");
  return (
    `${r.ticker ?? ""}  ${r.signals.length} signals\n` +
    table(r.signals, [
      { title: "Date", value: (x) => String(x.event_date ?? "").slice(0, 10) },
      { title: "", value: (x) => dir(x.direction) },
      { title: "Type", value: (x) => x.signal_type ?? "" },
      { title: "Str", value: (x) => num(x.strength, 2), align: "right" },
      { title: "Quote", value: (x) => x.quote ?? "", flex: true },
    ]) +
    footer()
  );
}

export function renderCryptoAssets(r: CryptoAssets): string {
  return (
    table(r.assets, [
      { title: "Pair", value: (x) => x.symbol },
      { title: "Name", value: (x) => x.name ?? "", flex: true },
      { title: "Status", value: (x) => x.status ?? "" },
    ]) +
    `\n${r.assets.length} pairs` +
    footer()
  );
}

export function renderCryptoReport(r: CryptoReport, opts: { now?: number } = {}): string {
  const now = opts.now ?? Date.now();
  const s = r.snapshot ?? {};
  const f = r.fundamentals ?? {};
  const t = r.technical ?? {};
  const out: string[] = [];
  out.push(`${r.symbol}  ${r.name ?? ""}`.trimEnd());
  const chg = s.change?.percent;
  out.push(
    kv(
      "Price",
      `${price(s.latestTrade?.price)}${typeof chg === "number" ? `  ${chg >= 0 ? "+" : ""}${chg.toFixed(2)}% today` : ""}${
        s.delayed ? "  delayed" : ""
      }${s.latestTrade?.timestamp ? `  as of ${stamp(s.latestTrade.timestamp)}` : ""}`,
    ),
  );
  if (s.latestQuote?.bidPrice !== undefined)
    out.push(kv("Bid/Ask", `${price(s.latestQuote.bidPrice)} / ${price(s.latestQuote.askPrice)}`));
  out.push(
    kv(
      "Technical",
      `score ${num(r.technicalScore?.score)}  RSI14 ${num(t.rsi14)}  trend ${t.trend ?? "-"}  volatility ${t.volatilityRegime ?? "-"}`,
    ),
  );
  if (f.marketCap !== undefined)
    out.push(
      kv(
        "Market",
        `cap ${compact(f.marketCap)}${f.marketCapRank ? ` (#${f.marketCapRank})` : ""}  24h vol ${compact(f.volume24h)}  from ATH ${num(f.athChangePercent)}%`,
      ),
    );
  if (f.circulatingSupply !== undefined)
    out.push(kv("Supply", `${compact(f.circulatingSupply)} circulating${f.maxSupply ? ` / ${compact(f.maxSupply)} max` : ""}`));
  out.push(kv("Report", r.generatedAt ? `${age(r.generatedAt, now)} (${stamp(r.generatedAt)})` : "-"));
  return out.join("\n") + footer();
}
