#!/usr/bin/env node
// advis0r: public client CLI for the advis0r.com research API.

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Command, InvalidArgumentError } from "commander";
import { Advis0rClient, DEFAULT_API } from "./api.js";
import { withDisclaimer } from "./format.js";
import { getTool, type ToolName } from "./tools.js";
import { VERSION } from "./version.js";

function int(value: string): number {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n) || n <= 0) throw new InvalidArgumentError("must be a positive integer");
  return n;
}

function horizon(value: string): 1 | 2 {
  if (value === "1" || value === "2") return Number(value) as 1 | 2;
  throw new InvalidArgumentError("must be 1 or 2");
}

export function buildProgram(): Command {
  const program = new Command();
  program
    .name("advis0r")
    .description("advis0r.com stock and crypto research from the terminal. Research aid, not financial advice.")
    .version(VERSION)
    .option("--api <url>", `API base URL (env ADVIS0R_API, default ${DEFAULT_API})`)
    .showHelpAfterError();

  const client = () => new Advis0rClient({ baseUrl: program.opts<{ api?: string }>().api });

  const exec = async (name: ToolName, args: Record<string, unknown>, json: boolean | undefined) => {
    const t = getTool(name);
    const data = await t.run(client(), args as never);
    process.stdout.write(json ? JSON.stringify(withDisclaimer(data), null, 2) + "\n" : t.render(data) + "\n");
  };

  program
    .command("stock")
    .description("research report for one ticker")
    .argument("<symbol>", "ticker symbol, e.g. WCC")
    .option("--json", "raw JSON")
    .option("--bars", "include daily bars in --json output")
    .action((symbol: string, o: { json?: boolean; bars?: boolean }) =>
      exec("get_stock_report", { symbol, include_bars: o.bars }, o.json),
    );

  program
    .command("reports")
    .description("every stored report")
    .option("--sort <order>", "recent | score | ticker", "recent")
    .option("--limit <n>", "maximum rows", int)
    .option("--json", "raw JSON")
    .action((o: { sort: string; limit?: number; json?: boolean }) => {
      if (!["recent", "score", "ticker"].includes(o.sort)) throw new InvalidArgumentError("--sort must be recent, score or ticker");
      return exec("list_reports", { sort: o.sort, limit: o.limit }, o.json);
    });

  program
    .command("discover")
    .description("ranked watchlist for a topic (slow: analyzes each candidate)")
    .argument("<topic...>", "topic, e.g. uranium")
    .option("--horizon <q>", "horizon in quarters: 1 or 2", horizon)
    .option("--limit <n>", "maximum candidates", int)
    .option("--json", "raw JSON")
    .action((topic: string[], o: { horizon?: 1 | 2; limit?: number; json?: boolean }) =>
      exec("discover", { topic: topic.join(" "), horizon: o.horizon, limit: o.limit }, o.json),
    );

  program
    .command("lookup")
    .description("find a ticker by company name")
    .argument("<query...>", "company name, e.g. rivian")
    .option("--limit <n>", "maximum matches", int)
    .option("--json", "raw JSON")
    .action((query: string[], o: { limit?: number; json?: boolean }) =>
      exec("lookup_ticker", { query: query.join(" "), limit: o.limit }, o.json),
    );

  program
    .command("search")
    .description("full-text search over indexed transcripts")
    .argument("<query...>", "search text")
    .option("--limit <n>", "maximum results", int)
    .option("--json", "raw JSON")
    .action((query: string[], o: { limit?: number; json?: boolean }) =>
      exec("search_transcripts", { query: query.join(" "), limit: o.limit }, o.json),
    );

  program
    .command("signals")
    .description("signals extracted from what management said about a ticker")
    .argument("<ticker>", "ticker symbol")
    .option("--json", "raw JSON")
    .action((ticker: string, o: { json?: boolean }) => exec("get_signals", { ticker }, o.json));

  program
    .command("crypto")
    .description("list crypto pairs, or report on one pair (BTC/USD, eth, sol-usdt)")
    .argument("[pair]", "crypto pair; omit to list every pair")
    .option("--json", "raw JSON")
    .action((pair: string | undefined, o: { json?: boolean }) =>
      pair ? exec("get_crypto_report", { pair }, o.json) : exec("crypto_assets", {}, o.json),
    );

  program
    .command("dash")
    .description("live terminal dashboard of tickers, refreshed every 60s (default: top 10 by score)")
    .argument("[tickers...]", "tickers to watch")
    .action(async (tickers: string[]) => {
      const { runDash } = await import("./dash.js");
      await runDash(client(), tickers);
    });

  program
    .command("mcp")
    .description("run a stdio MCP server whose tools mirror these commands")
    .action(async () => {
      const { runStdioServer } = await import("./mcp.js");
      await runStdioServer(client());
    });

  return program;
}

export async function main(argv = process.argv): Promise<void> {
  try {
    await buildProgram().parseAsync(argv);
  } catch (err) {
    process.stderr.write(`advis0r: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  }
}

// Run when executed as the bin (including through an npm symlink), not when imported.
const invoked = process.argv[1] ? realpathSync(process.argv[1]) : "";
if (invoked === realpathSync(fileURLToPath(import.meta.url))) {
  void main();
}
