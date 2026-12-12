// early-turn.js — the early turn (owner 2026-12-12: "the turn right when I press"), the late
// turn's mirror (late-turn.js). A hero turns by its want only at an exact cell centre, so a press
// made just before a side entrance waited ("QUEUED") until the hero got there. Here, once per tick
// after the input: a side want (across the heading) of a moving hero that is at most `window` mc
// before the centre ahead of it, where that centre opens toward the want, turns now: the hero walks
// on to that centre the usual way (eating, centres) and turns there. Pure geometry on the hero;
// the same on every machine.
"use strict";

import { SCALE, DIRS } from "../units.js";
import { rotateCamTo } from "../machine/lifecycle.js";

// the centre ahead of a body off-centre along its heading: [cx, cy, mc before it]
const AHEAD = [
  (m) => { const c = Math.floor(m.y / SCALE); return [Math.round(m.x / SCALE), c, m.y - c * SCALE]; },
  (m) => { const c = Math.ceil(m.x / SCALE);  return [c, Math.round(m.y / SCALE), c * SCALE - m.x]; },
  (m) => { const c = Math.ceil(m.y / SCALE);  return [Math.round(m.x / SCALE), c, c * SCALE - m.y]; },
  (m) => { const c = Math.floor(m.x / SCALE); return [c, Math.round(m.y / SCALE), m.x - c * SCALE]; },
];

// a want across the heading: an odd difference (left or right, not ahead or back)
const isSide = (h) => h.want !== h.h && (h.want - h.h + DIRS.length) % 2 === 1;

// h: a hero; window: mc (0 = off); canEnter(cx, cy): the hero's open cells;
// walk(h, mc): moves the hero along its heading the usual way -> true = it turned early
export function earlyTurn(h, window, canEnter, walk){
  if (!(window > 0) || !h.alive || !h.moving || !isSide(h) || !(h.h >= 0 && h.h < DIRS.length)) return false;
  const [cx, cy, before] = AHEAD[h.h](h);
  if (before <= 0 || before > window) return false;
  const d = DIRS[h.want];
  if (!canEnter(cx, cy) || !canEnter(cx + d[0], cy + d[1])) return false;
  walk(h, before);
  if (h.h === h.want) return true;                        // the walk turned it at the centre itself
  if (h.x !== cx * SCALE || h.y !== cy * SCALE) return false;   // stopped short (should not happen)
  rotateCamTo(h, h.want);
  return true;
}
