import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToText } from "@profullstack/hqtui";
import { DISCLAIMER } from "../src/api.js";
import { drawDash, loadRows, renderDashText, resolveTickers, type DashState } from "../src/dash.js";
import { fakeClient, NOW } from "./fixtures.js";

test("dashboard defaults to the top reports by score", async () => {
  const { client, calls } = fakeClient();
  assert.deepEqual(await resolveTickers(client, []), ["WCC", "NVDA"]);
  const url = calls.urls[0]!;
  assert.equal(url.searchParams.get("sort"), "score");
  assert.deepEqual(await resolveTickers(client, ["aapl"]), ["AAPL"]);
});

test("rows load per ticker and a failure stays on its own row", async () => {
  const { client } = fakeClient();
  const rows = await loadRows(client, ["WCC", "NVDA"]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]!.score, 57.24);
  assert.equal(rows[0]!.technical, 41.23);

  const { client: broken } = fakeClient({});
  const bad = await loadRows(broken, ["ZZZ"]);
  assert.match(bad[0]!.error ?? "", /HTTP 404/);
});

test("the hqtui view draws the table, the selected thesis and the disclaimer", async () => {
  const { client } = fakeClient();
  const state: DashState = {
    rows: await loadRows(client, ["WCC"]),
    selected: 0,
    hovered: -1,
    loading: false,
    updatedAt: NOW - 30_000,
    baseUrl: "https://api.example.test",
  };
  const screen = renderToText(({ ui }) => drawDash(ui, state, NOW), { width: 120, height: 24 });
  assert.match(screen, /WCC/);
  assert.match(screen, /57\.2/);
  assert.match(screen, /\$328\.00\*/);
  assert.match(screen, /2h ago/);
  assert.match(screen, /Data center demand drives Wesco's raised guidance/);
  assert.match(screen, /Research aid, not financial advice/);

  const text = renderDashText(state, NOW);
  assert.equal(text.split(DISCLAIMER).length - 1, 1);
});
