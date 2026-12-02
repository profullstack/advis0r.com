// `advis0r dash`: an hqtui dashboard of tickers, refreshed every 60s.
// Click a row (or use the arrow keys) to see its thesis; r refreshes; q quits.

import type { Container } from "@profullstack/hqtui";
import { DISCLAIMER, type Advis0rClient, type StockReport } from "./api.js";
import { age, clean, num, price, table } from "./format.js";

export interface DashRow {
  ticker: string;
  name: string;
  score?: number;
  confidence?: number;
  technical?: number;
  price?: number;
  delayed?: boolean;
  generatedAt?: string;
  thesis?: string;
  ai?: string;
  error?: string;
}

export interface DashState {
  rows: DashRow[];
  selected: number;
  hovered: number;
  loading: boolean;
  updatedAt?: number;
  error?: string;
  baseUrl: string;
}

export const REFRESH_MS = 60_000;

export function toRow(r: StockReport): DashRow {
  const ai = r.aiAnalysis ?? null;
  return {
    ticker: r.ticker,
    name: clean(r.companyName ?? ""),
    score: r.overallScore,
    confidence: r.confidence,
    technical: r.technicalScore?.score,
    price: r.lastPrice,
    delayed: r.delayed,
    generatedAt: r.reportGeneratedAt,
    thesis: clean(ai?.analysis?.thesis || r.analysis?.thesis || ""),
    ai: ai?.provider ? `${ai.provider}${ai.model ? ` / ${ai.model}` : ""}` : "offline",
  };
}

/** With no tickers given, the dashboard shows the ten best-scored reports. */
export async function resolveTickers(client: Advis0rClient, tickers: string[]): Promise<string[]> {
  if (tickers.length) return tickers.map((t) => t.toUpperCase());
  const idx = await client.reports({ sort: "score", limit: 10 });
  return idx.reports.map((r) => r.ticker);
}

export async function loadRows(client: Advis0rClient, tickers: string[], concurrency = 4): Promise<DashRow[]> {
  const out: DashRow[] = new Array(tickers.length);
  let next = 0;
  const worker = async () => {
    while (next < tickers.length) {
      const i = next++;
      const t = tickers[i]!;
      try {
        out[i] = toRow(await client.ticker(t));
      } catch (err) {
        out[i] = { ticker: t, name: "", error: err instanceof Error ? err.message : String(err) };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, tickers.length) }, worker));
  return out;
}

const COLUMNS = [
  { key: "ticker", title: "Ticker", width: 7 },
  { key: "name", title: "Company" },
  { key: "score", title: "Score", width: 6, align: "right" as const },
  { key: "confidence", title: "Conf", width: 5, align: "right" as const },
  { key: "technical", title: "Tech", width: 6, align: "right" as const },
  { key: "price", title: "Price", width: 12, align: "right" as const },
  { key: "age", title: "Age", width: 8, align: "right" as const },
];

function cells(r: DashRow, now: number): Record<string, string> {
  return {
    ticker: r.ticker,
    name: r.error ? `error: ${r.error}` : r.name,
    score: num(r.score),
    confidence: num(r.confidence, 0),
    technical: num(r.technical),
    price: price(r.price) + (r.delayed ? "*" : ""),
    age: age(r.generatedAt, now),
  };
}

/** Pure view: draws the state into an hqtui container. Testable headless. */
export function drawDash(ui: Container, state: DashState, now = Date.now(), handlers: DashHandlers = {}): void {
  const rows = state.rows.map((r) => cells(r, now));
  const sel = state.rows[state.selected];
  const status = state.loading
    ? "refreshing…"
    : state.updatedAt
      ? `updated ${age(new Date(state.updatedAt).toISOString(), now)}, every 60s`
      : "";
  ui.column({ gap: 0 }, (col) => {
    col.panel(
      { title: `advis0r  ${state.rows.length} tickers`, subtitle: status, size: "1fr" },
      (p) => {
        if (state.error) p.text(`error: ${state.error}`);
        p.table({
          rows,
          columns: COLUMNS,
          selected: state.selected,
          hovered: state.hovered,
          followSelection: true,
          scrollbar: true,
          onSelectRow: handlers.onSelect,
          onHoverRow: handlers.onHover,
        });
      },
    );
    col.panel({ title: sel ? `${sel.ticker}  ${sel.name}` : "Detail", size: 7 }, (p) => {
      if (sel) {
        p.text(`AI: ${sel.ai ?? "-"}`);
        p.text(sel.error ? `error: ${sel.error}` : sel.thesis || "No thesis yet.");
      }
    });
    col.text(`${DISCLAIMER}  * delayed price  ${state.baseUrl}   ↑↓/click select  r refresh  q quit`, { size: 1, dim: true });
  });
}

