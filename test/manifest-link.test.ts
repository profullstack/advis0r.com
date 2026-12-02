/**
 * Every server-rendered page links the web app manifest.
 *
 * The store checks installability on the URL it is given, and a stock or
 * crypto report URL is what gets shared. Without the link those pages failed
 * every installability check (no manifest, so no name, icons or display).
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderMissingCryptoPage } from "../src/crypto/page.ts";
import { getPair } from "../src/crypto/pairs.ts";
import { renderMissingReportPage, shell } from "../src/reports/page.ts";

const OPTS = { appUrl: "https://advis0r.pwa.pit.world" };
const LINK = '<link rel="manifest" href="/manifest.webmanifest">';

describe("manifest link on server-rendered pages", () => {
  test("the report shell", () => {
    expect(shell({ title: "t", description: "d", canonical: "https://advis0r.pwa.pit.world/stocks/WCC" }, "")).toContain(LINK);
  });

  test("stock and crypto pages built on it", () => {
    expect(renderMissingReportPage("WCC", OPTS as never)).toContain(LINK);
    expect(renderMissingCryptoPage("bitcoin", getPair("BTC/USD"), OPTS as never)).toContain(LINK);
  });

  test("the manifest it points at meets the store's required checks", () => {
    const manifest = JSON.parse(readFileSync(join(import.meta.dir, "..", "public", "manifest.webmanifest"), "utf8"));
    expect(manifest.name).toBeTruthy();
    expect(manifest.short_name).toBeTruthy();
    expect(manifest.display).toBe("standalone");
    const sizes = (manifest.icons as Array<{ sizes: string; type: string }>).filter((i) => i.type === "image/png").map((i) => i.sizes);
    expect(sizes).toContain("192x192");
    expect(sizes).toContain("512x512");
  });
});
