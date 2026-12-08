// late-turn.js — the late turn (owner 2026-12-08). A hero turns by its want
// only at an exact cell centre; online a press lands about four ticks after
// the key (the lockstep's input delay), so a press made right at a side
// entrance reached the core after the hero had passed its centre and the
// turn was lost. Here, once per tick after the input: a side want (across
// the heading, not ahead or back) of a moving hero that is at most `window`
// mc past the centre behind it, where that centre opens toward the want,
// turns there after all. The hero goes back to that centre, turns (the
// camera follows), and moves the same mc into the side passage, so it loses
// no ground. Pure geometry on the hero; the same on every machine.
"use strict";

import { SCALE, DIRS } from "../units.js";
import { rotateCamTo } from "../machine/lifecycle.js";

// the centre behind a body off-centre along its heading: [cx, cy, mc past it]
const BEHIND = [
  (m) => { const c = Math.ceil(m.y / SCALE);  return [Math.round(m.x / SCALE), c, c * SCALE - m.y]; },
  (m) => { const c = Math.floor(m.x / SCALE); return [c, Math.round(m.y / SCALE), m.x - c * SCALE]; },
  (m) => { const c = Math.floor(m.y / SCALE); return [Math.round(m.x / SCALE), c, m.y - c * SCALE]; },
  (m) => { const c = Math.ceil(m.x / SCALE);  return [c, Math.round(m.y / SCALE), c * SCALE - m.x]; },
];

// a want across the heading: an odd difference (left or right, not ahead or back)
const isSide = (h) => h.want !== h.h && (h.want - h.h + DIRS.length) % 2 === 1;

// h: a hero; window: mc (0 = off); canEnter(cx, cy): the hero's open cells;
// walk(h, mc): moves the hero along its heading the usual way (eating,
// centres) -> true = it turned late
export function lateTurn(h, window, canEnter, walk){
  if (!(window > 0) || !h.alive || !h.moving || !isSide(h) || !(h.h >= 0 && h.h < DIRS.length)) return false;
  const [cx, cy, past] = BEHIND[h.h](h);
  if (past <= 0 || past > window) return false;
  const d = DIRS[h.want];
  if (!canEnter(cx, cy) || !canEnter(cx + d[0], cy + d[1])) return false;
  h.x = cx * SCALE; h.y = cy * SCALE;
  rotateCamTo(h, h.want);
  walk(h, past);
  return true;
}
