import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { DISCLAIMER } from "../src/api.js";
import { createMcpServer } from "../src/mcp.js";
import { TOOLS } from "../src/tools.js";
import { fakeClient } from "./fixtures.js";

// These names are a contract shared with the remote MCP at <api>/mcp.
const EXPECTED = [
  "get_stock_report",
  "list_reports",
  "discover",
  "lookup_ticker",
  "search_transcripts",
  "get_signals",
  "crypto_assets",
  "get_crypto_report",
];

async function connect() {
  const { client: api, calls } = fakeClient();
  const server = createMcpServer(api);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0.0.0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, calls, close: () => client.close() };
}

const text = (r: unknown) => {
  const c = ((r as { content: { type: string; text: string }[] }).content)[0]!;
  return c.text;
};

test("tools/list exposes exactly the agreed tool names", async () => {
  const { client, close } = await connect();
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name), EXPECTED);
  assert.deepEqual(TOOLS.map((t) => t.name), EXPECTED);
  const stock = tools.find((t) => t.name === "get_stock_report")!;
  assert.deepEqual(stock.inputSchema.required, ["symbol"]);
  for (const t of tools) assert.equal(t.annotations?.readOnlyHint, true, t.name);
  await close();
});

test("get_stock_report calls /api/ticker, drops bars by default, carries the disclaimer", async () => {
  const { client, calls, close } = await connect();
  const r = await client.callTool({ name: "get_stock_report", arguments: { symbol: "wcc" } });
  assert.ok(!r.isError);
  const data = JSON.parse(text(r));
  assert.equal(data.ticker, "WCC");
  assert.equal(data.bars, undefined);
  assert.equal(typeof data.disclaimer, "string");
  const url = calls.urls.at(-1)!;
  assert.equal(url.pathname, "/api/ticker");
  assert.equal(url.searchParams.get("symbol"), "WCC");

  const withBars = JSON.parse(text(await client.callTool({ name: "get_stock_report", arguments: { symbol: "WCC", include_bars: true } })));
  assert.equal(withBars.bars.length, 50);
  await close();
});

test("each tool hits its endpoint with the right parameters", async () => {
  const { client, calls, close } = await connect();
  const cases: [string, Record<string, unknown>, string, Record<string, string>][] = [
    ["list_reports", { sort: "score", limit: 5 }, "/api/reports", { sort: "score", limit: "5" }],
    ["discover", { topic: "uranium", horizon: 1, limit: 3 }, "/api/discover", { topic: "uranium", horizon: "1", limit: "3" }],
    ["lookup_ticker", { query: "rivian" }, "/api/lookup", { q: "rivian" }],
    ["search_transcripts", { query: "data center", limit: 2 }, "/api/search", { q: "data center", limit: "2" }],
    ["get_signals", { ticker: "wcc" }, "/api/signals", { ticker: "WCC" }],
    ["crypto_assets", {}, "/api/crypto/assets", {}],
    ["get_crypto_report", { pair: "eth" }, "/api/crypto/report", { symbol: "ETH/USD" }],
  ];
  for (const [name, args, path, params] of cases) {
    const r = await client.callTool({ name, arguments: args });
    const url = calls.urls.at(-1)!;
    assert.equal(url.pathname, path, name);
    for (const [k, v] of Object.entries(params)) assert.equal(url.searchParams.get(k), v, `${name} ${k}`);
    if (name === "get_crypto_report") continue; // fixture route ignores the symbol
    assert.ok(!r.isError, name);
    assert.ok(JSON.parse(text(r)).disclaimer, `${name} has a disclaimer`);
  }
  await close();
});

test("an API failure is a tool error, not a crash", async () => {
  const { client: api } = fakeClient({});
  const server = createMcpServer(api);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0.0.0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const r = await client.callTool({ name: "get_signals", arguments: { ticker: "X" } });
  assert.equal(r.isError, true);
  assert.match(text(r), /get_signals failed: HTTP 404/);
  await client.close();
});

const CLI = fileURLToPath(new URL("../src/cli.js", import.meta.url));

function run(args: string[], input?: string): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    // Port 9 (discard) on localhost: any accidental network call fails fast.
    const child = spawn(process.execPath, [CLI, ...args], { env: { ...process.env, ADVIS0R_API: "http://127.0.0.1:9" } });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    if (input !== undefined) child.stdin.end(input);
  });
}

test("the bin lists every subcommand", async () => {
  const { code, stdout } = await run(["--help"]);
  assert.equal(code, 0);
  for (const c of ["stock", "reports", "discover", "lookup", "search", "signals", "crypto", "dash", "mcp"]) {
    assert.match(stdout, new RegExp(`\\n  ${c}\\b`), c);
  }
  assert.match(stdout, /not\s+financial\s+advice/);
});

test("a network failure exits 1 with a message", async () => {
  const { code, stderr } = await run(["stock", "WCC"]);
  assert.equal(code, 1);
  assert.match(stderr, /^advis0r: request failed/);
});

test("`advis0r mcp` answers tools/list over stdio", async () => {
  const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } } };
  const list = { jsonrpc: "2.0", id: 2, method: "tools/list" };
  const lines = [init, { jsonrpc: "2.0", method: "notifications/initialized" }, list].map((m) => JSON.stringify(m)).join("\n") + "\n";
  const { stdout } = await run(["mcp"], lines);
  const replies = stdout.trim().split("\n").map((l) => JSON.parse(l));
  const tools = replies.find((r) => r.id === 2).result.tools.map((t: { name: string }) => t.name);
  assert.deepEqual(tools, EXPECTED);
  assert.equal(replies.find((r) => r.id === 1).result.serverInfo.name, "advis0r");
  assert.ok(DISCLAIMER);
});
