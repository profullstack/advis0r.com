/* Authentication UI (PRD v3 §7).

   Accounts only — nothing in the app is gated. Signing in is optional and the
   watchlist, search and signals views work exactly as before without it. */

const authState = { user: null, coinpay: { enabled: false, linked: false, hasPassword: false } };

const aEsc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

async function authApi(path, body) {
  const res = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

async function refreshAuth() {
  try {
    const r = await authApi("/api/auth/me");
    authState.user = r.user;
    authState.coinpay = r.coinpay || { enabled: false, linked: false, hasPassword: false };
  } catch {
    authState.user = null;
  }
  renderAuthBar();
  // Views that depend on the signed-in user (the saved watchlist) listen for
  // this rather than polling.
  window.dispatchEvent(new CustomEvent("advis0r:auth-changed"));
}

function renderAuthBar() {
  const el = document.getElementById("authbar");
  if (!el) return;
  const u = authState.user;
  // An account created by Sign in with CoinPay has a placeholder address and no
  // password: show its name, and no "verify your email" nag it cannot act on.
  const coinpayOnly = authState.coinpay.linked && !authState.coinpay.hasPassword;
  el.innerHTML = u
    ? `<span class="auth-who" title="${aEsc(coinpayOnly ? "Signed in with CoinPay" : u.email)}">${aEsc(
        u.displayName || (coinpayOnly ? "CoinPay user" : u.email),
      )}</span>${
        u.emailVerified || coinpayOnly ? "" : ' <span class="auth-unverified" title="Check your inbox for the verification link">unverified</span>'
      } <button class="auth-link" id="auth-account">Account</button> <button class="auth-link" id="auth-logout">Sign out</button>`
    : `<button class="auth-link" id="auth-signin">Sign in</button>`;
}

/* ---- return path ----
   /pricing sends a signed-out buyer to /?signin=1&next=/pricing so they land
   back on the page they came from. `next` is only ever a path on this origin:
   anything else (another host, //host, a scheme) is dropped. It lives in memory,
   so it dies with the page; it is written to sessionStorage only for the
   Sign in with CoinPay round trip, which leaves the page and comes back. */

const NEXT_KEY = "advis0r:auth-next";
const NEXT_MAX_AGE_MS = 15 * 60 * 1000;
let authNext = null;

const LOCAL_PATH = /^\/(?![\/\\])/;

function safeNext(raw) {
  if (typeof raw !== "string" || !LOCAL_PATH.test(raw)) return null;
  try {
    const u = new URL(raw, location.origin);
    if (u.origin !== location.origin) return null;
    // Checked again after parsing: "/.//host" normalizes to "//host".
    const path = u.pathname + u.search + u.hash;
    return LOCAL_PATH.test(path) ? path : null;
  } catch {
    return null;
  }
}

/** Kept as its own function so the one place that leaves the page is obvious. */
function goTo(path) {
  window.location.assign(path);
}

/** After a successful sign-in: go back to where the visitor came from, once. */
function followNext() {
  const next = authNext;
  authNext = null;
  if (!next) return false;
  goTo(next);
  return true;
}

/** Sign in with CoinPay leaves the page: carry the return path across it. */
function stashNext() {
  if (!authNext) return;
  try {
    sessionStorage.setItem(NEXT_KEY, JSON.stringify({ path: authNext, at: Date.now() }));
  } catch { /* storage unavailable: the visitor lands on the home page */ }
}

/** Read the stashed return path back, once; stale or malformed ones are dropped. */
function takeStashedNext() {
  try {
    const raw = sessionStorage.getItem(NEXT_KEY);
    sessionStorage.removeItem(NEXT_KEY);
    const saved = raw ? JSON.parse(raw) : null;
    const age = saved ? Date.now() - Number(saved.at) : NaN;
    if (!(age >= 0 && age <= NEXT_MAX_AGE_MS)) return null;
    return safeNext(saved.path);
  } catch {
    return null;
  }
}

/* ---- modal ---- */

function closeAuth() {
  document.getElementById("auth-modal")?.remove();
}

function openAuth(mode = "login", prefill = {}) {
  closeAuth();
  const el = document.createElement("div");
  el.id = "auth-modal";
  el.className = "modal";
  el.innerHTML = `<div class="modal-backdrop" data-auth-close></div>
    <div class="modal-panel auth-panel"><div id="auth-body"></div></div>`;
  document.body.appendChild(el);
  renderAuthForm(mode, prefill);
}

function authNote(msg, kind = "info") {
  const n = document.getElementById("auth-note");
  if (n) n.innerHTML = `<p class="auth-note ${kind}">${aEsc(msg)}</p>`;
}

function renderAuthForm(mode, prefill = {}) {
  const body = document.getElementById("auth-body");
  if (!body) return;
  const email = aEsc(prefill.email || "");

  // Sign in with CoinPay comes first on both sign-in and sign-up: one CoinPay
  // account signs in across every Profullstack site.
  const coinpay = authState.coinpay.enabled
    ? `<a class="primary coinpay-btn" id="auth-coinpay" href="/api/v1/coinpay/oauth/start">Sign in with CoinPay</a>
       <p class="auth-or"><span>or use email</span></p>`
    : "";
  const forms = {
    login: `
      <h2 class="auth-h">Sign in</h2>
      ${coinpay}
      <label class="auth-l">Email<input id="auth-email" type="email" autocomplete="email" value="${email}" required></label>
      <label class="auth-l">Password<input id="auth-password" type="password" autocomplete="current-password" required></label>
      <div id="auth-note"></div>
      <button class="primary auth-submit" id="auth-do-login">Sign in</button>
      <p class="auth-alt"><a href="#" data-auth-mode="signup">Create an account</a> · <a href="#" data-auth-mode="forgot">Forgot password?</a></p>`,
    signup: `
      <h2 class="auth-h">Create an account</h2>
      ${coinpay}
      <label class="auth-l">Email<input id="auth-email" type="email" autocomplete="email" value="${email}" required></label>
      <div id="auth-profile"></div>
      <label class="auth-l">Password<input id="auth-password" type="password" autocomplete="new-password" required>
        <span class="auth-hint">At least 10 characters. A memorable passphrase beats a short complex one.</span></label>
      <div id="auth-note"></div>
      <button class="primary auth-submit" id="auth-do-signup">Create account</button>
      <p class="auth-alt"><a href="#" data-auth-mode="login">I already have an account</a></p>`,
    forgot: `
      <h2 class="auth-h">Reset your password</h2>
      <p class="auth-sub">We'll email you a link to choose a new password.</p>
      <label class="auth-l">Email<input id="auth-email" type="email" autocomplete="email" value="${email}" required></label>
      <div id="auth-note"></div>
      <button class="primary auth-submit" id="auth-do-forgot">Send reset link</button>
      <p class="auth-alt"><a href="#" data-auth-mode="login">Back to sign in</a></p>`,
    reset: `
      <h2 class="auth-h">Choose a new password</h2>
      <label class="auth-l">New password<input id="auth-password" type="password" autocomplete="new-password" required>
        <span class="auth-hint">At least 10 characters.</span></label>
      <div id="auth-note"></div>
      <button class="primary auth-submit" id="auth-do-reset">Set new password</button>`,
  };
  body.innerHTML = forms[mode] || forms.login;
  // Signup only: the shared profile fields (names, company, title, LinkedIn),
  // rendered by the server into <template id="pfs-signup-fields">.
  const tpl = document.getElementById("pfs-signup-fields");
  const slot = document.getElementById("auth-profile");
  if (slot && tpl) slot.replaceWith(tpl.content.cloneNode(true));
  body.querySelector("input")?.focus();
}

function busy(id, on, label) {
  const b = document.getElementById(id);
  if (!b) return;
  b.disabled = on;
  b.textContent = on ? "Working…" : label;
}

/* ---- actions ---- */

async function doSignup() {
  const email = document.getElementById("auth-email")?.value.trim();
  const password = document.getElementById("auth-password")?.value ?? "";
  const profile = {};
  document.querySelectorAll("#auth-body .pfs-profile input").forEach((i) => (profile[i.name] = i.value.trim()));
  busy("auth-do-signup", true, "Create account");
  try {
    const r = await authApi("/api/auth/signup", { ...profile, email, password });
    authNote(r.message || "Check your email for a verification link.", "ok");
    // Only present when no mail transport is configured (local development).
    if (r.devVerifyUrl) authNote(`Dev mode — verify here: ${r.devVerifyUrl}`, "ok");
  } catch (e) {
    authNote(e.message, "bad");
  } finally {
    busy("auth-do-signup", false, "Create account");
  }
}

async function doLogin() {
  const email = document.getElementById("auth-email")?.value.trim();
  const password = document.getElementById("auth-password")?.value ?? "";
  busy("auth-do-login", true, "Sign in");
  try {
    await authApi("/api/auth/login", { email, password });
    await refreshAuth();
    closeAuth();
    followNext();
  } catch (e) {
    authNote(e.message, "bad");
  } finally {
    busy("auth-do-login", false, "Sign in");
  }
}

async function doForgot() {
  const email = document.getElementById("auth-email")?.value.trim();
  busy("auth-do-forgot", true, "Send reset link");
  try {
    const r = await authApi("/api/auth/request-reset", { email });
    authNote(r.message || "If that address has an account, a reset link is on its way.", "ok");
    if (r.devResetUrl) authNote(`Dev mode — reset here: ${r.devResetUrl}`, "ok");
  } catch (e) {
    authNote(e.message, "bad");
  } finally {
    busy("auth-do-forgot", false, "Send reset link");
  }
}

async function doReset(token) {
  const password = document.getElementById("auth-password")?.value ?? "";
  busy("auth-do-reset", true, "Set new password");
  try {
    await authApi("/api/auth/reset", { token, password });
    authNote("Password updated. You can sign in now.", "ok");
    setTimeout(() => renderAuthForm("login"), 1200);
  } catch (e) {
    authNote(e.message, "bad");
  } finally {
    busy("auth-do-reset", false, "Set new password");
  }
}

/* ---- account: Connect / Disconnect CoinPay ---- */

function openAccount() {
  closeAuth();
  const u = authState.user;
  if (!u) return;
  const cp = authState.coinpay;
  const coinpayOnly = cp.linked && !cp.hasPassword;
  const el = document.createElement("div");
  el.id = "auth-modal";
  el.className = "modal";
  const coinpaySection = !cp.enabled && !cp.linked
    ? ""
    : cp.linked
      ? `<p class="auth-sub">CoinPay is connected: you can sign in here with your CoinPay account.</p>
         ${coinpayOnly
           ? `<p class="auth-sub">This account was created with CoinPay, which is its only way in, so it cannot be disconnected.</p>`
           : `<button class="auth-link" id="coinpay-disconnect">Disconnect CoinPay</button>`}`
      : `<p class="auth-sub">Connect your CoinPay account to sign in here with it.</p>
         <a class="primary coinpay-btn" href="/api/v1/coinpay/oauth/start?mode=link">Connect CoinPay</a>`;
  el.innerHTML = `<div class="modal-backdrop" data-auth-close></div>
    <div class="modal-panel auth-panel">
      <h2 class="auth-h">Account</h2>
      <p class="auth-sub">${aEsc(u.displayName || "")}${coinpayOnly ? "" : ` &lt;${aEsc(u.email)}&gt;`}</p>
      ${coinpaySection ? `<h3 class="auth-h">CoinPay</h3>${coinpaySection}` : ""}
      <div id="auth-note"></div>
    </div>`;
  document.body.appendChild(el);
}

async function disconnectCoinPay() {
  try {
    await authApi("/api/v1/coinpay/disconnect", {});
    await refreshAuth();
    openAccount();
    authNote("CoinPay disconnected.", "ok");
  } catch (e) {
    authNote(e.message, "bad");
  }
}

const COINPAY_MESSAGES = {
  linked: ["CoinPay connected. You can sign in with it from now on.", "ok"],
  signed_in: ["Signed in with CoinPay.", "ok"],
  welcome: ["Welcome: your account was created with CoinPay.", "ok"],
  not_configured: ["Sign in with CoinPay is not available right now.", "bad"],
  rate_limited: ["Too many attempts. Try again in a few minutes.", "bad"],
  sign_in_first: ["Sign in to this account first, then connect CoinPay from Account.", "bad"],
  bad_state: ["That CoinPay sign-in expired or did not start here. Try again.", "bad"],
  denied: ["CoinPay sign-in was cancelled.", "bad"],
  bad_request: ["CoinPay sign-in failed. Try again.", "bad"],
  exchange_failed: ["CoinPay sign-in failed. Try again.", "bad"],
  linked_elsewhere: ["That CoinPay account is already connected to another advis0r account.", "bad"],
  already_linked: ["This account already has a CoinPay account connected. Disconnect it first.", "bad"],
  disabled: ["This account is disabled.", "bad"],
};

/** The CoinPay callback sends people back to /?coinpay=… or /?coinpay_error=…. */
function handleCoinPayLanding() {
  const url = new URL(location.href);
  const outcome = url.searchParams.get("coinpay") || url.searchParams.get("coinpay_error");
  if (!outcome) return false;
  url.searchParams.delete("coinpay");
  url.searchParams.delete("coinpay_error");
  history.replaceState({}, "", url.pathname + url.search);
  const [msg, kind] = COINPAY_MESSAGES[outcome] || ["CoinPay sign-in failed. Try again.", "bad"];
  // Always read (and clear) the stashed return path; follow it only on success.
  const stashed = takeStashedNext();
  refreshAuth().then(() => {
    if (outcome === "linked") openAccount();
    else openAuth("login");
    if (outcome === "signed_in" || outcome === "welcome") {
      const body = document.getElementById("auth-body");
      if (body) body.innerHTML = `<h2 class="auth-h">Signed in</h2><div id="auth-note"></div>`;
      authNext = stashed;
      setTimeout(() => { closeAuth(); followNext(); }, 1500);
    }
    authNote(msg, kind);
  });
  return true;
}

/* ---- email link landing pages ---- */

async function handleAuthLanding() {
  const url = new URL(location.href);
  // /i/<code> and /invites send people here to sign up or sign in.
  if (url.searchParams.get("signup") === "1" || url.searchParams.get("signin") === "1") {
    const signup = url.searchParams.get("signup") === "1";
    const invited = url.searchParams.get("invited") === "1";
    // Only a sign-in carries a return path: a new account has to confirm its
    // email from another tab first.
    authNext = signup ? null : safeNext(url.searchParams.get("next"));
    url.searchParams.delete("signup");
    url.searchParams.delete("signin");
    url.searchParams.delete("invited");
    url.searchParams.delete("next");
    history.replaceState({}, "", url.pathname + url.search);
    openAuth(signup ? "signup" : "login");
    if (signup && invited) {
      authNote("You were invited: your bonus credits arrive when you confirm your email.", "ok");
    }
    return;
  }
  const token = url.searchParams.get("token");
  if (!token) return;

  if (url.pathname === "/verify") {
    openAuth("login");
    const body = document.getElementById("auth-body");
    if (body) body.innerHTML = `<h2 class="auth-h">Verifying your email…</h2><div id="auth-note"></div>`;
    try {
      const r = await authApi("/api/auth/verify", { token });
      await refreshAuth();
      if (body) body.innerHTML = `<h2 class="auth-h">Email verified</h2><div id="auth-note"></div>`;
      authNote(
        r.inviteBonus > 0
          ? `Your email address is confirmed, and your invite added ${r.inviteBonus} credits. You can sign in.`
          : "Your email address is confirmed. You can sign in.",
        "ok",
      );
      setTimeout(() => renderAuthForm("login"), 1500);
    } catch (e) {
      authNote(e.message, "bad");
    }
    history.replaceState({}, "", "/");
  }

  if (url.pathname === "/reset") {
    openAuth("reset");
    document.getElementById("auth-body")?.addEventListener("submit", (e) => e.preventDefault());
    window.__resetToken = token;
    history.replaceState({}, "", "/");
  }
}

/* ---- wiring ---- */

document.addEventListener("click", (e) => {
  if (e.target.closest("[data-auth-close]")) { closeAuth(); return; }
  // A plain link: no preventDefault, the browser follows it to CoinPay.
  if (e.target.id === "auth-coinpay") { stashNext(); return; }
  if (e.target.id === "auth-signin") { e.preventDefault(); openAuth("login"); return; }
  if (e.target.id === "auth-account") { e.preventDefault(); openAccount(); return; }
  if (e.target.id === "coinpay-disconnect") { e.preventDefault(); disconnectCoinPay(); return; }
  if (e.target.id === "auth-logout") {
    e.preventDefault();
    authApi("/api/auth/logout", {}).finally(refreshAuth);
    return;
  }
  const mode = e.target.closest("[data-auth-mode]");
  if (mode) { e.preventDefault(); renderAuthForm(mode.dataset.authMode); return; }
  if (e.target.id === "auth-do-login") { e.preventDefault(); doLogin(); }
  if (e.target.id === "auth-do-signup") { e.preventDefault(); doSignup(); }
  if (e.target.id === "auth-do-forgot") { e.preventDefault(); doForgot(); }
  if (e.target.id === "auth-do-reset") { e.preventDefault(); doReset(window.__resetToken); }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeAuth();
  if (e.key === "Enter" && document.getElementById("auth-modal")) {
    document.querySelector(".auth-submit")?.click();
  }
});

if (!handleCoinPayLanding()) {
  // The landing opens the sign-in form, and whether that form offers Sign in
  // with CoinPay comes from /api/auth/me, so it waits for that answer.
  // refreshAuth never rejects.
  refreshAuth().then(handleAuthLanding);
}

/* ---- Credits (PRD v3 §8) ----
   Free plan grants 100 credits/month; AI analysis spends them; more are bought
   with crypto via CoinPayPortal. */

let creditState = null;

async function refreshCredits() {
  if (!authState.user) { creditState = null; renderCredits(); return; }
  try {
    const r = await fetch("/api/credits", { credentials: "same-origin" });
    creditState = r.ok ? await r.json() : null;
  } catch { creditState = null; }
  renderCredits();
}

function renderCredits() {
  const el = document.getElementById("creditbar");
  if (!el) return;
  if (!creditState) { el.innerHTML = ""; return; }
  const low = creditState.balance <= 10;
  el.innerHTML = `<button class="credit-chip${low ? " low" : ""}" id="credits-open"
    title="${creditState.balance} credits · ${creditState.freeMonthlyCredits} free each month">
    ${creditState.balance} <span class="credit-lab">credits</span></button>`;
}

function openCredits() {
  if (!creditState) return;
  closeAuth();
  const el = document.createElement("div");
  el.id = "auth-modal";
  el.className = "modal";
  const pkgs = (creditState.packages || []).map((p) => `
    <button class="credit-pkg" data-buy="${aEsc(p.id)}">
      <span class="credit-pkg-c">${p.credits.toLocaleString()} credits</span>
      <span class="credit-pkg-p">$${p.usd}</span>
      <span class="credit-pkg-r">${(p.usd / p.credits * 100).toFixed(2)}¢ each</span>
    </button>`).join("");
  el.innerHTML = `<div class="modal-backdrop" data-auth-close></div>
    <div class="modal-panel auth-panel">
      <h2 class="auth-h">Credits</h2>
      <p class="auth-sub">You have <strong>${creditState.balance}</strong> credits.
        Every account gets ${creditState.freeMonthlyCredits} free each month
        (${creditState.spentThisPeriod} used in ${aEsc(creditState.period)}).
        One credit runs one AI analysis.</p>
      ${creditState.paymentsEnabled
        ? `<p class="auth-sub">Top up with crypto or PayPal, paid through CoinPay.</p>
           <div class="credit-pkgs">${pkgs}</div>`
        : `<p class="auth-note">Credit purchases are not available right now.</p>`}
      <p class="auth-sub">Deposit $99 in your CoinPay wallet and get a free month:
        <a href="https://coinpayportal.com/pass" target="_blank" rel="noopener">CoinPay Pass</a>
        (250 free credits when you sign in with CoinPay).</p>
      <h3 class="auth-h">Have a code?</h3>
      <label class="auth-l">Credit code<input id="credit-code" type="text" maxlength="48"
        placeholder="ADV-XXXX-XXXX-XXXX-XXXX" autocomplete="off"></label>
      <button class="primary" id="credit-redeem">Redeem</button>
      <p class="auth-sub"><a href="/invites">Invite friends</a>: you both get bonus credits.</p>
      <div id="auth-note"></div>
    </div>`;
  document.body.appendChild(el);
}

async function buyCredits(packageId) {
  authNote("Creating payment…");
  try {
    const res = await fetch("/api/credits/checkout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ packageId }),
    });
    const d = await res.json();
    if (!res.ok) throw new Error(d.error || "Could not start the payment.");
    // CoinPay's hosted checkout takes any coin or PayPal and sends the buyer
    // back here; credits land via the signed webhook once it confirms.
    authNote("Opening CoinPay checkout. Credits arrive once the payment confirms.", "ok");
    const url = d.checkoutUrl || d.paymentUrl;
    window.location.href = url;
  } catch (e) {
    authNote(e.message, "bad");
  }
}

