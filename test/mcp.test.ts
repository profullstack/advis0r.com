/**
 * Remote MCP server (POST /mcp).
 *
 * What matters to an agent: the handshake works over plain HTTP, tools/list
 * names the tools, a stored report comes back trimmed (no bars) with its age and
 * the disclaimer, a missing report is an error rather than a rebuild, and the
 * per-IP throttle answers 429.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createClient, type Client } from "@libsql/client";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "../src/db/index.ts";
import { saveReport } from "../src/reports/store.ts";
import { handleMcpRoute, MCP_LIMIT, MCP_TOOLS } from "../src/mcp/server.ts";

const dir = mkdtempSync(join(tmpdir(), "advis0r-mcp-"));
let db: Client;
const APP_URL = "https://advis0r.pwa.pit.world";

function deps() {
  return { db, appUrl: APP_URL };
}

let ipCounter = 0;
async function rpc(body: unknown, ip = `10.0.0.${++ipCounter}`): Promise<Response> {
  const req = new Request(`${APP_URL}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "x-forwarded-for": ip,
    },
    body: JSON.stringify(body),
  });
  return (await handleMcpRoute(req, "/mcp", deps()))!;
}

async function callTool(name: string, args: Record<string, unknown>) {
  const res = await rpc({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name, arguments: args } });
  expect(res.status).toBe(200);
  const msg: any = await res.json();
  return msg.result;
}

beforeAll(async () => {
  db = createClient({ url: `file:${join(dir, "mcp.sqlite")}` });
  await migrate(db);
  await saveReport(db, "WCC", {
    ticker: "WCC",
    companyName: "WESCO International",
    exchange: "NYSE",
    lastPrice: 210.5,
    priceTimestamp: "2026-12-01T20:59:00Z",
    delayed: true,
    marketSource: "iex",
    overallScore: 66,
    confidence: 58,
    classification: "watch",
    technicalScore: { score: 61 },
    analysis: { thesis: "Offline thesis.", catalystSummary: ["Datacenter demand"], riskSummary: ["Cyclical"], missingData: [] },
    aiAnalysis: {
      provider: "c0mpute",
      model: "llama",
      createdAt: "2026-12-01T12:00:00Z",
      overallScore: 70,
      confidence: 60,
      analysis: { thesis: "AI thesis.", catalystSummary: ["Backlog"], riskSummary: ["Margins"] },
    },
    bars: Array.from({ length: 300 }, (_, i) => ({ t: `d${i}`, o: 1, h: 1, l: 1, c: 1, v: 1 })),
    signals: [],
    sources: Array.from({ length: 20 }, (_, i) => ({
      url: `https://example.com/${i}`,
      title: `Story ${i}`,
      publishedAt: "2026-11-30",
      publisher: "Example",
      said: [{ quote: "long" }],
    })),
    disclaimer: "x",
  });
  await db.execute({
    sql: `INSERT INTO signals (id, ticker, event_date, signal_type, direction, quote, source_url, created_at)
          VALUES (?,?,?,?,?,?,?,?)`,
    args: ["sig1", "WCC", "2026-10-30", "guidance", "positive", "We raised guidance.", "https://example.com/call", new Date().toISOString()],
  });
});

afterAll(() => {
  db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("MCP over HTTP", () => {
  test("initialize", async () => {
    const res = await rpc({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    const msg: any = await res.json();
    expect(msg.result.serverInfo.name).toBe("advis0r");
    expect(msg.result.capabilities.tools).toBeDefined();
  });

  test("tools/list names every tool", async () => {
    const res = await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    expect(res.status).toBe(200);
    const msg: any = await res.json();
    const names = msg.result.tools.map((t: any) => t.name).sort();
    expect(names).toEqual(MCP_TOOLS.map((t) => t.name).sort());
    for (const t of msg.result.tools) expect(t.annotations?.readOnlyHint).toBe(true);
  });

  test("tools/list works with only application/json in Accept", async () => {
    const req = new Request(`${APP_URL}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/list" }),
    });
    const res = (await handleMcpRoute(req, "/mcp", deps()))!;
    expect(res.status).toBe(200);
  });

  test("get_stock_report returns the stored report, trimmed, with age and disclaimer", async () => {
    const result = await callTool("get_stock_report", { symbol: "wcc" });
    expect(result.isError).toBeFalsy();
    const r = result.structuredContent;
    expect(r.ticker).toBe("WCC");
    expect(r.companyName).toBe("WESCO International");
    expect(r.lastPrice).toBe(210.5);
    expect(r.technicalScore).toBe(61);
    expect(r.aiAnalysis).toMatchObject({ provider: "c0mpute", thesis: "AI thesis.", catalysts: ["Backlog"], risks: ["Margins"] });
    expect(r.sources).toHaveLength(15);
    expect(r.sources[0]).toEqual({ url: "https://example.com/0", title: "Story 0", publishedAt: "2026-11-30", publisher: "Example" });
    expect(r.bars).toBeUndefined();
    expect(typeof r.reportGeneratedAt).toBe("string");
    expect(r.ageSeconds).toBeGreaterThanOrEqual(0);
    expect(r.reportAgeSeconds).toBeGreaterThanOrEqual(0);
    expect(r.disclaimer).toContain("research aid");
    expect(r.notice).toBe("Research aid, not financial advice.");
    expect(JSON.parse(result.content[0].text).ticker).toBe("WCC");
  });

  test("a missing report is an error, never a rebuild", async () => {
    const result = await callTool("get_stock_report", { symbol: "ZZZZ" });
    expect(result.isError).toBe(true);
    expect(result.structuredContent.error).toContain("No stored report");
    const rs = await db.execute("SELECT COUNT(*) AS n FROM reports WHERE ticker = 'ZZZZ'");
    expect(Number(rs.rows[0]!.n)).toBe(0);
  });

  test("list_reports and get_signals carry freshness", async () => {
    const list = (await callTool("list_reports", { sort: "score", limit: 5 })).structuredContent;
    expect(list.reports[0].ticker).toBe("WCC");
    expect(list.reports[0].ageSeconds).toBeGreaterThanOrEqual(0);
    expect(list.disclaimer).toContain("research aid");
    const sig = (await callTool("get_signals", { ticker: "WCC" })).structuredContent;
    expect(sig.signals[0].quote).toBe("We raised guidance.");
    expect(sig.asOf).toBe("2026-10-30");
  });

  test("crypto tools say so when crypto is not configured", async () => {
    const result = await callTool("get_crypto_report", { symbol: "BTC-USD" });
    expect(result.isError).toBe(true);
  });

  test("tools/call is throttled per IP", async () => {
    const ip = "10.9.9.9";
    const now = new Date().toISOString();
    for (let i = 0; i < MCP_LIMIT.max; i++) {
      await db.execute({ sql: "INSERT INTO auth_attempts (id, bucket, created_at) VALUES (?,?,?)", args: [`att_mcp_${i}`, `mcp:${ip}`, now] });
    }
    const res = await rpc({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "list_reports", arguments: {} } }, ip);
    expect(res.status).toBe(429);
    // The handshake is never throttled.
    const ok = await rpc({ jsonrpc: "2.0", id: 5, method: "tools/list" }, ip);
    expect(ok.status).toBe(200);
  });
});

describe("MCP descriptor", () => {
  test("GET /mcp and /.well-known/mcp.json describe the server instead of the SPA", async () => {
    for (const path of ["/mcp", "/.well-known/mcp.json"]) {
      const res = (await handleMcpRoute(new Request(`${APP_URL}${path}`), path, deps()))!;
      expect(res.status).toBe(200);
      const body: any = await res.json();
      expect(body.transport).toBe("streamable-http");
      expect(body.endpoint).toBe(`${APP_URL}/mcp`);
      expect(body.tools).toContain("get_stock_report");
    }
  });

  test("other paths fall through", async () => {
    expect(await handleMcpRoute(new Request(`${APP_URL}/api`), "/api", deps())).toBeNull();
  });
});
