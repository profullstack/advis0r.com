/**
 * Remote MCP server (Streamable HTTP, stateless, JSON responses).
 *
 *   POST /mcp                  -> JSON-RPC: initialize, tools/list, tools/call
 *   GET  /mcp                  -> a small JSON descriptor (name, transport, tools)
 *   GET  /.well-known/mcp.json -> the same descriptor
 *
 * Every tool is read-only and unauthenticated, like the JSON API it wraps, and
 * answers only from what is already stored or cached: a stored report is never
 * rebuilt here, discover ranks stored reports instead of re-analysing, and the
 * crypto tools call the same cached /api/crypto handlers the site uses. A
 * per-IP throttle on tools/call keeps an agent loop from hammering upstream
 * market-data providers through us.
 *
 * Every result carries the disclaimer and how old its data is (`asOf`,
 * `ageSeconds`), so an automated trader can see staleness before acting on it.
 *
 * Tool names follow public/webmcp-tools.js where they overlap (lookup_ticker,
 * get_signals, discover); get_report there is get_stock_report here.
 */
import type { Client } from "@libsql/client";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { CRYPTO_DISCLAIMER, DISCLAIMER } from "../compliance.ts";
import { rateLimit } from "../auth/service.ts";
import { clientIp } from "../auth/routes.ts";
import { candidateTickers, searchSegments, tickerSignals } from "../db/queries.ts";
import { listReports, loadReport, normalizeSymbol, type ReportSort } from "../reports/store.ts";
import { handleLookupRoute } from "../symbols/routes.ts";
import { handleCryptoRoute, type CryptoRouteDeps } from "../crypto/routes.ts";

export const MCP_PATH = "/mcp";
export const MCP_WELL_KNOWN = "/.well-known/mcp.json";

/** tools/call per IP. Same window as the other throttles in auth/service.ts. */
export const MCP_LIMIT = { max: 600, windowMinutes: 60 };

/** Most JSON-RPC messages accepted in one POST. */
const MAX_BATCH = 10;

/** A short "research aid" line on every result, plus the full text. */
const SHORT_DISCLAIMER = "Research aid, not financial advice.";

export const MCP_TOOLS = [
  {
    name: "get_stock_report",
    description:
      "The stored research report for one stock ticker: price, score, confidence, technical score, classification, the AI thesis with catalysts and risks, and its top sources. Read from storage only; check reportGeneratedAt/ageSeconds for staleness. Research aid, not financial advice.",
  },
  { name: "list_reports", description: "Every ticker with a stored report, sorted by recent, score or ticker, with each report's age." },
  {
    name: "discover",
    description:
      "A ranked watchlist of candidate tickers for a theme from the transcript index, scored from stored reports (no new analysis, no AI credits). Candidates without a stored report are listed separately.",
  },
  {
    name: "lookup_ticker",
    description: 'Find a stock ticker by company name (e.g. "rivian" -> RIVN), and whether advis0r has a report for it.',
  },
  { name: "search_transcripts", description: "Full-text search over indexed earnings-call and executive transcript segments." },
  {
    name: "get_signals",
    description: "What executives actually said about a ticker on earnings calls: extracted signals with quotes, dates and sources.",
  },
  { name: "crypto_assets", description: "Every crypto pair advis0r can price, marked live, idle or unknown." },
  {
    name: "get_crypto_report",
    description:
      "One crypto pair (BTC/USD or BTC-USD): latest snapshot, deterministic technical indicators, technical score and caveats. No bulk bars.",
  },
] as const;

export interface McpDeps {
  db: Client;
  appUrl: string;
  /** Crypto market data; the crypto tools answer an error without it. */
  crypto?: CryptoRouteDeps;
  /** Injectable clock for tests. */
  now?: () => number;
}

type Json = Record<string, unknown>;

function ageOf(iso: unknown, now: number): number | null {
  if (iso == null || iso === "") return null;
  const t = Date.parse(String(iso));
  return Number.isNaN(t) ? null : Math.max(0, Math.round((now - t) / 1000));
}

