// Thin client over advis0r's public JSON API (GET /api lists every route).
// The app has no backend of its own: everything it shows comes from these
// read-only endpoints, the same ones the PWA uses.
import Constants from "expo-constants";

const extra = (Constants.expoConfig?.extra ?? {}) as { apiBase?: string };

/** Base URL of the advis0r web app. Override with `extra.apiBase` in app.json. */
export const API_BASE: string = (extra.apiBase || "https://advis0r.pwa.pit.world").replace(/\/+$/, "");

export const fullReportUrl = (symbol: string): string =>
  `${API_BASE}/stocks/${encodeURIComponent(symbol.toUpperCase())}`;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function get<T>(
  path: string,
  params: Record<string, string | number | undefined> = {},
  timeoutMs = 30_000,
): Promise<T> {
  const qs = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
  const url = `${API_BASE}${path}${qs ? `?${qs}` : ""}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { accept: "application/json" }, signal: controller.signal });
    const text = await res.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      // fall through with a non-JSON body
    }
    if (!res.ok) {
      const detail = body && typeof body === "object" ? (body as { error?: unknown }).error : undefined;
      const msg = detail ? String(detail) : `HTTP ${res.status}`;
      throw new ApiError(msg, res.status);
    }
    return body as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if ((err as Error)?.name === "AbortError") throw new ApiError("Request timed out", 0);
    throw new ApiError((err as Error)?.message || "Network error", 0);
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- types (only the fields the app reads) ---------- */

export interface Scenario {
  probability?: number;
  assumptions?: string[];
}

export interface Analysis {
  thesis?: string;
  catalystSummary?: string[];
  riskSummary?: string[];
  overallScore?: number;
  confidence?: number;
  bullCase?: Scenario;
  baseCase?: Scenario;
  bearCase?: Scenario;
  missingData?: string[];
}

export interface DiscoverCandidate {
  rank: number;
  ticker: string;
  companyName?: string;
  lastPrice?: number | null;
  priceTimestamp?: string | null;
  overallScore?: number | null;
  confidence?: number | null;
  classification?: string;
  thesis?: string;
  primaryCatalyst?: string;
  mainRisk?: string;
}

export interface DiscoverResponse {
  topic: string | null;
  candidates: DiscoverCandidate[];
  disclaimer?: string;
}

export interface Bar {
  t: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface Source {
  url: string;
  title?: string;
  publisher?: string;
  publishedAt?: string;
  kind?: string;
}

export interface TechnicalScore {
  score: number;
  breakdown?: Record<string, number>;
}

export interface TickerReport {
  ticker: string;
  companyName?: string;
  exchange?: string;
  lastPrice?: number | null;
  priceTimestamp?: string | null;
  delayed?: boolean;
  marketSource?: string;
  technical?: { rsi14?: number; trend?: string; volatilityRegime?: string } | null;
  technicalScore?: TechnicalScore | null;
  overallScore?: number | null;
  confidence?: number | null;
  classification?: string;
  analysis?: Analysis | null;
  aiAnalysis?: {
    provider: string;
    model: string;
    overallScore?: number;
    confidence?: number;
    createdAt?: string;
    analysis: Analysis;
  } | null;
  bars?: Bar[];
  sources?: Source[];
  disclaimer?: string;
  reportGeneratedAt?: string;
  reportFirstGeneratedAt?: string;
}

export interface LookupMatch {
  symbol: string;
  name: string;
  exchange?: string;
  hasReport?: boolean;
}

export interface LookupResponse {
  query: string;
  matches: LookupMatch[];
}

export interface CryptoAsset {
  symbol: string;
  slug: string;
  base: string;
  quote: string;
  name: string;
  status: string;
}

export interface CryptoAssetsResponse {
  count: number;
  assets: CryptoAsset[];
}

export interface CryptoReport {
  symbol: string;
  slug: string;
  name: string;
  base: string;
  quote: string;
  snapshot?: {
    latestTrade?: { price: number; timestamp: string } | null;
    latestQuote?: { bidPrice: number; askPrice: number; timestamp: string } | null;
    delayed?: boolean;
    change?: { absolute: number; percent: number } | null;
  } | null;
  technical?: { rsi14?: number; trend?: string; volatilityRegime?: string } | null;
  technicalScore?: TechnicalScore | null;
  fundamentals?: {
    marketCap?: number;
    marketCapRank?: number;
    circulatingSupply?: number;
    maxSupply?: number | null;
    ath?: number;
    athChangePercent?: number;
    volume24h?: number;
  } | null;
  caveats?: string[];
  generatedAt?: string;
  disclaimer?: string;
}

/* ---------- endpoints ---------- */

export const api = {
  // A ticker with no stored report is built on demand, which can take a while.
  ticker: (symbol: string) => get<TickerReport>("/api/ticker", { symbol: symbol.toUpperCase() }, 120_000),
  // Discover analyzes each candidate when the cache is cold.
  discover: (topic?: string, limit = 25) => get<DiscoverResponse>("/api/discover", { topic, limit }, 120_000),
  lookup: (q: string, limit = 15) => get<LookupResponse>("/api/lookup", { q, limit }),
  cryptoAssets: () => get<CryptoAssetsResponse>("/api/crypto/assets"),
  cryptoReport: (symbol: string) => get<CryptoReport>("/api/crypto/report", { symbol }),
};
