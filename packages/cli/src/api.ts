// Thin client over the public advis0r HTTP API. No database, no keys: every
// endpoint used here is a public read.

export const DEFAULT_API = "https://advis0r.pwa.pit.world";

export const DISCLAIMER = "Research aid, not financial advice.";

export type FetchLike = (input: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  statusText: string;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}>;

export interface ClientOptions {
  /** Base URL of the API. Defaults to ADVIS0R_API, then the public deployment. */
  baseUrl?: string;
  /** Injected for tests. Defaults to the global fetch. */
  fetch?: FetchLike;
  /** Per-request timeout in milliseconds. Discovery gets a longer one. */
  timeoutMs?: number;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly url: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type SortOrder = "recent" | "score" | "ticker";

export function resolveBaseUrl(explicit?: string): string {
  const raw = explicit || process.env.ADVIS0R_API || DEFAULT_API;
  return raw.replace(/\/+$/, "");
}

/**
 * Accept "btc", "BTC-USD", "btc/usdt" and return the canonical "BTC/USD" form the
 * API keys pairs by. A bare base asset is quoted in USD.
 */
export function normalizePair(input: string): string {
  const cleaned = input.trim().toUpperCase().replace(/[-_ ]/g, "/");
  return cleaned.includes("/") ? cleaned : `${cleaned}/USD`;
}

export function normalizeTicker(input: string): string {
  return input.trim().toUpperCase().replace(/^\$/, "");
}

export class Advis0rClient {
  readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;

  constructor(options: ClientOptions = {}) {
    this.baseUrl = resolveBaseUrl(options.baseUrl);
    this.fetchImpl = options.fetch ?? (globalThis.fetch as unknown as FetchLike);
    this.timeoutMs = options.timeoutMs ?? 60_000;
  }

  url(path: string, params: Record<string, string | number | undefined> = {}): string {
    const u = new URL(this.baseUrl + path);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== "") u.searchParams.set(k, String(v));
    }
    return u.toString();
  }

  async get<T = unknown>(
    path: string,
    params: Record<string, string | number | undefined> = {},
    timeoutMs = this.timeoutMs,
  ): Promise<T> {
    const url = this.url(path, params);
    let res: Awaited<ReturnType<FetchLike>>;
    try {
      res = await this.fetchImpl(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { accept: "application/json", "user-agent": "advis0r-cli" },
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new ApiError(`request failed: ${reason}`, 0, url);
    }
    const body = await res.text();
    let data: unknown;
    try {
      data = body ? JSON.parse(body) : null;
    } catch {
      throw new ApiError(`expected JSON from ${path}, got ${res.headers.get("content-type") ?? "unknown"} (HTTP ${res.status})`, res.status, url);
    }
    if (!res.ok) {
      const msg =
        data && typeof data === "object" && "error" in data ? String((data as { error: unknown }).error) : res.statusText;
      throw new ApiError(`HTTP ${res.status}: ${msg}`, res.status, url);
    }
    return data as T;
  }

  ticker(symbol: string) {
    return this.get<StockReport>("/api/ticker", { symbol: normalizeTicker(symbol) });
  }

  reports(opts: { sort?: SortOrder; limit?: number } = {}) {
    return this.get<ReportsIndex>("/api/reports", { sort: opts.sort, limit: opts.limit });
  }

  discover(opts: { topic: string; horizon?: number; limit?: number }) {
    // Discovery analyzes every candidate, so it can take minutes.
    return this.get<DiscoverResult>(
      "/api/discover",
      { topic: opts.topic, horizon: opts.horizon, limit: opts.limit },
      Math.max(this.timeoutMs, 300_000),
    );
  }

  lookup(query: string, limit?: number) {
    return this.get<LookupResult>("/api/lookup", { q: query, limit });
  }

  search(query: string, limit?: number) {
    return this.get<SearchResult>("/api/search", { q: query, limit });
  }

  signals(ticker: string) {
    return this.get<SignalsResult>("/api/signals", { ticker: normalizeTicker(ticker) });
  }

  cryptoAssets() {
    return this.get<CryptoAssets>("/api/crypto/assets");
  }

  cryptoReport(pair: string) {
    return this.get<CryptoReport>("/api/crypto/report", { symbol: normalizePair(pair) });
  }
}

// --- Response shapes: only the fields the CLI reads. Everything else passes
// through untouched in --json mode. ---

export interface Analysis {
  thesis?: string;
  catalystSummary?: string[];
  riskSummary?: string[];
  overallScore?: number;
  confidence?: number;
}

export interface Source {
  url?: string;
  title?: string;
  publisher?: string;
  publishedAt?: string;
  kind?: string;
}

export interface StockReport {
  ticker: string;
  companyName?: string;
  exchange?: string;
  lastPrice?: number;
  priceTimestamp?: string;
  delayed?: boolean;
  technicalScore?: { score?: number };
  overallScore?: number;
  confidence?: number;
  classification?: string;
  analysis?: Analysis;
  aiAnalysis?: { provider?: string; model?: string; createdAt?: string; analysis?: Analysis } | null;
  sources?: Source[];
  bars?: unknown[];
  disclaimer?: string;
  reportGeneratedAt?: string;
  [key: string]: unknown;
}

export interface ReportRow {
  ticker: string;
  companyName?: string;
  lastPrice?: number;
  overallScore?: number;
  confidence?: number;
  classification?: string;
  aiProvider?: string;
  aiModel?: string;
  sourceCount?: number;
  signalCount?: number;
  generatedAt?: string;
}

export interface ReportsIndex {
  total?: number;
  reports: ReportRow[];
}

export interface DiscoverCandidate {
  rank?: number;
  ticker: string;
  companyName?: string;
  lastPrice?: number;
  overallScore?: number;
  confidence?: number;
  classification?: string;
  primaryCatalyst?: string;
  technicalScore?: { score?: number } | number;
}

export interface DiscoverResult {
  topic?: string;
  horizonQuarters?: number;
  provider?: string;
  candidates: DiscoverCandidate[];
  disclaimer?: string;
}

export interface LookupResult {
  query?: string;
  matches: { symbol: string; name?: string; exchange?: string; hasReport?: boolean }[];
}

export interface SearchResult {
  query?: string;
  results: { text?: string; speaker?: string; ticker?: string; event_date?: string }[];
}

export interface Signal {
  signal_type?: string;
  direction?: string;
  strength?: number;
  quote?: string;
  event_date?: string;
  source_url?: string;
}

export interface SignalsResult {
  ticker?: string;
  signals: Signal[];
}

export interface CryptoAssets {
  count?: number;
  assets: { symbol: string; name?: string; status?: string }[];
}

export interface CryptoReport {
  symbol: string;
  name?: string;
  snapshot?: {
    latestTrade?: { price?: number; timestamp?: string };
    latestQuote?: { bidPrice?: number; askPrice?: number };
    change?: { absolute?: number; percent?: number };
    delayed?: boolean;
  };
  technical?: { rsi14?: number; trend?: string; volatilityRegime?: string };
  technicalScore?: { score?: number };
  fundamentals?: {
    marketCap?: number;
    marketCapRank?: number;
    circulatingSupply?: number;
    maxSupply?: number | null;
    volume24h?: number;
    athChangePercent?: number;
  };
  caveats?: string[];
  generatedAt?: string;
  disclaimer?: string;
  [key: string]: unknown;
}
