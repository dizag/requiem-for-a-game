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

// The siege layer of an owned world (null otherwise) and a hero's entry
// shield in it: on while w.tick < shield[seat] (an end tick).
export const siegeOf = (w) => (w.mode === "owned" && w.layerState && w.layerState.siege) || null;
export const shieldOn = (w, h) => {
  const s = siegeOf(w);
  return s !== null && w.tick < s.shield[h.id];
};
