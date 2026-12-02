// Navigation policy for the advis0r window. Pure functions, so they are
// testable under plain `node --test` without Electron.
"use strict";

const APP_URL = process.env.ADVIS0R_DESKTOP_URL || "https://advis0r.pwa.pit.world";
const APP_ORIGIN = new URL(APP_URL).origin;

// Hosts the window may navigate to in place besides the app itself. CoinPay
// is the sign-in (OAuth) and checkout provider; both flows leave the app and
// redirect back to it, so they have to run inside the window to keep the
// session cookie. Anything else opens in the system browser.
const IN_APP_HOSTS = ["coinpayportal.com"];

function parse(url) {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** True for the advis0r origin itself. */
function isAppUrl(url) {
  const u = parse(url);
  return !!u && u.origin === APP_ORIGIN;
}

/** True when the window may load this URL in place. */
function isAllowedInWindow(url) {
  const u = parse(url);
  if (!u) return false;
  if (u.origin === APP_ORIGIN) return true;
  if (u.protocol !== "https:") return false;
  return IN_APP_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
}

/** True when the URL is safe to hand to the OS (shell.openExternal). */
function isExternalSafe(url) {
  const u = parse(url);
  return !!u && ["https:", "http:", "mailto:"].includes(u.protocol);
}

module.exports = { APP_URL, APP_ORIGIN, IN_APP_HOSTS, isAppUrl, isAllowedInWindow, isExternalSafe };
