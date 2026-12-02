#!/bin/sh
# advis0r installer: the desktop app plus the `advis0r` CLI, or the CLI alone
# on a machine with no desktop session.
#
#   curl -fsSL https://raw.githubusercontent.com/profullstack/advis0r.com/main/apps/desktop/install.sh | sh
#
# Everything lands under your home directory: no root, no package manager.
# The desktop install runs the CLI on the Node inside the app (Electron), so it
# needs no system Node; the CLI-only install needs Node 20+.
#
#   sh -s -- --cli-only     never install the desktop app
#   sh -s -- --desktop      install it even with no desktop session detected
#   sh -s -- --version X    install a specific release (0.1.0 or desktop-v0.1.0)
#   sh -s -- --prefix DIR   install root (default: ~/.local)
#   sh -s -- --dry-run      resolve the release and asset URLs, install nothing
#
# Windows: download the advis0r-<version>-win-x64.exe installer from
# https://github.com/profullstack/advis0r.com/releases
set -eu

REPO="profullstack/advis0r.com"
PREFIX="${ADVIS0R_PREFIX:-$HOME/.local}"
VERSION="${ADVIS0R_VERSION:-}"
WANT_DESKTOP=auto
DRY_RUN=no

while [ $# -gt 0 ]; do
  case "$1" in
    --cli-only) WANT_DESKTOP=no ;;
    --desktop)  WANT_DESKTOP=yes ;;
    --version)  VERSION="${2:?--version needs a value}"; shift ;;
    --prefix)   PREFIX="${2:?--prefix needs a value}"; shift ;;
    --dry-run)  DRY_RUN=yes ;;
    -h|--help)  sed -n '2,19p' "$0" 2>/dev/null || echo "See https://github.com/$REPO/releases"; exit 0 ;;
    *) echo "unknown option: $1" >&2; exit 64 ;;
  esac
  shift
done

say()  { printf '%s\n' "$*"; }
fail() { printf 'advis0r install: %s\n' "$*" >&2; exit 1; }

case "$(uname -s)" in
  Linux)  OS=linux ;;
  Darwin) OS=mac ;;
  MINGW*|MSYS*|CYGWIN*) fail "on Windows, run the .exe installer from https://github.com/$REPO/releases" ;;
  *) fail "unsupported operating system: $(uname -s)" ;;
esac

case "$(uname -m)" in
  x86_64|amd64)  ARCH=x64 ;;
  arm64|aarch64) ARCH=arm64 ;;
  *) fail "unsupported architecture: $(uname -m)" ;;
esac

if command -v curl >/dev/null 2>&1; then
  fetch()    { curl -fsSL "$1"; }
  download() { curl -fL --progress-bar -o "$2" "$1"; }
  exists()   { curl -fsIL -o /dev/null "$1"; }
elif command -v wget >/dev/null 2>&1; then
  fetch()    { wget -qO- "$1"; }
  download() { wget -q --show-progress -O "$2" "$1"; }
  exists()   { wget -q --spider "$1"; }
else
  fail "curl or wget is required"
fi
command -v tar >/dev/null 2>&1 || fail "tar is required"

# A desktop app needs a desktop. Over SSH into a server there is nothing to
# show it on, so a headless box gets the CLI-only tarball instead of Electron.
has_desktop_session() {
  [ "$OS" = mac ] && return 0
  [ -n "${DISPLAY:-}" ] || [ -n "${WAYLAND_DISPLAY:-}" ] || [ -n "${XDG_CURRENT_DESKTOP:-}" ]
}
if [ "$WANT_DESKTOP" = auto ]; then
  if has_desktop_session; then WANT_DESKTOP=yes; else WANT_DESKTOP=no; fi
fi

# --- which release ------------------------------------------------------------
# Desktop releases are tagged desktop-vX.Y.Z; the repo may carry other
# releases, so take the newest desktop-v* rather than /releases/latest.
if [ -z "$VERSION" ]; then
  VERSION=$(fetch "https://api.github.com/repos/$REPO/releases?per_page=50" 2>/dev/null \
    | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"desktop-v\([^"]*\)".*/\1/p' | head -n 1)
  [ -n "$VERSION" ] || fail "could not find a desktop release. Pass --version, or see https://github.com/$REPO/releases"
fi
VERSION="${VERSION#desktop-v}"
VERSION="${VERSION#v}"

BASE="https://github.com/$REPO/releases/download/desktop-v$VERSION"
SHARE="$PREFIX/share/advis0r"
BIN="$PREFIX/bin"

if [ "$WANT_DESKTOP" = yes ]; then
  if [ "$OS" = linux ]; then ASSET="advis0r-$VERSION-linux-$ARCH.tar.gz"; else ASSET="advis0r-$VERSION-mac-$ARCH.zip"; fi
else
  ASSET="advis0r-cli-$VERSION.tar.gz"
fi

say "advis0r $VERSION"
say "  platform: $OS-$ARCH"
say "  desktop:  $WANT_DESKTOP"
say "  prefix:   $PREFIX"
say "  asset:    $BASE/$ASSET"

if [ "$DRY_RUN" = yes ]; then
  exists "$BASE/$ASSET" || fail "asset not found: $BASE/$ASSET"
  say "  (dry run: asset exists, nothing installed)"
  exit 0
fi
say ""

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT INT TERM
mkdir -p "$SHARE" "$BIN"

say "Downloading $ASSET ..."
download "$BASE/$ASSET" "$WORK/asset" || fail "could not download $BASE/$ASSET"

