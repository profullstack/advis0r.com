#!/usr/bin/env node
/**
 * Builds the self-contained advis0r CLI bundle from packages/cli.
 *
 * The result lands in apps/desktop/resources/cli, which electron-builder ships
 * as extraResources (resources/cli in the installed app), so one desktop
 * install gives the CLI too, running on the Node inside Electron:
 *
 *   ELECTRON_RUN_AS_NODE=1 <app> resources/cli/dist/src/cli.js ...
 *
 * With --tarball <dir> the same tree is also packed as the CLI-only artifact
 * for headless machines (advis0r-cli-<version>.tar.gz, needs a system Node).
 * The CLI is plain JavaScript with no native modules, so one tarball serves
 * every platform.
 *
 *   node scripts/bundle-cli.mjs [--tarball release] [--version 0.1.0]
 */
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const desktop = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(desktop, "../..");
const cliSrc = join(root, "packages/cli");
const stage = join(desktop, "resources/cli");

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const tarballDir = opt("--tarball");
const version = (opt("--version") || JSON.parse(readFileSync(join(desktop, "package.json"), "utf8")).version).replace(/^desktop-v|^v/, "");

const npm = process.platform === "win32" ? "npm.cmd" : "npm";
function run(cmd, argv, cwd) {
  execFileSync(cmd, argv, { stdio: "inherit", cwd, shell: process.platform === "win32" });
}

// The launcher. Prefers the Node that shipped inside the desktop app, so a
// machine with an old system Node (or none) still runs the CLI; falls back to
// a system Node for the CLI-only tarball. Symlinks are resolved first because
// the .deb links it as /usr/bin/advis0r.
const LAUNCHER = `#!/bin/sh
# advis0r CLI launcher (bundled with the advis0r desktop app).
set -eu
self="$0"
while [ -L "$self" ]; do
  target="$(readlink "$self")"
  case "$target" in /*) self="$target" ;; *) self="$(dirname "$self")/$target" ;; esac
done
here="$(cd "$(dirname "$self")" && pwd)"

# Linux: <app>/resources/cli -> <app>/advis0r-desktop
# macOS: advis0r.app/Contents/Resources/cli -> Contents/MacOS/advis0r
for runtime in "$here/../../advis0r-desktop" "$here/../../MacOS/advis0r"; do
  if [ -x "$runtime" ]; then
    ELECTRON_RUN_AS_NODE=1 exec "$runtime" "$here/dist/src/cli.js" "$@"
  fi
done

command -v node >/dev/null 2>&1 || {
  echo "advis0r: Node 20 or newer is required for the CLI-only install (or install the desktop app)." >&2
  exit 69
}
exec node "$here/dist/src/cli.js" "$@"
`;

// Windows: same idea as a .cmd next to the bundle (resources\\cli\\advis0r.cmd).
const LAUNCHER_CMD = `@echo off\r
setlocal\r
set "HERE=%~dp0"\r
if exist "%HERE%..\\..\\advis0r.exe" (\r
  set ELECTRON_RUN_AS_NODE=1\r
  "%HERE%..\\..\\advis0r.exe" "%HERE%dist\\src\\cli.js" %*\r
  exit /b %ERRORLEVEL%\r
)\r
node "%HERE%dist\\src\\cli.js" %*\r
`;

console.log("building packages/cli ...");
if (!existsSync(join(cliSrc, "node_modules"))) run(npm, ["ci", "--no-audit", "--no-fund"], cliSrc);
run(npm, ["run", "build"], cliSrc);

console.log(`staging ${stage} ...`);
rmSync(stage, { recursive: true, force: true });
mkdirSync(join(stage, "dist"), { recursive: true });
cpSync(join(cliSrc, "dist/src"), join(stage, "dist/src"), { recursive: true });
for (const f of ["package.json", "package-lock.json", "README.md"]) cpSync(join(cliSrc, f), join(stage, f));
cpSync(join(root, "LICENSE"), join(stage, "LICENSE"));
// Production dependencies only, as plain directories (npm's layout has no
// symlinks, so it survives electron-builder's extraResources copy).
run(npm, ["ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"], stage);
writeFileSync(join(stage, "advis0r"), LAUNCHER, { mode: 0o755 });
writeFileSync(join(stage, "advis0r.cmd"), LAUNCHER_CMD);

if (tarballDir) {
  const out = resolve(tarballDir);
  mkdirSync(out, { recursive: true });
  const name = `advis0r-cli-${version}`;
  const file = join(out, `${name}.tar.gz`);
  run("tar", ["-czf", file, "-C", dirname(stage), "--transform", `s,^cli,${name},`, "cli"], desktop);
  console.log(file);
}
console.log("CLI bundle ready.");