function newest(rows: Array<Record<string, unknown>>, key: string): string | null {
  let best: string | null = null;
  for (const r of rows) {
    const v = r[key];
    if (v != null && String(v) > (best ?? "")) best = String(v);
  }
  return best;
}

/** Wrap a payload as a tool result: disclaimer and freshness always attached. */
function result(
  data: Json,
  freshness: { asOf: string | null; note?: string },
  now: number,
  disclaimer = DISCLAIMER,
) {
  const body = {
    ...data,
    asOf: freshness.asOf,
    ageSeconds: ageOf(freshness.asOf, now),
    ...(freshness.note ? { freshnessNote: freshness.note } : {}),
    notice: SHORT_DISCLAIMER,
    disclaimer,
  };
  return {
    content: [{ type: "text" as const, text: JSON.stringify(body, null, 2) }],
    structuredContent: body,
  };
}

function failure(message: string, extra: Json = {}) {
  const body = { error: message, ...extra, notice: SHORT_DISCLAIMER };
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify(body, null, 2) }],
    structuredContent: body,
  };
}

/** Call an existing GET JSON handler in-process, exactly as the API would serve it. */
async function callJson(
  handler: (req: Request, path: string) => Promise<Response | null>,
  appUrl: string,
  pathAndQuery: string,
): Promise<{ status: number; body: Json }> {
  const req = new Request(new URL(pathAndQuery, appUrl), { method: "GET" });
  const res = await handler(req, new URL(req.url).pathname);
  if (!res) return { status: 404, body: { error: "not found" } };
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Json };
}

const pick = <T extends Json>(o: T | undefined, keys: string[]): Json | undefined =>
  o ? Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])) : undefined;

function analysisSummary(a: any): Json | undefined {
  if (!a || typeof a !== "object") return undefined;
  return { thesis: a.thesis ?? null, catalysts: a.catalystSummary ?? [], risks: a.riskSummary ?? [] };
}

/** The stored report, trimmed to what an agent needs (no bars, capped sources). */
export function shapeReport(payload: Json, generatedAt: string, appUrl: string): Json {
  const ai = payload.aiAnalysis as any;
  const sources = Array.isArray(payload.sources) ? (payload.sources as any[]) : [];
  return {
    ticker: payload.ticker,
    companyName: payload.companyName ?? null,
    exchange: payload.exchange ?? null,
    lastPrice: payload.lastPrice ?? null,
    priceTimestamp: payload.priceTimestamp ?? null,
    delayed: payload.delayed ?? true,
    marketSource: payload.marketSource ?? null,
    overallScore: payload.overallScore ?? null,
    confidence: payload.confidence ?? null,
    technicalScore: (payload.technicalScore as any)?.score ?? payload.technicalScore ?? null,
    classification: payload.classification ?? null,
    aiAnalysis: ai
      ? {
          provider: ai.provider ?? null,
          model: ai.model ?? null,
          createdAt: ai.createdAt ?? null,
          overallScore: ai.overallScore ?? null,
          confidence: ai.confidence ?? null,
          ...analysisSummary(ai.analysis),
        }
      : null,
    deterministicAnalysis: analysisSummary(payload.analysis) ?? null,
    facts: payload.facts ?? null,
    sourceCount: sources.length,
    signalCount: Array.isArray(payload.signals) ? payload.signals.length : 0,
    sources: sources.slice(0, 15).map((s) => ({
      url: s.url,
      title: s.title ?? null,
      publishedAt: s.publishedAt ?? null,
      publisher: s.publisher ?? null,
    })),
    reportGeneratedAt: generatedAt,
    reportUrl: `${appUrl.replace(/\/$/, "")}/ticker/${payload.ticker}`,
  };
}