# Verify against the release's .sha256 when one is published.
if fetch "$BASE/$ASSET.sha256" > "$WORK/asset.sha256" 2>/dev/null; then
  want=$(cut -d' ' -f1 < "$WORK/asset.sha256")
  if command -v sha256sum >/dev/null 2>&1; then got=$(sha256sum "$WORK/asset" | cut -d' ' -f1)
  else got=$(shasum -a 256 "$WORK/asset" | cut -d' ' -f1); fi
  [ "$want" = "$got" ] || fail "checksum mismatch for $ASSET (expected $want, got $got)"
fi

PATHS="$BIN/advis0r
$SHARE"

if [ "$WANT_DESKTOP" = yes ] && [ "$OS" = linux ]; then
  rm -rf "$SHARE/app"
  mkdir -p "$SHARE/app"
  tar -xzf "$WORK/asset" -C "$SHARE/app" --strip-components=1
  # launch.sh ships inside the bundle: picks Chromium's sandbox, or runs
  # without it where this kernel forbids both (Ubuntu 24.04+ AppArmor userns).
  cp "$SHARE/app/resources/launch.sh" "$SHARE/app/launch.sh"
  chmod 0755 "$SHARE/app/launch.sh"

  mkdir -p "$PREFIX/share/applications" "$PREFIX/share/icons/hicolor/512x512/apps"
  cp "$SHARE/app/resources/icon.png" "$PREFIX/share/icons/hicolor/512x512/apps/advis0r.png"
  cat > "$PREFIX/share/applications/advis0r.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=advis0r
Comment=Stock and crypto research
Exec=$SHARE/app/launch.sh %U
Icon=advis0r
Terminal=false
Categories=Office;Finance;
Keywords=stocks;crypto;research;finance;
DESKTOP
  command -v update-desktop-database >/dev/null 2>&1 &&
    update-desktop-database "$PREFIX/share/applications" >/dev/null 2>&1 || true
  PATHS="$PATHS
$PREFIX/share/applications/advis0r.desktop
$PREFIX/share/icons/hicolor/512x512/apps/advis0r.png"

  RUNTIME="$SHARE/app/advis0r-desktop"
  CLI="$SHARE/app/resources/cli/dist/src/cli.js"
elif [ "$WANT_DESKTOP" = yes ]; then
  command -v unzip >/dev/null 2>&1 || fail "unzip is required"
  APPS="$HOME/Applications"
  mkdir -p "$APPS"
  rm -rf "$APPS/advis0r.app"
  unzip -q "$WORK/asset" -d "$APPS"
  # Unsigned build: drop the quarantine flag so Gatekeeper does not refuse it.
  xattr -dr com.apple.quarantine "$APPS/advis0r.app" 2>/dev/null || true
  PATHS="$PATHS
$APPS/advis0r.app"
  RUNTIME="$APPS/advis0r.app/Contents/MacOS/advis0r"
  CLI="$APPS/advis0r.app/Contents/Resources/cli/dist/src/cli.js"
else
  rm -rf "$SHARE/cli"
  mkdir -p "$SHARE/cli"
  tar -xzf "$WORK/asset" -C "$SHARE/cli" --strip-components=1
  RUNTIME=""
  CLI="$SHARE/cli/dist/src/cli.js"
fi

[ -f "$CLI" ] || fail "the download did not contain the CLI ($CLI)"

# The shim. Written here because only the installer knows which runtime this
# machine ended up with: Electron's own Node, or the system one.
if [ -n "$RUNTIME" ]; then
  cat > "$BIN/advis0r" <<SHIM
#!/bin/sh
# advis0r CLI, running on the Node inside the advis0r desktop app.
# Written by install.sh; remove with: sh "$SHARE/uninstall.sh"
ELECTRON_RUN_AS_NODE=1 exec "$RUNTIME" "$CLI" "\$@"
SHIM
else
  cat > "$BIN/advis0r" <<SHIM
#!/bin/sh
# advis0r CLI (CLI-only install). Written by install.sh; remove with: sh "$SHARE/uninstall.sh"
command -v node >/dev/null 2>&1 || { echo "advis0r: Node 20 or newer is required" >&2; exit 69; }
exec node "$CLI" "\$@"
SHIM
  command -v node >/dev/null 2>&1 ||
    say "  note: the CLI-only install needs Node 20 or newer, which was not found."
fi
chmod 0755 "$BIN/advis0r"

{
  echo '#!/bin/sh'
  echo '# Removes advis0r. Written by install.sh.'
  echo 'set -eu'
  printf '%s\n' "$PATHS" | sed 's|.*|rm -rf "&"|'
  echo 'echo "advis0r removed."'
} > "$WORK/uninstall.sh"
cp "$WORK/uninstall.sh" "$SHARE/uninstall.sh"
chmod 0755 "$SHARE/uninstall.sh"

say ""
if [ "$WANT_DESKTOP" = yes ]; then say "Installed advis0r $VERSION: desktop app and CLI"
else say "Installed advis0r $VERSION: CLI only (no desktop session detected; --desktop to override)"; fi

case ":$PATH:" in
  *":$BIN:"*) say "Try:  advis0r stock AAPL" ;;
  *)
    say "$BIN is not on your PATH. Add it:"
    say "  echo 'export PATH=\"$BIN:\$PATH\"' >> ~/.profile && . ~/.profile"
    say "Or run:  $BIN/advis0r stock AAPL"
    ;;
esac
say "Uninstall: sh $SHARE/uninstall.sh"
