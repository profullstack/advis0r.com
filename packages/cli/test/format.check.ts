import assert from "node:assert/strict";
import { test } from "node:test";
import { DISCLAIMER, normalizePair, normalizeTicker, resolveBaseUrl, DEFAULT_API } from "../src/api.js";
import {
  age,
  decodeEntities,
  renderCryptoReport,
  renderReports,
  renderStock,
  table,
  withDisclaimer,
} from "../src/format.js";
import { NOW, ROUTES, STOCK } from "./fixtures.js";

const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;

test("stock report: the fields the brief asks for, once each, no bars", () => {
  const out = renderStock(STOCK as never, { now: NOW, width: 100 });
  assert.match(out, /^WCC {2}WESCO International, Inc\. \(NYSE\)/);
  assert.match(out, /Price {7}\$328\.00 {2}delayed {2}as of 2026-12-01 20:59Z/);
  assert.match(out, /Score {7}57\.2\/100 {2}confidence 80% {2}technical 41\.2 {2}conservative/);
  assert.match(out, /AI {10}c0mpute \/ qwen-test/);
  // The AI thesis wins over the offline one, with HTML entities decoded.
  assert.match(out, /Thesis {6}Data center demand drives Wesco's raised guidance\./);
  assert.doesNotMatch(out, /Offline thesis/);
  // Top three catalysts only.
  assert.equal(count(out, "\n  + "), 3);
  assert.doesNotMatch(out, /Fourth catalyst/);
  // Newest five sources, newest first; the oldest of six is dropped.
  assert.match(out, /Sources \(newest 5 of 6\)\n {2}2026-12-01 {2}New Pub: Newest article/);
  assert.doesNotMatch(out, /Old article/);
  assert.match(out, /Report {6}2h ago \(2026-12-02 13:00Z\)/);
  assert.equal(count(out, DISCLAIMER), 1);
  assert.ok(out.trimEnd().endsWith(DISCLAIMER), "disclaimer is the footer");
  // Never bulky bars: no block glyphs, and no bar data leaked into the text.
  assert.doesNotMatch(out, /[█▇▆▅▄▃▂▁]/);
  assert.doesNotMatch(out, /\b30[0-9]\.00\b/);
});

test("stock report falls back to the offline analysis when there is no AI run", () => {
  const out = renderStock({ ...STOCK, aiAnalysis: null } as never, { now: NOW, width: 100 });
  assert.match(out, /AI {10}offline \(deterministic\)/);
  assert.match(out, /Thesis {6}Offline thesis\./);
  assert.match(out, /\+ Offline catalyst/);
});

test("reports table and crypto report carry the footer once", () => {
  const r = renderReports(ROUTES["/api/reports"] as never, { now: NOW });
  assert.match(r, /WCC +WESCO +57\.2 +80 +\$328\.00 +2h ago/);
  assert.match(r, /2 of 2 reports/);
  assert.equal(count(r, DISCLAIMER), 1);
  const c = renderCryptoReport(ROUTES["/api/crypto/report"] as never, { now: NOW });
  assert.match(c, /\$59,779\.70 {2}\+0\.25% today/);
  assert.match(c, /cap 1\.20T \(#1\)/);
  assert.equal(count(c, DISCLAIMER), 1);
});

test("withDisclaimer keeps an existing disclaimer and adds one where missing", () => {
  assert.deepEqual(withDisclaimer({ a: 1, disclaimer: "keep" }), { a: 1, disclaimer: "keep" });
  assert.deepEqual(withDisclaimer({ a: 1 }), { a: 1, disclaimer: DISCLAIMER });
  assert.deepEqual(withDisclaimer([1]), { data: [1], disclaimer: DISCLAIMER });
});

test("helpers", () => {
  assert.equal(decodeEntities("Wesco&#x27;s &amp; co &#39;x&#39;"), "Wesco's & co 'x'");
  assert.equal(age("2026-12-02T14:59:30Z", NOW), "30s ago");
  assert.equal(age("2026-11-20T15:00:00Z", NOW), "12d ago");
  assert.equal(age(undefined, NOW), "-");
  assert.equal(normalizePair("btc"), "BTC/USD");
  assert.equal(normalizePair("sol-usdt"), "SOL/USDT");
  assert.equal(normalizeTicker(" $wcc "), "WCC");
  const prev = process.env.ADVIS0R_API;
  delete process.env.ADVIS0R_API;
  assert.equal(resolveBaseUrl(), DEFAULT_API);
  process.env.ADVIS0R_API = "http://localhost:3000/";
  assert.equal(resolveBaseUrl(), "http://localhost:3000");
  assert.equal(resolveBaseUrl("https://x.test//"), "https://x.test");
  if (prev === undefined) delete process.env.ADVIS0R_API;
  else process.env.ADVIS0R_API = prev;
});

test("table truncates flex columns to the width", () => {
  const t = table([{ a: "X", b: "y".repeat(200) }], [
    { title: "A", value: (r) => r.a },
    { title: "B", value: (r) => r.b, flex: true },
  ], 40);
  for (const line of t.split("\n")) assert.ok(line.length <= 40, line);
  assert.match(t, /…$/);
});