/** One McpServer per request: the transport is stateless. */
export function createMcpServer(deps: McpDeps): McpServer {
  const now = deps.now ?? Date.now;
  const server = new McpServer(
    { name: "advis0r", version: "1.0.0" },
    {
      instructions:
        "advis0r: stock and crypto research from executive transcripts, stored reports and market data. Every tool is read-only and answers from stored data; asOf/ageSeconds say how old it is. Research aid, not financial advice.",
    },
  );
  const desc = (name: string) => MCP_TOOLS.find((t) => t.name === name)!.description;
  const ro = { readOnlyHint: true, openWorldHint: false } as const;

  server.registerTool(
    "get_stock_report",
    {
      description: desc("get_stock_report"),
      inputSchema: { symbol: z.string().min(1).max(12).describe("Ticker symbol, e.g. NVDA") },
      annotations: ro,
    },
    async ({ symbol }) => {
      const sym = normalizeSymbol(symbol);
      if (!sym) return failure(`"${symbol}" is not a ticker. Use lookup_ticker to find one by company name.`);
      const stored = await loadReport(deps.db, sym);
      if (!stored) {
        return failure(`No stored report for ${sym}. This MCP server never builds one; open ${deps.appUrl}/ticker/${sym} to request it.`, {
          ticker: sym,
        });
      }
      const report = shapeReport({ ...stored.payload, ticker: sym }, stored.generatedAt, deps.appUrl);
      const t = now();
      return result(
        { ...report, reportAgeSeconds: ageOf(stored.generatedAt, t), priceAgeSeconds: ageOf(report.priceTimestamp, t) },
        { asOf: stored.generatedAt },
        t,
      );
    },
  );

  server.registerTool(
    "list_reports",
    {
      description: desc("list_reports"),
      inputSchema: {
        sort: z.enum(["recent", "score", "ticker"]).optional().describe("Default recent"),
        limit: z.number().int().min(1).max(100).optional().describe("Default 25, max 100"),
      },
      annotations: ro,
    },
    async ({ sort, limit }) => {
      const t = now();
      const reports = (await listReports(deps.db, { sort: (sort ?? "recent") as ReportSort, limit: limit ?? 25 })).map((r) => ({
        ...r,
        ageSeconds: ageOf(r.generatedAt, t),
      }));
      return result(
        { sort: sort ?? "recent", count: reports.length, reports },
        { asOf: newest(reports as any, "generatedAt"), note: "asOf is the newest report; each row has its own generatedAt/ageSeconds." },
        t,
      );
    },
  );

  server.registerTool(
    "discover",
    {
      description: desc("discover"),
      inputSchema: {
        topic: z.string().max(200).optional().describe('Theme, e.g. "AI datacenter power"; omit for the whole index'),
        horizon: z.union([z.literal(1), z.literal(2)]).optional().describe("Horizon in quarters (stored scores use 2)"),
        limit: z.number().int().min(1).max(25).optional().describe("Default 10, max 25"),
      },
      annotations: ro,
    },
    async ({ topic, horizon, limit }) => {
      const t = now();
      const n = limit ?? 10;
      const tickers = await candidateTickers(deps.db, topic?.trim() || null, n);
      const wanted = new Set(tickers);
      const stored = (await listReports(deps.db, { sort: "score", limit: 500 })).filter((r) => wanted.has(r.ticker));
      const have = new Set(stored.map((r) => r.ticker));
      const candidates = stored.map((r, i) => ({ rank: i + 1, ...r, ageSeconds: ageOf(r.generatedAt, t) }));
      return result(
        {
          topic: topic ?? null,
          horizonQuarters: horizon ?? 2,
          candidates,
          withoutReport: tickers.filter((x) => !have.has(x)),
        },
        { asOf: newest(candidates as any, "generatedAt"), note: "Ranked by stored report scores; each candidate has its own generatedAt/ageSeconds." },
        t,
      );
    },
  );

  server.registerTool(
    "lookup_ticker",
    {
      description: desc("lookup_ticker"),
      inputSchema: {
        q: z.string().min(1).max(64).describe("Company name or ticker"),
        limit: z.number().int().min(1).max(20).optional(),
      },
      annotations: ro,
    },
    async ({ q, limit }) => {
      const { status, body } = await callJson(
        (req, p) => handleLookupRoute(req, p, { db: deps.db }),
        deps.appUrl,
        `/api/lookup?q=${encodeURIComponent(q)}&limit=${limit ?? 5}`,
      );
      if (status !== 200) return failure(String(body.error ?? `lookup failed (${status})`));
      return result(body, { asOf: new Date(now()).toISOString(), note: "Symbol directory lookup; answered live." }, now());
    },
  );

  server.registerTool(
    "search_transcripts",
    {
      description: desc("search_transcripts"),
      inputSchema: {
        q: z.string().min(1).max(200).describe("Words or a phrase"),
        limit: z.number().int().min(1).max(50).optional().describe("Default 20, max 50"),
      },
      annotations: ro,
    },
    async ({ q, limit }) => {
      const results = await searchSegments(deps.db, q, limit ?? 20);
      return result(
        { query: q, count: results.length, results },
        { asOf: newest(results, "event_date"), note: "asOf is the newest event_date among the results." },
        now(),
      );
    },
  );

  server.registerTool(
    "get_signals",
    {
      description: desc("get_signals"),
      inputSchema: {
        ticker: z.string().min(1).max(12).describe("Ticker symbol, e.g. NVDA"),
        limit: z.number().int().min(1).max(200).optional().describe("Default 50, max 200"),
      },
      annotations: ro,
    },
    async ({ ticker, limit }) => {
      const sym = normalizeSymbol(ticker);
      if (!sym) return failure(`"${ticker}" is not a ticker. Use lookup_ticker to find one by company name.`);
      const signals = await tickerSignals(deps.db, sym, limit ?? 50);
      return result(
        { ticker: sym, count: signals.length, signals },
        { asOf: newest(signals, "event_date"), note: "asOf is the newest signal's event_date." },
        now(),
      );
    },
  );

  const cryptoHandler = (req: Request, p: string) =>
    deps.crypto ? handleCryptoRoute(req, p, deps.crypto) : Promise.resolve(null);

  server.registerTool(
    "crypto_assets",
    { description: desc("crypto_assets"), inputSchema: {}, annotations: ro },
    async () => {
      if (!deps.crypto) return failure("Crypto market data is not configured on this server.");
      const { status, body } = await callJson(cryptoHandler, deps.appUrl, "/api/crypto/assets");
      if (status !== 200) return failure(String(body.error ?? `crypto assets failed (${status})`), body);
      const { disclaimer: _d, ...rest } = body;
      return result(rest, { asOf: new Date(now()).toISOString(), note: "Liveness is probed at most hourly." }, now(), CRYPTO_DISCLAIMER);
    },
  );

  server.registerTool(
    "get_crypto_report",
    {
      description: desc("get_crypto_report"),
      inputSchema: { symbol: z.string().min(1).max(20).describe("Pair, e.g. BTC/USD or BTC-USD") },
      annotations: ro,
    },
    async ({ symbol }) => {
      if (!deps.crypto) return failure("Crypto market data is not configured on this server.");
      const body = await cryptoReport(symbol, deps, cryptoHandler, now());
      if ("error" in body) return failure(String(body.error), body);
      const { disclaimer: _d, generatedAt, ...rest } = body as Json;
      const snap = rest.snapshot as any;
      const tradeAt = snap?.latestTrade?.timestamp ?? snap?.latestQuote?.timestamp ?? generatedAt ?? null;
      return result(
        { ...rest, generatedAt },
        { asOf: tradeAt, note: "asOf is the latest trade in the snapshot." },
        now(),
        CRYPTO_DISCLAIMER,
      );
    },
  );

  return server;
}

