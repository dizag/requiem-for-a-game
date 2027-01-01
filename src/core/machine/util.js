// util.js — the small helpers the machine modules share.
"use strict";

import { SCALE, CELL_KEY, DIRS } from "../units.js";

export const DEFAULT = "default";
export const own = Object.prototype.hasOwnProperty;
export const isNode = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
// node[key] for an own key of a plain object, otherwise undefined.
export const at = (node, key) => (isNode(node) && own.call(node, key) ? node[key] : undefined);

// The tables merged into one object; a name in two of them throws
// ("<what> <name> given twice"), where {...a, ...b} would let b win.
export function mergeUnique(what, ...tables) {
  const out = {};
  const add = ([name, v]) => {
    if (own.call(out, name)) throw new Error(what + " " + name + " given twice");
    out[name] = v;
  };
  tables.forEach((t) => Object.entries(t).forEach(add));
  return out;
}

// The cell under a body (mc -> cell, rounded) and its key x * CELL_KEY + y.
export const cellOf = (m) => ({ x: Math.round(m.x / SCALE), y: Math.round(m.y / SCALE) });
export const cellKey = (m) => Math.round(m.x / SCALE) * CELL_KEY + Math.round(m.y / SCALE);
// A cell's key from its x, y, and back: [x, y] of a key.
export const keyOf = (x, y) => x * CELL_KEY + y;
export const keyXY = (k) => [(k / CELL_KEY) | 0, k % CELL_KEY];

// The open neighbours [x, y] of cell (x, y), in DIRS order (N E S W);
// open(cx, cy) is the maze's (w.cell).
export const openNeighbors = (open, x, y) =>
  DIRS.map(([dx, dy]) => [x + dx, y + dy]).filter(([nx, ny]) => open(nx, ny));

// The siege layer of an owned world (null otherwise) and a hero's shield:
// on while w.tick < its end tick, the later of the siege entry shield
// (shield[seat], owned only) and the mission layer's safe window after a
// rescue (safe[seat], any mode; economy plan 2026-11-21, Task 4). Both are
// layer state the core only reads, as it reads siege's; no end = never on.
// the seat that owns a won conquest maze: in an open maze (many seats) the
// one whose move won it (the portals plugin's w.finisher seam), else the
// owner's seat (owner 2026-11-28: "когато спечелиш 4те знамена почваш да
// контролираш духовете")
export const winnerSeat = (w) => {
  const f = w.conquered === true && typeof w.finisher === "function" ? w.finisher() : -1;
  return Number.isInteger(f) && f >= 0 ? f : w.ownerSeat;
};
export const siegeOf = (w) => (w.mode === "owned" && w.layerState && w.layerState.siege) || null;
// owner 2026-12-06: "ако загубиш дори и едно знаме в твой лабиринт, губиш
// контрола в/у духовете, т.е. те започват да те гонят" — the ghosts obey the
// owner only while every flag of the maze is the owner's (no siege layer: always)
export const ghostsObey = (w) => { const s = siegeOf(w); return !s || s.flags.every((f) => f === w.ownerSeat); };
// a hero the ghosts leave alone: the owner's, while they obey it
export const ghostFriend = (w, h) => h.id === w.ownerSeat && ghostsObey(w);
// a paid passer: in transit (portals plugin's w.transit) with its truce on
// (siege shield[seat] still ahead; truceOff / an eaten ghost set it to now)
export const paidPasser = (w, h) =>
  typeof w.transit === "function" && w.transit(h.id) === true &&
  (w.layerState?.siege?.shield?.[h.id] ?? -1) > w.tick;
// a hero the ghosts neither see nor chase: the owner's, or a paid passer
export const ghostIgnores = (w, h) => ghostFriend(w, h) || paidPasser(w, h);
const NO_END = -1;
const missionOf = (w) => (w.layerState && w.layerState.mission) || null;
const siegeEnd = (w, h) => siegeOf(w)?.shield[h.id] ?? NO_END;
const safeEnd = (w, h) => missionOf(w)?.safe[h.id] ?? NO_END;
// the spawn shield (spawn-shield plugin, owner 2026-11-29): on from the
// moment the hero is alive and was not at the last tick start (was), then
// until its end tick; never longer than SPAWN_SHIELD ahead (a woken owned
// room's rebase sets the clock back, an old end must not last for as long);
// spawn.shield 0 = off
const spawnOf = (w) => (w.layerState && w.layerState.spawn) || null;
const spawnLeft = (s, w, h) => (s.until[h.id] ?? NO_END) - w.tick;
const SPAWN_ON = {
  false: () => false,
  true:  (s, w, h) => (h.alive && s.was[h.id] !== 1 && w.numbers.SPAWN_SHIELD > 0) ||
                      (spawnLeft(s, w, h) > 0 && spawnLeft(s, w, h) <= w.numbers.SPAWN_SHIELD),
};
const spawnOn = (w, h) => SPAWN_ON[spawnOf(w) !== null](spawnOf(w), w, h);
// a hero held in a portal (rest > 0, plugins/gates) is out of reach
export const shieldOn = (w, h) => h.rest > 0 || w.tick < Math.max(siegeEnd(w, h), safeEnd(w, h)) || spawnOn(w, h);
