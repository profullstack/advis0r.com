/**
 * Read-only queries over the transcript/signal index, shared by the JSON API
 * (src/server.ts) and the MCP server (src/mcp/server.ts) so both answer from
 * the same SQL.
 */
import type { Client } from "@libsql/client";
import { segmentsMatch } from "./fts.ts";

/** Full-text search over transcript segments, with a substring fallback. */
export async function searchSegments(db: Client, q: string, limit: number): Promise<any[]> {
  const match = segmentsMatch(db, q);
  let rows: any[] = [];
  if (match) {
    const rs = await db.execute({
      sql: `SELECT text, speaker, ticker, event_date FROM segments_fts
            WHERE ${match.where} LIMIT ?`,
      args: [match.arg, limit],
    });
    rows = rs.rows;
  }
  // Fallback: substring scan when FTS finds nothing (e.g. rare tokens).
  if (rows.length === 0) {
    const rs = await db.execute({
      sql: `SELECT s.text AS text, s.speaker AS speaker, t.primary_ticker AS ticker,
                   t.event_date AS event_date
            FROM transcript_segments s JOIN transcripts t ON t.id = s.transcript_id
            WHERE s.text LIKE ? LIMIT ?`,
      args: [`%${q.replace(/[%_]/g, "")}%`, limit],
    });
    rows = rs.rows;
  }
  return rows;
}

/** Extracted (non-boilerplate) signals for one ticker, newest first. */
export async function tickerSignals(db: Client, ticker: string, limit = 200): Promise<any[]> {
  const rs = await db.execute({
    sql: `SELECT ticker, signal_type, direction, strength, specificity, quote,
                 event_date, source_url, source_tier, speaker, speaker_title,
                 provenance, start_ms
          FROM signals WHERE ticker = ? AND COALESCE(is_boilerplate, 0) = 0
          ORDER BY event_date DESC LIMIT ?`,
    args: [ticker.toUpperCase(), limit],
  });
  return rs.rows;
}

/**
 * Tickers worth considering for a topic: those whose transcripts mention it,
 * else the tickers with the most usable signals.
 */
export async function candidateTickers(db: Client, topic: string | null, limit: number): Promise<string[]> {
  try {
    const match = topic ? segmentsMatch(db, topic) : null;
    if (match) {
      const rs = await db.execute({
        sql: `SELECT DISTINCT ticker FROM segments_fts WHERE ${match.where} LIMIT ?`,
        args: [match.arg, limit],
      });
      const t = rs.rows.map((r) => String(r.ticker)).filter(Boolean);
      if (t.length) return t;
    }
    const rs = await db.execute({
      sql: `SELECT ticker, COUNT(*) n FROM signals WHERE COALESCE(is_boilerplate, 0) = 0
            GROUP BY ticker ORDER BY n DESC LIMIT ?`,
      args: [limit],
    });
    return rs.rows.map((r) => String(r.ticker)).filter(Boolean);
  } catch {
    return [];
  }
}