/** 60s memo of crypto reports per pair: an agent loop costs one upstream round a minute. */
const cryptoMemo = new Map<string, { at: number; body: Json }>();
const CRYPTO_MEMO_MS = 60_000;

async function cryptoReport(
  symbol: string,
  deps: McpDeps,
  handler: (req: Request, path: string) => Promise<Response | null>,
  t: number,
): Promise<Json> {
  const key = symbol.trim().toUpperCase().replace("-", "/");
  const hit = cryptoMemo.get(key);
  if (hit && t - hit.at < CRYPTO_MEMO_MS) return hit.body;
  const { status, body } = await callJson(handler, deps.appUrl, `/api/crypto/report?symbol=${encodeURIComponent(symbol)}`);
  if (status !== 200) return { error: body.error ?? `crypto report failed (${status})`, ...pick(body, ["didYouMean", "detail"]) };
  if (cryptoMemo.size > 200) cryptoMemo.clear();
  cryptoMemo.set(key, { at: t, body });
  return body;
}

/* ---- HTTP ---------------------------------------------------------------- */

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, accept, authorization, mcp-protocol-version, mcp-session-id, last-event-id",
  "access-control-expose-headers": "mcp-session-id, mcp-protocol-version",
};

function jsonResponse(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...CORS, ...extra },
  });
}

