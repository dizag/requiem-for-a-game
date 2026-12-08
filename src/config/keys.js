// keys.js — the keys the owner can change, read from config.json "keys".
// alertJump: the key that jumps to the maze attacked last (default "f").
// Pure: no DOM, no Math.random, no time, no fs.
"use strict";

import CONFIG_FILE from "./config.json" with { type: "json" };

const FILE = CONFIG_FILE.keys || {};
const pick = (name, def) => (typeof FILE[name] === "string" && FILE[name] !== "" ? FILE[name].toLowerCase() : def);

export const KEYS = Object.freeze({
  alertJump: pick("alertJump", "f"),
  map: pick("map", "m"),         // desktop view: toggle the world map
  command: pick("command", "c"), // desktop view: toggle the command panel
  log: pick("log", "l"),         // desktop view: toggle the event log
});

// Keys the desktop view already binds: an alert key must not be one of them.
export const DESKTOP_TAKEN = Object.freeze(["arrowup", "arrowdown", "arrowleft", "arrowright",
  "w", "a", "s", "d", " ", "e", "enter", "r", "escape", KEYS.map, KEYS.command, KEYS.log]);

const FALLBACK = "f";
// The alert key a keyboard may use: `want` unless it is one of `taken`
// (the keys already bound); then "f", with one warn naming the key.
export function resolveAlertKey(want, taken, warn = console.warn) {
  const k = String(want).toLowerCase();
  if (!taken.includes(k)) return k;
  warn("keys.alertJump \"" + k + "\" is already a control key; using \"" + FALLBACK + "\"");
  return FALLBACK;
}
