/**
 * Server-rendered pricing page.
 *
 *   GET /pricing  -> what is free, what each credit pack costs and buys, and a
 *                    button that starts the purchase
 *
 * Public, and readable without JavaScript: the prices are in the HTML the
 * server sends. Every number comes from the constants the ledger and the
 * checkout use (FREE_MONTHLY_CREDITS, COST_PER_ANALYSIS, CREDIT_PACKAGES), so
 * the page cannot quote a price the checkout does not charge.
 *
 * Nothing is offered that cannot be bought:
 *
 *   - no CoinPay key        -> no packs, no prices, no buttons (POST
 *                              /api/credits/checkout would answer 503)
 *   - signed out            -> prices, and a button to sign in that comes back
 *                              here (the checkout needs an account)
 *   - signed in, unverified -> prices, no button: AI analysis is the only thing
 *                              a credit buys and it needs a confirmed email
 *   - signed in, verified   -> a Buy button per pack: POST /api/credits/checkout,
 *                              then on to CoinPay's hosted checkout
 */
import type { Client } from "@libsql/client";
import { readCookie, SESSION_COOKIE } from "../auth/routes.ts";
import { userForSession } from "../auth/service.ts";
import { shell } from "../reports/page.ts";
import { escapeHtml as e, escapeXml } from "../util/html.ts";
import { originFor } from "./codes.ts";
import { PAYMENT_METHODS } from "./coinpay.ts";
import { COST_PER_ANALYSIS, CREDIT_PACKAGES, FREE_MONTHLY_CREDITS, type CreditPackage } from "./ledger.ts";

export const PRICING_PATH = "/pricing";

/** Where a signed-out buyer signs in; public/auth.js sends them back here after. */
export const PRICING_SIGNIN_URL = `/?signin=1&next=${encodeURIComponent(PRICING_PATH)}`;

export interface PricingPageDeps {
  db: Client;
  /** Only `configured` is read: whether a checkout can be opened at all. */
  coinpay: { configured: boolean };
  appUrl: string;
}

const html = (body: string, status = 200) =>
  new Response(body, {
    status,
    // The page differs by session (and by whether payments are on), so it is
    // never cached or shared.
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });

const count = (n: number) => n.toLocaleString("en-US");

/** "$5" for whole dollars, "$7.50" otherwise. */
export const usd = (n: number) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);

/** How many AI analyses a number of credits runs. */
export const analysesFor = (credits: number) => Math.floor(credits / COST_PER_ANALYSIS);

const plural = (n: number, one: string, many: string) => `${count(n)} ${n === 1 ? one : many}`;

type Buyer = "signed_out" | "unverified" | "verified";

function packCard(pkg: CreditPackage, buyer: Buyer): string {
  const analyses = analysesFor(pkg.credits);
  const each = ((pkg.usd / pkg.credits) * 100).toFixed(2);
  const action =
    buyer === "verified"
      ? `<button class="primary" type="button" data-pack="${e(pkg.id)}">Buy ${e(pkg.label)} for ${usd(pkg.usd)}</button>`
      : buyer === "signed_out"
        ? `<form action="/" method="get"><input type="hidden" name="signin" value="1"><input type="hidden" name="next" value="${e(PRICING_PATH)}">
           <button class="primary">Sign in to buy ${e(pkg.label)}</button></form>`
        : "";
  return `<li class="price-card" data-package="${e(pkg.id)}">
      <h3>${e(pkg.label)}</h3>
      <p class="price-amount">${usd(pkg.usd)}</p>
      <p class="price-buys">Runs ${plural(analyses, "AI analysis", "AI analyses")}</p>
      <p class="price-each">${each}¢ per credit</p>
      ${action}
    </li>`;
}