export function mcpDescriptor(appUrl: string): Json {
  const base = appUrl.replace(/\/$/, "");
  return {
    name: "advis0r",
    description: "Stock and crypto research from executive transcripts and stored reports. Read-only, no auth.",
    endpoint: `${base}${MCP_PATH}`,
    transport: "streamable-http",
    stateless: true,
    auth: "none",
    rateLimit: `${MCP_LIMIT.max} tools/call per IP per ${MCP_LIMIT.windowMinutes} minutes`,
    tools: MCP_TOOLS.map((t) => t.name),
    disclaimer: SHORT_DISCLAIMER,
  };
}

const rpcError = (id: unknown, code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/** Null when `path` is not an MCP path, so the caller falls through. */
export async function handleMcpRoute(req: Request, path: string, deps: McpDeps): Promise<Response | null> {
  if (path === MCP_WELL_KNOWN) {
    if (req.method !== "GET" && req.method !== "HEAD") return jsonResponse({ error: "method not allowed" }, 405);
    return jsonResponse(mcpDescriptor(deps.appUrl));
  }
  if (path !== MCP_PATH && path !== `${MCP_PATH}/`) return null;

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method === "GET" || req.method === "HEAD") {
    // A stateless server offers no standalone SSE stream; a browser or a
    // curious agent gets the descriptor instead of the SPA shell.
    return jsonResponse(mcpDescriptor(deps.appUrl));
  }
  if (req.method !== "POST") {
    return jsonResponse(rpcError(null, -32000, "Method not allowed: this server is stateless; use POST."), 405, { allow: "GET, POST, OPTIONS" });
  }

  let parsed: unknown;
  try {
    parsed = await req.json();
  } catch {
    return jsonResponse(rpcError(null, -32700, "Parse error: body must be JSON-RPC"), 400);
  }
  const messages = Array.isArray(parsed) ? parsed : [parsed];
  if (messages.length > MAX_BATCH) {
    return jsonResponse(rpcError(null, -32600, `At most ${MAX_BATCH} messages per request`), 400);
  }

  // Throttle the calls that do work; the handshake and tools/list are free.
  const calls = messages.filter((m: any) => m && typeof m === "object" && m.method === "tools/call");
  if (calls.length) {
    const ip = clientIp(req);
    for (let i = 0; i < calls.length; i++) {
      const limit = await rateLimit(deps.db, `mcp:${ip}`, MCP_LIMIT);
      if (!limit.allowed) {
        return jsonResponse(
          rpcError((calls[i] as any).id, -32029, `Rate limit: ${MCP_LIMIT.max} tool calls per ${MCP_LIMIT.windowMinutes} minutes per IP. Try again in ${limit.retryAfterMinutes} minutes.`),
          429,
          { "retry-after": String(limit.retryAfterMinutes * 60) },
        );
      }
    }
  }

  // Clients that send only `application/json` in Accept (curl, simple HTTP
  // agents) are served too: responses are always plain JSON here.
  const headers = new Headers(req.headers);
  headers.delete("content-length");
  const accept = headers.get("accept") ?? "";
  if (!accept.includes("application/json") || !accept.includes("text/event-stream")) {
    headers.set("accept", "application/json, text/event-stream");
  }
  const forwarded = new Request(req.url, { method: "POST", headers });

  const server = createMcpServer(deps);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    const res = await transport.handleRequest(forwarded, { parsedBody: parsed });
    const out = new Headers(res.headers);
    for (const [k, v] of Object.entries(CORS)) out.set(k, v);
    out.set("cache-control", "no-store");
    return new Response(res.body ? await res.text() : null, { status: res.status, headers: out });
  } finally {
    await transport.close().catch(() => {});
    await server.close().catch(() => {});
  }
}
