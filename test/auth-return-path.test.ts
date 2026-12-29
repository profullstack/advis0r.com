/**
 * The sign-in return path: the real public/index.html, app.js and auth.js in a
 * real DOM.
 *
 * /pricing sends a signed-out buyer to /?signin=1&next=/pricing. Two things are
 * pinned: a successful sign-in goes back to the page that asked for it, and
 * `next` can never send anyone off this origin.
 *
 * Hermetic: every request is answered below, and the one function that leaves
 * the page (goTo) is replaced with a recorder.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { JSDOM, VirtualConsole } from "jsdom";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const PUBLIC_DIR = join(import.meta.dir, "..", "public");
const read = (f: string) => readFileSync(join(PUBLIC_DIR, f), "utf8");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const USER = { id: "usr_1", email: "buyer@example.com", emailVerified: true };
const NEXT_KEY = "advis0r:auth-next";

let dom: JSDOM;
let win: any;
let went: string[] = [];
let signedIn = false;

async function loadPage(where: string, opts: { stash?: unknown; signedIn?: boolean } = {}) {
  went = [];
  signedIn = opts.signedIn ?? false;
  dom = new JSDOM(read("index.html"), {
    url: `http://localhost${where}`,
    runScripts: "outside-only",
    pretendToBeVisual: true,
    // Following the CoinPay link is a navigation jsdom does not implement.
    virtualConsole: new VirtualConsole(),
  });
  win = dom.window as any;
  win.LightweightCharts = null;
  win.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  win.alert = () => {};
  if (opts.stash !== undefined) win.sessionStorage.setItem(NEXT_KEY, JSON.stringify(opts.stash));
  win.fetch = async (input: any) => {
    const path = new URL(String(input?.url ?? input), "http://localhost").pathname;
    let body: unknown = {};
    if (path === "/api/auth/login") {
      signedIn = true;
      body = { ok: true };
    } else if (path === "/api/auth/me") {
      body = { user: signedIn ? USER : null, coinpay: { enabled: true, linked: false, hasPassword: true } };
    } else if (path === "/api/discover") {
      body = { candidates: [], disclaimer: "" };
    } else if (path === "/api/topics") {
      body = { topics: [] };
    }
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  };
  win.eval([read("charts.js"), read("app.js"), read("auth.js")].join("\n;\n"));
  // The one function in auth.js that leaves the page.
  win.goTo = (path: string) => went.push(path);
  await sleep(150);
}

const $ = (sel: string) => win.document.querySelector(sel);
const click = (el: any) => el?.dispatchEvent(new win.MouseEvent("click", { bubbles: true, cancelable: true }));

async function signIn() {
  $("#auth-email").value = USER.email;
  $("#auth-password").value = "a-long-enough-passphrase";
  click($("#auth-do-login"));
  await sleep(100);
}

afterEach(() => { try { win?.close(); } catch {} });

describe("safeNext", () => {
  test("keeps a path on this origin, with its query and fragment", async () => {
    await loadPage("/");
    expect(win.safeNext("/pricing")).toBe("/pricing");
    expect(win.safeNext("/pricing?from=nav#packs")).toBe("/pricing?from=nav#packs");
  });

  test("drops anything that could leave the origin", async () => {
    await loadPage("/");
    for (const bad of [
      "//evil.example", "/\\evil.example", "https://evil.example/", "javascript:alert(1)", "pricing",
      "/.//evil.example", "/\t/evil.example", "", null, undefined, 7,
    ]) {
      expect(win.safeNext(bad)).toBeNull();
    }
  });
});

describe("/?signin=1&next=", () => {
  test("opens the sign-in form, offers CoinPay, and cleans the address bar", async () => {
    await loadPage("/?signin=1&next=%2Fpricing");
    expect($("#auth-do-login")).toBeTruthy();
    expect($("#auth-coinpay")).toBeTruthy();
    expect(win.location.search).not.toContain("next");
    expect(win.location.search).not.toContain("signin");
    expect(went).toEqual([]);
  });

  test("a successful sign-in goes back to the page that asked for it, once", async () => {
    await loadPage("/?signin=1&next=%2Fpricing");
    await signIn();
    expect(went).toEqual(["/pricing"]);
    expect($("#auth-modal")).toBeNull();
    expect(win.followNext()).toBe(false);
    expect(went).toEqual(["/pricing"]);
  });

  test("a next that points off this origin is ignored", async () => {
    for (const bad of ["%2F%2Fevil.example", "https%3A%2F%2Fevil.example%2F", "%2F.%2F%2Fevil.example"]) {
      await loadPage(`/?signin=1&next=${bad}`);
      await signIn();
      expect(went).toEqual([]);
      win.close();
    }
  });

  test("signing in without a next stays where it is", async () => {
    await loadPage("/?signin=1");
    await signIn();
    expect(went).toEqual([]);
  });

  test("a sign-up does not carry a return path", async () => {
    await loadPage("/?signup=1&next=%2Fpricing");
    expect($("#auth-do-signup")).toBeTruthy();
    win.renderAuthForm("login");
    await signIn();
    expect(went).toEqual([]);
  });
});

describe("Sign in with CoinPay round trip", () => {
  test("following the CoinPay link stashes the return path for the way back", async () => {
    await loadPage("/?signin=1&next=%2Fpricing");
    click($("#auth-coinpay"));
    const saved = JSON.parse(win.sessionStorage.getItem(NEXT_KEY));
    expect(saved.path).toBe("/pricing");
    expect(Date.now() - saved.at).toBeLessThan(5_000);
  });

  test("with no return path, nothing is stashed", async () => {
    await loadPage("/?signin=1");
    click($("#auth-coinpay"));
    expect(win.sessionStorage.getItem(NEXT_KEY)).toBeNull();
  });

  test("a successful return follows the stashed path and clears it", async () => {
    await loadPage("/?coinpay=signed_in", { stash: { path: "/pricing", at: Date.now() }, signedIn: true });
    expect(win.sessionStorage.getItem(NEXT_KEY)).toBeNull();
    await sleep(1_600);
    expect(went).toEqual(["/pricing"]);
  });

  test("a failed return clears the stash and goes nowhere", async () => {
    await loadPage("/?coinpay_error=denied", { stash: { path: "/pricing", at: Date.now() } });
    expect(win.sessionStorage.getItem(NEXT_KEY)).toBeNull();
    await sleep(1_600);
    expect(went).toEqual([]);
  });

  for (const [name, stash] of [
    ["stale", { path: "/pricing", at: Date.now() - 16 * 60_000 }],
    ["off-origin", { path: "//evil.example", at: Date.now() }],
    ["undated", { path: "/pricing" }],
  ] as const) {
    test(`a ${name} stash is dropped`, async () => {
      await loadPage("/?coinpay=signed_in", { stash, signedIn: true });
      expect(win.sessionStorage.getItem(NEXT_KEY)).toBeNull();
      await sleep(1_600);
      expect(went).toEqual([]);
    });
  }
});
