# @profullstack/advis0r

advis0r.com from the terminal: stock and crypto research reports, topic
discovery, transcript search and management signals, a live terminal
dashboard, and an MCP server so an agent can drive the same commands.

> **Research aid, not financial advice.** Reports are generated from public
> information and automated analysis. They are not a guarantee, a personalized
> recommendation, or a substitute for professional advice.

It is a thin client over the public HTTP API at
<https://advis0r.pwa.pit.world> (endpoint list at `/api`). No account, no key,
no database.

## Install

```bash
npm i -g @profullstack/advis0r
# or run it without installing
npx -y @profullstack/advis0r stock WCC
```

Node 20 or newer. `advis0r dash` uses [@profullstack/hqtui](https://www.npmjs.com/package/@profullstack/hqtui),
which targets Node 22.6+.

## Commands

| Command | API | What you get |
| --- | --- | --- |
| `advis0r stock <SYMBOL>` | `/api/ticker` | Price (delayed flag, timestamp), overall score, confidence, technical score, classification, AI provider/model and thesis, top catalysts and risks, newest 5 sources, report age |
| `advis0r reports [--sort recent\|score\|ticker] [--limit N]` | `/api/reports` | Every stored report |
| `advis0r discover <topic> [--horizon 1\|2] [--limit N]` | `/api/discover` | A ranked watchlist for a topic (slow: each candidate is analyzed) |
| `advis0r lookup <query>` | `/api/lookup` | Ticker by company name (`rivian` gives `RIVN`) |
| `advis0r search <query>` | `/api/search` | Full-text search over indexed transcripts |
| `advis0r signals <TICKER>` | `/api/signals` | What management said, as typed signals with quotes |
| `advis0r crypto [PAIR]` | `/api/crypto/assets`, `/api/crypto/report` | Every pair, or one pair's report (`BTC/USD`, `eth`, `sol-usdt`) |
| `advis0r dash [TICKERS...]` | `/api/ticker` | Terminal dashboard, refreshed every 60s |
| `advis0r mcp` | all of the above | stdio MCP server |

Every data command takes `--json` and prints the raw API payload, with a
`disclaimer` field guaranteed. Human output is a compact summary or table with
the disclaimer once, as a footer.

```text
$ advis0r stock WCC
WCC  WESCO International, Inc. (NYSE)
Price       $328.00  delayed  as of 2026-12-01 20:59Z
Score       57.2/100  confidence 80%  technical 41.2  conservative
AI          c0mpute / huihui_ai/qwen3.5-abliterated:4b
Thesis      WESCO International (WCC) recently reset its 2026 guidance, ...
Catalysts
  + Within CSS, we have also increased our outlook for Wesco Data Center ...
Risks
  - Backlog up 16% year-over-year, driven by continued project wins ...
Sources (newest 5 of 43)
  2026-12-01  GuruFocus: A Look at WESCO International Inc (WCC) After ...
Report      7m ago (2026-12-02 13:04Z)

Research aid, not financial advice.
```

### Options

- `--api <url>`: API base URL. Also `ADVIS0R_API`. Default
  `https://advis0r.pwa.pit.world`.
- `stock --bars`: include the daily OHLCV bars in `--json` output (left out of
  the human view on purpose).

### Dashboard

`advis0r dash` with no tickers shows the ten best-scored reports. Click a row,
or use the arrow keys, to read its thesis; hover highlights; `r` refreshes now;
`q` quits. Piped (no TTY), it prints the same table once and exits.

## MCP

`advis0r mcp` speaks MCP over stdio. Its tools map one to one onto the
subcommands, with the same names the hosted MCP uses:

| Tool | Subcommand |
| --- | --- |
| `get_stock_report` `{ symbol, include_bars? }` | `stock` |
| `list_reports` `{ sort?, limit? }` | `reports` |
| `discover` `{ topic, horizon?, limit? }` | `discover` |
| `lookup_ticker` `{ query, limit? }` | `lookup` |
| `search_transcripts` `{ query, limit? }` | `search` |
| `get_signals` `{ ticker }` | `signals` |
| `crypto_assets` `{}` | `crypto` |
| `get_crypto_report` `{ pair }` | `crypto <PAIR>` |

Every tool is read-only and returns the JSON payload with a `disclaimer`.

Claude Code:

```bash
claude mcp add advis0r -- npx -y @profullstack/advis0r mcp
```

Any MCP client config:

```json
{
  "mcpServers": {
    "advis0r": { "command": "npx", "args": ["-y", "@profullstack/advis0r", "mcp"] }
  }
}
```

## Library

```ts
import { Advis0rClient, renderStock } from "@profullstack/advis0r";

const api = new Advis0rClient();            // or { baseUrl: "http://localhost:3000" }
console.log(renderStock(await api.ticker("WCC")));
```

## Development

```bash
cd packages/cli
npm ci
npm test          # tsc build, then node --test dist/test/*.check.js
node dist/src/cli.js stock WCC
```

Test files are named `*.check.ts`, not `*.test.ts`, and the app's `bun test` is
scoped to `./test`, so the repository's Bun suite never runs them.

## License

MIT
