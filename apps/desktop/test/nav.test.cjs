"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const nav = require("../src/nav.cjs");
const ws = require("../src/window-state.cjs");

test("app origin stays in the window", () => {
  assert.equal(nav.APP_URL, "https://advis0r.pwa.pit.world");
  assert.ok(nav.isAppUrl("https://advis0r.pwa.pit.world/stocks/WCC"));
  assert.ok(nav.isAllowedInWindow("https://advis0r.pwa.pit.world/crypto/btc-usd?x=1"));
});

test("look-alike and other origins are not the app", () => {
  for (const u of [
    "http://advis0r.pwa.pit.world/",
    "https://advis0r.pwa.pit.world.evil.com/",
    "https://evil.com/?https://advis0r.pwa.pit.world",
    "https://pwa.pit.world/",
    "not a url",
  ]) {
    assert.equal(nav.isAppUrl(u), false, u);
    assert.equal(nav.isAllowedInWindow(u), false, u);
  }
});

test("CoinPay sign-in and checkout run in the window, https only", () => {
  assert.ok(nav.isAllowedInWindow("https://coinpayportal.com/oauth/authorize?x=1"));
  assert.ok(nav.isAllowedInWindow("https://pay.coinpayportal.com/checkout/1"));
  assert.equal(nav.isAllowedInWindow("http://coinpayportal.com/"), false);
  assert.equal(nav.isAllowedInWindow("https://evilcoinpayportal.com/"), false);
});

test("only web and mail links are handed to the OS", () => {
  assert.ok(nav.isExternalSafe("https://example.com/"));
  assert.ok(nav.isExternalSafe("mailto:hello@example.com"));
  for (const u of ["file:///etc/passwd", "javascript:alert(1)", "smb://host/share", "ms-msdt:x", "garbage"]) {
    assert.equal(nav.isExternalSafe(u), false, u);
  }
});

test("window state round-trips and rejects off-screen positions", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "advis0r-ws-"));
  const file = path.join(dir, "s.json");
  const display = [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }];
  assert.deepEqual(ws.load(file, display), ws.DEFAULTS);

  const fakeWin = { getNormalBounds: () => ({ x: 50, y: 60, width: 1000, height: 700 }), isMaximized: () => true };
  ws.save(file, fakeWin);
  assert.deepEqual(ws.load(file, display), { x: 50, y: 60, width: 1000, height: 700, maximized: true });

  fs.writeFileSync(file, JSON.stringify({ x: 5000, y: 60, width: 1000, height: 700 }));
  const off = ws.load(file, display);
  assert.equal(off.x, undefined);
  assert.equal(off.width, 1000);
  fs.rmSync(dir, { recursive: true, force: true });
});