export interface DashHandlers {
  onSelect?: (visibleRow: number) => void;
  onHover?: (visibleRow: number | null) => void;
}

/** Non-TTY fallback (pipes, CI): print the same table once and exit. */
export function renderDashText(state: DashState, now = Date.now()): string {
  return (
    table(state.rows, [
      { title: "Ticker", value: (r) => r.ticker },
      { title: "Company", value: (r) => (r.error ? `error: ${r.error}` : r.name), flex: true },
      { title: "Score", value: (r) => num(r.score), align: "right" },
      { title: "Conf", value: (r) => num(r.confidence, 0), align: "right" },
      { title: "Tech", value: (r) => num(r.technical), align: "right" },
      { title: "Price", value: (r) => price(r.price) + (r.delayed ? "*" : ""), align: "right" },
      { title: "Age", value: (r) => age(r.generatedAt, now), align: "right" },
    ]) + `\n* delayed price\n\n${DISCLAIMER}`
  );
}

export async function runDash(client: Advis0rClient, tickerArgs: string[]): Promise<void> {
  const state: DashState = { rows: [], selected: 0, hovered: -1, loading: true, baseUrl: client.baseUrl };
  const tickers = await resolveTickers(client, tickerArgs);
  state.rows = tickers.map((t) => ({ ticker: t, name: "loading…" }));

  if (!process.stdout.isTTY) {
    state.rows = await loadRows(client, tickers);
    process.stdout.write(renderDashText(state) + "\n");
    return;
  }

  const { createApp } = await import("@profullstack/hqtui");
  const app = await createApp({ fps: 30 });

  let inflight = false;
  const refresh = async () => {
    if (inflight) return;
    inflight = true;
    state.loading = true;
    app.invalidate();
    try {
      state.rows = await loadRows(client, tickers);
      state.error = undefined;
      state.updatedAt = Date.now();
    } catch (err) {
      state.error = err instanceof Error ? err.message : String(err);
    } finally {
      state.loading = false;
      inflight = false;
      app.invalidate();
    }
  };

  let moves = 0;
  let claimed = 0;
  const handlers: DashHandlers = {
    onSelect: (i) => {
      state.selected = Math.max(0, Math.min(state.rows.length - 1, i));
      app.invalidate();
    },
    onHover: (i) => {
      claimed = moves;
      state.hovered = i ?? -1;
      app.invalidate();
    },
  };

  app.on("key", (k) => {
    if (k.name === "up") state.selected = Math.max(0, state.selected - 1);
    else if (k.name === "down") state.selected = Math.min(state.rows.length - 1, state.selected + 1);
    else if (k.name === "r") void refresh();
    else return;
    app.invalidate();
  });
  // Clear the hover when a pointer move lands outside the table: the widget
  // only reports moves over its own rows, so a move nobody claimed means "left".
  app.on("mouse", () => {
    const seq = ++moves;
    setTimeout(() => {
      if (claimed < seq && state.hovered !== -1) {
        state.hovered = -1;
        app.invalidate();
      }
    }, 0);
  });

  app.render(({ ui }) => drawDash(ui, state, Date.now(), handlers));
  const timer = setInterval(() => void refresh(), REFRESH_MS);
  // Keep the age column honest between refreshes.
  const tick = setInterval(() => app.invalidate(), 10_000);
  void refresh();
  try {
    await app.start();
  } finally {
    clearInterval(timer);
    clearInterval(tick);
  }
}
