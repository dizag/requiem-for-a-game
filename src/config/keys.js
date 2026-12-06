// keys.js — the keys the owner can change, read from config.json "keys".
// alertJump: the key that jumps to the maze attacked last (default "f").
// Pure: no DOM, no Math.random, no time, no fs.
"use strict";

import CONFIG_FILE from "./config.json" with { type: "json" };

const FILE = CONFIG_FILE.keys || {};
const pick = (name, def) => (typeof FILE[name] === "string" && FILE[name] !== "" ? FILE[name].toLowerCase() : def);

export const KEYS = Object.freeze({ alertJump: pick("alertJump", "f") });

const FALLBACK = "f";
// The alert key a keyboard may use: `want` unless it is one of `taken`
// (the keys already bound); then "f", with one warn naming the key.
export function resolveAlertKey(want, taken, warn = console.warn) {
  const k = String(want).toLowerCase();
  if (!taken.includes(k)) return k;
  warn("keys.alertJump \"" + k + "\" is already a control key; using \"" + FALLBACK + "\"");
  return FALLBACK;
}