async function redeemCreditCode() {
  const code = document.getElementById("credit-code")?.value.trim();
  if (!code) return;
  busy("credit-redeem", true, "Redeem");
  try {
    const d = await authApi("/api/credits/redeem", { code });
    authNote(
      d.monthly
        ? `Redeemed: ${d.credits} credits a month${d.months ? ` for ${d.months} months` : ""}. Balance: ${d.balance}.`
        : `Redeemed: ${d.credits} credits. Balance: ${d.balance}.`,
      "ok",
    );
    window.dispatchEvent(new CustomEvent("advis0r:credits-changed"));
  } catch (e) {
    authNote(e.message, "bad");
  } finally {
    busy("credit-redeem", false, "Redeem");
  }
}

document.addEventListener("click", (e) => {
  if (e.target.closest("#credits-open")) { e.preventDefault(); openCredits(); return; }
  if (e.target.id === "credit-redeem") { e.preventDefault(); redeemCreditCode(); return; }
  const buy = e.target.closest("[data-buy]");
  if (buy) { e.preventDefault(); buyCredits(buy.dataset.buy); }
});

window.addEventListener("advis0r:auth-changed", refreshCredits);
// Analysis spends a credit, so the displayed balance must follow it.
window.addEventListener("advis0r:credits-changed", refreshCredits);
refreshCredits();
