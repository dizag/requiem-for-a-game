// input-code.js — one input code on the wire: the intent (units.js INTENT,
// 0..7) in its low 3 bits and, for a turn, the junction the player SAW
// (owner 2026-12-18: "on the slow Mac I cannot turn where I see the hero").
// The drawing runs 1..5 ticks behind the world and a press lands D + 1
// ticks after it is sent, so on a slow machine the hero has run up to two
// cells past the junction the player pressed at. The client puts that
// junction's cell in the code; every client steps the same code, so the
// core turns there the same way everywhere (controllers/seen-turn.js).
//   code = intent                                   (no cell: as before)
//   code = intent + SEEN_BASE * (1 + cy * cols + cx)  (the cell it saw)
// Old codes (0..5) read the same. Pure: no state, no time.
"use strict";

export const INTENT_BITS = 3;
export const SEEN_BASE = 1 << INTENT_BITS;           // 8
const INTENT_MASK = SEEN_BASE - 1;

const ok = (c) => Number.isSafeInteger(c) && c >= 0;

/** the intent part of a code (a bad code: 0 = none) */
export const intentOf = (code) => (ok(code) ? code & INTENT_MASK : 0);

/** code, cols, rows -> [cx, cy] of the seen cell, or null (none / off the map) */
export function seenOf(code, cols, rows){
  if (!ok(code) || code < SEEN_BASE) return null;
  const i = Math.floor(code / SEEN_BASE) - 1;
  if (!(cols > 0) || i >= cols * rows) return null;
  return [i % cols, Math.floor(i / cols)];
}

/** an intent with the seen cell (null: the intent alone) on a map `cols` wide */
export function withSeen(intent, cell, cols){
  if (!cell || !(cols > 0)) return intent;
  const [cx, cy] = cell;
  if (!(cx >= 0 && cx < cols && cy >= 0)) return intent;
  return intent + SEEN_BASE * (1 + cy * cols + cx);
}
