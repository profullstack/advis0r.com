// One table of operations shared by the CLI and the MCP server, so a
// subcommand and its MCP tool cannot drift apart. The tool names are fixed:
// the remote MCP at <api>/mcp uses the same ones.

import { z } from "zod";
import type { Advis0rClient } from "./api.js";
import {
  renderCryptoAssets,
  renderCryptoReport,
  renderDiscover,
  renderLookup,
  renderReports,
  renderSearch,
  renderSignals,
  renderStock,
} from "./format.js";

export interface ToolDef<Shape extends z.ZodRawShape = z.ZodRawShape> {
  /** MCP tool name. */
  name: string;
  /** The CLI subcommand it mirrors. */
  command: string;
  description: string;
  input: Shape;
  run(client: Advis0rClient, args: z.infer<z.ZodObject<Shape>>): Promise<unknown>;
  render(data: unknown): string;
}

function tool<Shape extends z.ZodRawShape>(def: ToolDef<Shape>): ToolDef<Shape> {
  return def;
}

const sort = z.enum(["recent", "score", "ticker"]);

export const TOOLS = [
  tool({
    name: "get_stock_report",
    command: "stock",
    description:
      "Stored research report for one stock ticker: price (delayed flag, timestamp), overall score, confidence, technical score, classification, AI provider/model and thesis, catalysts, risks, sources and report age.",
    input: {
      symbol: z.string().min(1).describe("Ticker symbol, e.g. WCC"),
      include_bars: z.boolean().optional().describe("Include the daily OHLCV bars (large). Default false."),
    },
    async run(client, { symbol, include_bars }) {
      const report = await client.ticker(symbol);
      if (include_bars) return report;
      const { bars: _bars, ...rest } = report;
      return rest;
    },
    render: (d) => renderStock(d as never),
  }),
  tool({
    name: "list_reports",
    command: "reports",
    description: "Every stored stock report: ticker, company, score, confidence, price, classification and age.",
    input: {
      sort: sort.optional().describe("recent | score | ticker"),
      limit: z.number().int().positive().max(500).optional().describe("Maximum rows"),
    },
    run: (client, args) => client.reports(args),
    render: (d) => renderReports(d as never),
  }),
  tool({
    name: "discover",
    command: "discover",
    description:
      "Build a ranked watchlist for a topic (e.g. 'uranium', 'data center power'). Slow: each candidate is analyzed.",
    input: {
      topic: z.string().min(1).describe("Theme or topic to research"),
      horizon: z.union([z.literal(1), z.literal(2)]).optional().describe("Horizon in quarters: 1 or 2"),
      limit: z.number().int().positive().max(50).optional().describe("Maximum candidates"),
    },
    run: (client, args) => client.discover(args),
    render: (d) => renderDiscover(d as never),
  }),
  tool({
    name: "lookup_ticker",
    command: "lookup",
    description: "Find a ticker symbol by company name (rivian -> RIVN).",
    input: {
      query: z.string().min(1).describe("Company name or partial symbol"),
      limit: z.number().int().positive().max(50).optional(),
    },
    run: (client, { query, limit }) => client.lookup(query, limit),
    render: (d) => renderLookup(d as never),
  }),
  tool({
    name: "search_transcripts",
    command: "search",
    description: "Full-text search over indexed earnings-call transcripts and articles.",
    input: {
      query: z.string().min(1).describe("Search text"),
      limit: z.number().int().positive().max(100).optional(),
    },
    run: (client, { query, limit }) => client.search(query, limit),
    render: (d) => renderSearch(d as never),
  }),
  tool({
    name: "get_signals",
    command: "signals",
    description: "Signals extracted from what management actually said about a ticker, with quotes and sources.",
    input: { ticker: z.string().min(1).describe("Ticker symbol") },
    run: (client, { ticker }) => client.signals(ticker),
    render: (d) => renderSignals(d as never),
  }),
  tool({
    name: "crypto_assets",
    command: "crypto",
    description: "Every crypto pair advis0r can price, and whether it is trading.",
    input: {},
    run: (client) => client.cryptoAssets(),
    render: (d) => renderCryptoAssets(d as never),
  }),
  tool({
    name: "get_crypto_report",
    command: "crypto <PAIR>",
    description: "Research report for one crypto pair (BTC/USD, ETH, sol-usdt): price, technicals, score, market data.",
    input: { pair: z.string().min(1).describe("Pair such as BTC/USD; a bare asset means /USD") },
    run: (client, { pair }) => client.cryptoReport(pair),
    render: (d) => renderCryptoReport(d as never),
  }),
] as const;

export type ToolName = (typeof TOOLS)[number]["name"];

export function getTool(name: ToolName): ToolDef {
  const t = TOOLS.find((x) => x.name === name);
  if (!t) throw new Error(`unknown tool ${name}`);
  return t as unknown as ToolDef;
}
