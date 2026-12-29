/**
 * The public pricing page (GET /pricing), against a real database.
 *
 * What is pinned here is the promise the page makes: a signed-out visitor gets
 * every pack's price in the HTML the server sends, each button leads to the
 * real checkout, and nothing is priced or offered that cannot be bought.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createClient, type Client } from "@libsql/client";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "../src/db/index.ts";
import { SESSION_COOKIE } from "../src/auth/routes.ts";
import { createSession } from "../src/auth/service.ts";
import { CoinPayClient, PAYMENT_METHODS } from "../src/credits/coinpay.ts";
import { COST_PER_ANALYSIS, CREDIT_PACKAGES, FREE_MONTHLY_CREDITS } from "../src/credits/ledger.ts";
import {
  PRICING_PATH,
  PRICING_SIGNIN_URL,
  analysesFor,
  handlePricingPage,
  pricingSitemapEntry,
  usd,
} from "../src/credits/pricing.ts";
import { handleCreditsRoute } from "../src/credits/routes.ts";
import { renderCryptoIndexPage } from "../src/crypto/page.ts";
import { renderSitemap } from "../src/reports/page.ts";

const APP = "https://advis0r.pwa.pit.world";
const live = new CoinPayClient({ apiKey: "cp_live_test", webhookSecret: "whsec_pricing_test", baseUrl: "https://coinpayportal.com/api" });
const off = new CoinPayClient({ apiKey: "", webhookSecret: "" });

const dir = mkdtempSync(join(tmpdir(), "advis0r-pricing-"));
let db: Client;
let verifiedCookie = "";
let unverifiedCookie = "";

beforeAll(async () => {
  db = createClient({ url: `file:${join(dir, "pricing.sqlite")}` });
  await migrate(db);
  const now = new Date().toISOString();
  await db.execute({
    sql: "INSERT INTO users (id, email, password_hash, email_verified_at, created_at) VALUES (?,?,?,?,?)",
    args: ["usr_verified", "buyer@example.com", "x", now, now],
  });
  await db.execute({
    sql: "INSERT INTO users (id, email, password_hash, email_verified_at, created_at) VALUES (?,?,?,?,?)",
    args: ["usr_unverified", "new@example.com", "x", null, now],
  });
  verifiedCookie = `${SESSION_COOKIE}=${await createSession(db, "usr_verified")}`;
  unverifiedCookie = `${SESSION_COOKIE}=${await createSession(db, "usr_unverified")}`;
});

afterAll(() => {
  db?.close();
  rmSync(dir, { recursive: true, force: true });
});

async function page(opts: { cookie?: string; coinpay?: { configured: boolean }; path?: string; method?: string } = {}) {
  const path = opts.path ?? PRICING_PATH;
  const res = await handlePricingPage(
    new Request(`${APP}${path}`, { method: opts.method ?? "GET", headers: opts.cookie ? { cookie: opts.cookie } : {} }),
    path,
    { db, coinpay: opts.coinpay ?? live, appUrl: APP },
  );
  return { res, body: res ? await res.text() : "" };
}

describe("GET /pricing, signed out", () => {
  test("is a 200 HTML page that is never cached", async () => {
    const { res, body } = await page();
    expect(res!.status).toBe(200);
    expect(res!.headers.get("content-type")).toContain("text/html");
    expect(res!.headers.get("cache-control")).toBe("no-store");
    expect(body).toContain("<h1>Pricing</h1>");
    expect(body).toContain(`<link rel="canonical" href="${APP}/pricing">`);
  });

  test("states the free allowance and what a credit buys, from the ledger's constants", async () => {
    const { body } = await page();
    expect(body).toContain(`${FREE_MONTHLY_CREDITS} credits each calendar month`);
    expect(body).toContain(`One AI analysis of one ticker costs ${COST_PER_ANALYSIS} credit`);
    expect(body).toContain("refunded");
    expect(body).toContain("confirmed email address");
  });

  test("lists every pack with its price and what it buys", async () => {
    const { body } = await page();
    expect(CREDIT_PACKAGES.length).toBeGreaterThan(0);
    for (const pkg of CREDIT_PACKAGES) {
      const card = body.split(`data-package="${pkg.id}"`)[1]!.split("</li>")[0]!;
      expect(card).toContain(`<h3>${pkg.label}</h3>`);
      expect(card).toContain(`<p class="price-amount">${usd(pkg.usd)}</p>`);
      expect(card).toContain(`Runs ${analysesFor(pkg.credits).toLocaleString("en-US")} AI analyses`);
    }
    expect(body).toContain(PAYMENT_METHODS);
    // The three packs the checkout sells today, spelled out once so a silent
    // change to the constants shows up in review.
    expect(CREDIT_PACKAGES.map((p) => `${usd(p.usd)}:${p.credits}`)).toEqual(["$5:250", "$10:600", "$25:2000"]);
  });

  test("each pack's button signs the visitor in and carries the way back", async () => {
    const { body } = await page();
    for (const pkg of CREDIT_PACKAGES) {
      const card = body.split(`data-package="${pkg.id}"`)[1]!.split("</li>")[0]!;
      expect(card).toContain('<form action="/" method="get">');
      expect(card).toContain('<input type="hidden" name="signin" value="1">');
      expect(card).toContain('<input type="hidden" name="next" value="/pricing">');
      expect(card).toContain(`<button class="primary">Sign in to buy ${pkg.label}</button>`);
    }
    expect(PRICING_SIGNIN_URL).toBe("/?signin=1&next=%2Fpricing");
    // Buying needs a session, so no direct Buy button is shown without one.
    expect(body).not.toContain("data-pack=");
    expect(body).not.toContain("/api/credits/checkout");
  });

  test("the copy carries no em or en dash", async () => {
    const { body } = await page();
    const main = body.split('<main class="rp-main">')[1]!.split("</main>")[0]!;
    expect(main).not.toMatch(/[\u2013\u2014]/);
  });

  test("/pricing/ is the same page; other paths and methods are not this handler's", async () => {
    expect((await page({ path: "/pricing/" })).res!.status).toBe(200);
    expect((await page({ path: "/pricing/extra" })).res).toBeNull();
    expect((await page({ path: "/" })).res).toBeNull();
    expect((await page({ method: "POST" })).res).toBeNull();
  });
});

describe("GET /pricing, signed in", () => {
  test("a verified account gets a Buy button per pack that the real checkout accepts", async () => {
    const { res, body } = await page({ cookie: verifiedCookie });
    expect(res!.status).toBe(200);
    expect(body).toContain('fetch("/api/credits/checkout"');
    expect(body).not.toContain("Sign in to buy");

    const real = globalThis.fetch;
    let n = 0;
    globalThis.fetch = (async () => {
      const id = `cs_pricing${String(++n).padStart(18, "0")}`;
      return new Response(JSON.stringify({ id, url: `https://coinpayportal.com/checkout/${id}` }), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;
    try {
      for (const pkg of CREDIT_PACKAGES) {
        expect(body).toContain(
          `<button class="primary" type="button" data-pack="${pkg.id}">Buy ${pkg.label} for ${usd(pkg.usd)}</button>`,
        );
        // The same body the page's script posts, sent to the real route.
        const checkout = await handleCreditsRoute(
          new Request(`${APP}/api/credits/checkout`, {
            method: "POST",
            headers: { "content-type": "application/json", cookie: verifiedCookie },
            body: JSON.stringify({ packageId: pkg.id }),
          }),
          "/api/credits/checkout",
          { db, coinpay: live, appUrl: APP },
        );
        expect(checkout!.status).toBe(200);
        const out = (await checkout!.json()) as Record<string, unknown>;
        expect(out).toMatchObject({ ok: true, credits: pkg.credits, amountUsd: pkg.usd });
        expect(String(out.checkoutUrl)).toStartWith("https://coinpayportal.com/checkout/cs_pricing");
      }
    } finally {
      globalThis.fetch = real;
    }
    const rs = await db.execute("SELECT COUNT(*) AS n FROM credit_purchases WHERE user_id = 'usr_verified' AND status = 'pending'");
    expect(Number(rs.rows[0]!.n)).toBe(CREDIT_PACKAGES.length);
  });

  test("an account without a confirmed email sees the prices but no button", async () => {
    const { res, body } = await page({ cookie: unverifiedCookie });
    expect(res!.status).toBe(200);
    for (const pkg of CREDIT_PACKAGES) expect(body).toContain(`<p class="price-amount">${usd(pkg.usd)}</p>`);
    expect(body).toContain('id="pricing-unverified"');
    expect(body).not.toContain("data-pack=");
    expect(body).not.toContain("Sign in to buy");
    expect(body).not.toContain("/api/credits/checkout");
  });
});

describe("GET /pricing when purchases are off", () => {
  test("shows the free allowance and no price or button for a pack nobody can buy", async () => {
    for (const cookie of [undefined, verifiedCookie]) {
      const { res, body } = await page({ cookie, coinpay: off });
      expect(res!.status).toBe(200);
      expect(body).toContain(`${FREE_MONTHLY_CREDITS} credits each calendar month`);
      expect(body).toContain("Credit purchases are not available right now.");
      expect(body).not.toContain("price-amount");
      expect(body).not.toContain("data-pack=");
      expect(body).not.toContain("Sign in to buy");
      for (const pkg of CREDIT_PACKAGES) expect(body).not.toContain(usd(pkg.usd));
    }
  });

  test("the checkout really is closed in that state", async () => {
    const res = await handleCreditsRoute(
      new Request(`${APP}/api/credits/checkout`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: verifiedCookie },
        body: JSON.stringify({ packageId: CREDIT_PACKAGES[0]!.id }),
      }),
      "/api/credits/checkout",
      { db, coinpay: off, appUrl: APP },
    );
    expect(res!.status).toBe(503);
  });
});

describe("links to /pricing", () => {
  test("the app's nav, the report pages, the crypto pages and the sitemap all reach it", async () => {
    const index = readFileSync(join(import.meta.dir, "../public/index.html"), "utf8");
    expect(index).toContain('<a href="/pricing">Pricing</a>');

    // Every server-rendered report-style page shares this chrome.
    const { body } = await page();
    expect(body.split('<nav class="rp-nav">')[1]!.split("</nav>")[0]).toContain('<a href="/pricing">Pricing</a>');
    expect(body.split('<footer class="rp-foot">')[1]!.split("</footer>")[0]).toContain('<a href="/pricing">Pricing</a>');

    expect(renderCryptoIndexPage([], new Map(), { appUrl: APP })).toContain('<a href="/pricing">Pricing</a>');

    const server = readFileSync(join(import.meta.dir, "../src/server.ts"), "utf8");
    expect(server).toContain('{ label: "Pricing", href: "/pricing" }');
    // Registered ahead of the SPA fallback, which would answer with index.html.
    expect(server.indexOf("handlePricingPage(req, p,")).toBeGreaterThan(0);
    expect(server.indexOf("handlePricingPage(req, p,")).toBeLessThan(server.indexOf("return await serveStatic(p)"));

    const sitemap = renderSitemap([], APP, pricingSitemapEntry(APP));
    expect(sitemap).toContain(`<loc>${APP}/pricing</loc>`);
  });
});
