// keys.js — the keys the owner can change, read from config.json "keys".
// alertJump: the key that jumps to the maze attacked last (default "f");
// map / command / log: the desktop hotkeys (default "m" / "c" / "l"), checked
// against the fixed desktop keys and each other (resolveHotkeys).
// Pure: no DOM, no Math.random, no time, no fs.
"use strict";

import CONFIG_FILE from "./config.json" with { type: "json" };

const FILE = CONFIG_FILE.keys || {};
const pick = (name, def) => (typeof FILE[name] === "string" && FILE[name] !== "" ? FILE[name].toLowerCase() : def);

// the desktop view's fixed keys (keys-desktop.js PLAY / WATCH / Escape)
export const DESKTOP_FIXED = Object.freeze(["arrowup", "arrowdown", "arrowleft", "arrowright",
  "w", "a", "s", "d", " ", "e", "enter", "r", "escape"]);
const FALLBACK = "f";
// the desktop hotkeys (M / C / L) and the keys they may not be: the fixed
// keys and the alert key's fallback (it always may land on "f")
export const HOTKEY_DEFAULTS = Object.freeze({ map: "m", command: "c", log: "l" });
export const HOTKEY_TAKEN = Object.freeze([...DESKTOP_FIXED, FALLBACK]);
// The desktop hotkeys a keyboard may use: want's map / command / log when
// none of them is in `taken` and no two are the same key; else all three go
// back to M / C / L, with one warn naming the key.
export function resolveHotkeys(want, taken, warn = console.warn) {
  const names = Object.keys(HOTKEY_DEFAULTS);
  const keys = names.map((n) => String((want && want[n]) || HOTKEY_DEFAULTS[n]).toLowerCase());
  const bad = keys.find((k, i) => taken.includes(k) || keys.indexOf(k) !== i);
  if (bad === undefined) return Object.fromEntries(names.map((n, i) => [n, keys[i]]));
  warn("keys: \"" + bad + "\" is already a control key; the desktop hotkeys stay m / c / l");
  return { ...HOTKEY_DEFAULTS };
}

export const KEYS = Object.freeze({
  alertJump: pick("alertJump", "f"),
  // desktop view: toggle the world map / the command panel / the event log
  ...resolveHotkeys({ map: pick("map", "m"), command: pick("command", "c"), log: pick("log", "l") }, HOTKEY_TAKEN),
});

// Keys the desktop view already binds: an alert key must not be one of them.
export const DESKTOP_TAKEN = Object.freeze([...DESKTOP_FIXED, KEYS.map, KEYS.command, KEYS.log]);

// The alert key a keyboard may use: `want` unless it is one of `taken`
// (the keys already bound); then "f", with one warn naming the key.
export function resolveAlertKey(want, taken, warn = console.warn) {
  const k = String(want).toLowerCase();
  if (!taken.includes(k)) return k;
  warn("keys.alertJump \"" + k + "\" is already a control key; using \"" + FALLBACK + "\"");
  return FALLBACK;
}

// The player's key settings (Settings panel, src/app/settings): every action
// a keyboard handles, in the order the panel lists them and in which a key
// bound twice is read (the first action wins). Each action has KEY_SLOTS keys
// ("" = an empty slot). left / right turn on the mobile keyboard and steer
// west / east on desktop; up / down / map / command / log / escape are desktop only.
// slot1..slot9 pick that backpack slot directly (defaults 1..9).
export const PACK_SLOT_KEYS = 9;
export const SLOT_ACTIONS = Object.freeze(Array.from({ length: PACK_SLOT_KEYS }, (_, i) => "slot" + (i + 1)));
export const KEY_ACTIONS = Object.freeze(["up", "down", "left", "right", "use", "next", ...SLOT_ACTIONS, "start",
  "map", "command", "log", "alertJump", "escape"]);
export const KEY_SLOTS = 2;
const slots = (...k) => Object.freeze([...k, "", ""].slice(0, KEY_SLOTS));
// the defaults: today's fixed keys and the config.json hotkeys
export const DEFAULT_BINDINGS = Object.freeze({
  up: slots("arrowup", "w"), down: slots("arrowdown", "s"),
  left: slots("arrowleft", "a"), right: slots("arrowright", "d"),
  use: slots(" "), next: slots("e"),
  ...Object.fromEntries(SLOT_ACTIONS.map((a, i) => [a, slots(String(i + 1))])),
  start: slots("enter", "r"),
  map: slots(KEYS.map), command: slots(KEYS.command), log: slots(KEYS.log),
  alertJump: slots(resolveAlertKey(KEYS.alertJump, DESKTOP_TAKEN)),
  escape: slots("escape"),
});
