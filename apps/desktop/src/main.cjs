// advis0r desktop: a window onto https://advis0r.pwa.pit.world, with the
// advis0r CLI bundled in resources/cli (see scripts/bundle-cli.mjs).
"use strict";

const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { app, BrowserWindow, Menu, shell, clipboard, screen, session, dialog } = require("electron");
const { APP_URL, isAppUrl, isAllowedInWindow, isExternalSafe } = require("./nav.cjs");
const windowState = require("./window-state.cjs");

const isMac = process.platform === "darwin";
const INSTALLER_URL = "https://raw.githubusercontent.com/profullstack/advis0r.com/main/apps/desktop/install.sh";
let win = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(start);
}

app.setAppUserModelId("com.profullstack.advis0r");

function openExternal(url) {
  if (isExternalSafe(url)) shell.openExternal(url);
}

function currentUrl() {
  const url = win && win.webContents.getURL();
  return url && isAppUrl(url) ? url : APP_URL;
}

function offlinePage(reason) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const html = `<!doctype html><meta charset="utf-8"><title>advis0r</title>
<style>body{font:15px system-ui,sans-serif;background:#0b0d10;color:#e6e6e6;display:grid;place-items:center;height:100vh;margin:0}
main{text-align:center;max-width:28rem}a{color:#7cc4ff}</style>
<main><h1>advis0r is unreachable</h1><p>${esc(reason)}</p>
<p><a href="${esc(APP_URL)}">Try again</a></p></main>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

// Writes ~/.local/bin/advis0r running the CLI bundled in this app on
// Electron's own Node, for installs that did not get one (a dragged .dmg, an
// unpacked tarball). The .deb and install.sh write it already.
function installCliShim() {
  const cli = path.join(process.resourcesPath, "cli", "dist", "src", "cli.js");
  if (process.platform === "win32" || process.env.APPIMAGE || !fs.existsSync(cli)) {
    dialog.showMessageBox(win, {
      type: "info",
      message: "Install the advis0r command",
      detail: process.env.APPIMAGE
        ? `An AppImage moves every time it runs, so it cannot back a command. Use the installer instead:\n\ncurl -fsSL ${INSTALLER_URL} | sh`
        : "Not available for this install. Install the CLI with: npm i -g @profullstack/advis0r",
    });
    return;
  }
  const bin = path.join(os.homedir(), ".local", "bin");
  const shim = path.join(bin, "advis0r");
  const q = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
  try {
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(
      shim,
      `#!/bin/sh\n# advis0r CLI, bundled in the advis0r desktop app.\nELECTRON_RUN_AS_NODE=1 exec ${q(process.execPath)} ${q(cli)} "$@"\n`,
      { mode: 0o755 },
    );
    dialog.showMessageBox(win, {
      type: "info",
      message: "Installed the advis0r command",
      detail: `${shim}\n\nMake sure ${bin} is on your PATH, then try: advis0r stock AAPL`,
    });
  } catch (e) {
    dialog.showErrorBox("Could not install the advis0r command", String((e && e.message) || e));
  }
}

function buildMenu() {
  const template = [
    ...(isMac ? [{ role: "appMenu" }] : []),
    {
      label: "File",
      submenu: [
        { label: "Home", accelerator: "CmdOrCtrl+Shift+H", click: () => win && win.loadURL(APP_URL) },
        { type: "separator" },
        { label: "Open in Browser", accelerator: "CmdOrCtrl+Shift+O", click: () => openExternal(currentUrl()) },
        { label: "Copy Link", accelerator: "CmdOrCtrl+Shift+L", click: () => clipboard.writeText(currentUrl()) },
        ...(process.platform === "win32" ? [] : [{ label: "Install advis0r Command…", click: installCliShim }]),
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit" },
      ],
    },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        {
          label: "Back",
          accelerator: isMac ? "Cmd+[" : "Alt+Left",
          click: () => win && win.webContents.navigationHistory.canGoBack() && win.webContents.navigationHistory.goBack(),
        },
        {
          label: "Forward",
          accelerator: isMac ? "Cmd+]" : "Alt+Right",
          click: () => win && win.webContents.navigationHistory.canGoForward() && win.webContents.navigationHistory.goForward(),
        },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
        { role: "toggleDevTools" },
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        { label: "advis0r Website", click: () => openExternal(APP_URL) },
        { label: "advis0r CLI", click: () => openExternal("https://www.npmjs.com/package/@profullstack/advis0r") },
        { label: "Report an Issue", click: () => openExternal("https://github.com/profullstack/advis0r.com/issues") },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function start() {
  // The page needs no device permissions; deny everything but clipboard writes
  // (the app's "copy" buttons) from the advis0r origin itself.
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
    cb(permission === "clipboard-sanitized-write" && isAppUrl(details.requestingUrl || wc.getURL()));
  });

  buildMenu();

  const stateFile = path.join(app.getPath("userData"), "window-state.json");
  const state = windowState.load(stateFile, screen.getAllDisplays());

  win = new BrowserWindow({
    ...state,
    minWidth: 400,
    minHeight: 300,
    title: "advis0r",
    backgroundColor: "#0b0d10",
    icon: path.join(__dirname, "..", "resources", "icon.png"),
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: true,
    },
  });
  if (state.maximized) win.maximize();
  win.once("ready-to-show", () => win.show());

  const wc = win.webContents;
  wc.setUserAgent(`${wc.getUserAgent()} advis0r-desktop/${app.getVersion()}`);

  // New windows (target=_blank, window.open): the app's own pages stay in this
  // window, everything else goes to the system browser.
  wc.setWindowOpenHandler(({ url }) => {
    if (isAppUrl(url)) wc.loadURL(url);
    else openExternal(url);
    return { action: "deny" };
  });

  const guard = (event, url) => {
    if (isAllowedInWindow(url)) return;
    event.preventDefault();
    openExternal(url);
  };
  wc.on("will-navigate", guard);
  wc.on("will-redirect", guard);
  // Never let the page attach a webview.
  wc.on("will-attach-webview", (event) => event.preventDefault());

  wc.on("did-fail-load", (_e, code, description, url, isMainFrame) => {
    // -3 is ERR_ABORTED: a navigation we cancelled ourselves, not a failure.
    if (!isMainFrame || code === -3) return;
    wc.loadURL(offlinePage(`${description} (${code}) loading ${url}`));
  });

  win.on("close", () => windowState.save(stateFile, win));
  win.on("closed", () => {
    win = null;
  });

  win.loadURL(APP_URL);
}

app.on("window-all-closed", () => {
  if (!isMac) app.quit();
});

app.on("activate", () => {
  if (!win && app.isReady()) start();
});
