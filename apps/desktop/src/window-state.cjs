// Remembers the window's size, position and maximized state between runs.
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const DEFAULTS = { width: 1280, height: 860 };

function load(file, displays) {
  let saved;
  try {
    saved = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return { ...DEFAULTS };
  }
  const state = {
    width: Number.isFinite(saved.width) && saved.width >= 400 ? saved.width : DEFAULTS.width,
    height: Number.isFinite(saved.height) && saved.height >= 300 ? saved.height : DEFAULTS.height,
    maximized: saved.maximized === true,
  };
  // Only restore a position that is still on a connected display; a monitor
  // unplugged since last run would otherwise put the window off screen.
  if (Number.isFinite(saved.x) && Number.isFinite(saved.y) && onScreen(saved, displays)) {
    state.x = saved.x;
    state.y = saved.y;
  }
  return state;
}

function onScreen(b, displays) {
  return (displays || []).some(({ workArea: a }) =>
    b.x + 100 > a.x && b.x < a.x + a.width - 100 && b.y >= a.y - 10 && b.y < a.y + a.height - 50,
  );
}

function save(file, win) {
  const state = { ...win.getNormalBounds(), maximized: win.isMaximized() };
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(state));
  } catch {
    // Not worth failing a quit over.
  }
}

module.exports = { DEFAULTS, load, save, onScreen };