export function renderPricingPage(opts: { origin: string; buyer: Buyer; paymentsEnabled: boolean }): string {
  const { buyer, paymentsEnabled } = opts;
  const perAnalysis = plural(COST_PER_ANALYSIS, "credit", "credits");
  const perCredit = `${plural(1, "credit", "credits")} runs ${plural(analysesFor(1), "AI analysis", "AI analyses")}`;

  const packs = paymentsEnabled
    ? `<ul class="price-grid">${CREDIT_PACKAGES.map((p) => packCard(p, buyer)).join("")}</ul>
       <p id="pricing-note" class="auth-note" role="status"></p>
       ${
         buyer === "signed_out"
           ? `<p class="hint price-hint">Buying needs an account, so the button signs you in first and brings you back here.
              No account yet? <a href="/?signup=1">Create a free account</a>.</p>`
           : buyer === "unverified"
             ? `<p class="auth-note bad" id="pricing-unverified">This account has no confirmed email address. AI analysis only runs for accounts with a confirmed email address, so packs cannot be bought here until the address is confirmed.</p>`
             : ""
       }
       <p class="hint price-hint">Each pack is a one-time payment through CoinPay's hosted checkout, in ${e(PAYMENT_METHODS)}.
       The credits are added to your account when CoinPay confirms the payment.</p>`
    : `<p class="auth-note" id="pricing-unavailable">Credit purchases are not available right now.</p>`;

  const body = `<section class="rp-head"><div>
      <h1>Pricing</h1>
      <p class="rp-lede">Reading advis0r is free. Credits pay for AI analysis: ${perCredit}.
      Every account gets ${count(FREE_MONTHLY_CREDITS)} free credits each month${paymentsEnabled ? ", and more can be bought in packs" : ""}.</p>
    </div></section>

    <section class="rp-section" id="free">
      <h2>Free</h2>
      <ul class="price-list">
        <li><strong>Without an account:</strong> the Discover watchlist, stock reports, crypto pages, transcript search and signals. No sign-in and no credits.</li>
        <li><strong>With a free account:</strong> ${count(FREE_MONTHLY_CREDITS)} credits each calendar month (UTC), added the first time you use your account that month. Unused credits stay in your balance.</li>
        <li>One AI analysis of one ticker costs ${perAnalysis}. If the analysis fails, the ${COST_PER_ANALYSIS === 1 ? "credit is" : "credits are"} refunded.</li>
        <li>AI analysis needs an account with a confirmed email address.</li>
        <li>Regenerating the report for a ticker on your watchlist costs no credits.</li>
      </ul>
      ${buyer === "signed_out" ? `<p><a class="rp-cta" href="/?signup=1">Create a free account</a></p>` : ""}
    </section>

    <section class="rp-section" id="packs">
      <h2>Credit packs</h2>
      ${packs}
    </section>
    ${
      paymentsEnabled && buyer === "verified"
        ? `<script>
  (function () {
    var note = document.getElementById("pricing-note");
    function say(msg, ok) { note.textContent = msg; note.className = "auth-note " + (ok ? "ok" : "bad"); }
    document.addEventListener("click", async function (ev) {
      var btn = ev.target.closest("[data-pack]");
      if (!btn) return;
      btn.disabled = true;
      say("Opening CoinPay checkout.", true);
      try {
        var res = await fetch("/api/credits/checkout", { method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" }, body: JSON.stringify({ packageId: btn.dataset.pack }) });
        var data = await res.json().catch(function () { return {}; });
        // The session ended since the page was rendered: sign in, then come back.
        if (res.status === 401) { window.location.href = ${JSON.stringify(PRICING_SIGNIN_URL)}; return; }
        var url = data.checkoutUrl || data.paymentUrl;
        if (!res.ok || !url) throw new Error(data.error || "Could not start the payment.");
        window.location.href = url;
      } catch (err) {
        say(err.message, false);
        btn.disabled = false;
      }
    });
  })();
  </script>`
        : ""
    }`;

  return shell(
    {
      title: "Pricing · advis0r",
      // No price is quoted anywhere on the page, the description included, while
      // nothing can be bought.
      description: `advis0r pricing: ${count(FREE_MONTHLY_CREDITS)} free credits a month for AI analysis${
        paymentsEnabled ? `, and credit packs from ${usd(Math.min(...CREDIT_PACKAGES.map((p) => p.usd)))}` : ""
      }.`,
      canonical: `${opts.origin}${PRICING_PATH}`,
    },
    body,
  );
}

export async function handlePricingPage(req: Request, path: string, deps: PricingPageDeps): Promise<Response | null> {
  if (path !== PRICING_PATH && path !== `${PRICING_PATH}/`) return null;
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  const user = await userForSession(deps.db, readCookie(req, SESSION_COOKIE));
  const buyer: Buyer = !user ? "signed_out" : user.emailVerified ? "verified" : "unverified";
  return html(
    renderPricingPage({
      origin: originFor(deps.appUrl, req.url),
      buyer,
      paymentsEnabled: deps.coinpay.configured,
    }),
  );
}

/** The page's `<url>` element for /sitemap.xml. */
export function pricingSitemapEntry(appUrl: string): string {
  const base = appUrl.replace(/\/$/, "");
  return `<url><loc>${escapeXml(base)}${PRICING_PATH}</loc><changefreq>monthly</changefreq><priority>0.5</priority></url>`;
}
