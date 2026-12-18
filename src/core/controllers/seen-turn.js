// seen-turn.js — the turn at the junction a press was made at (owner
// 2026-12-18). A press lands D + 1 ticks after it is sent and the hero runs
// on meanwhile: by the tick the code runs it is up to two cells past the
// junction it was at when the key went down — beyond the late turn's window
// (late-turn.js) at the faster paces. The code carries that junction's cell
// (input-code.js; the client names it from the WORLD's hero at the press,
// src/app/seen-cell.js — never from the drawing); here, on the tick of that
// code, after the input: a side want of a hero moving (or stopped at a wall
// after it) that is on that cell's line, past its centre by at most
// `window` mc along its heading, with every cell
// between open and the centre open toward the want, turns there after all — back to the centre, the camera
// turned, the same mc on into the side passage (it loses no ground), as
// the late turn does. Pure geometry on the hero and the shared code: the
// same on every machine. The view, the frame time or the lag never reach it.
"use strict";

import { SCALE, DIRS } from "../units.js";
import { rotateCamTo } from "../machine/lifecycle.js";

// a want across the heading: an odd difference (left or right, not ahead or back)
const isSide = (h) => h.want !== h.h && (h.want - h.h + DIRS.length) % 2 === 1;

// mc the hero is past centre (cx, cy) along its heading on that centre's
// line; <= 0 = not past it, NaN = not on its line
function pastOf(h, cx, cy){
  const [dx, dy] = DIRS[h.h];
  const ex = cx * SCALE, ey = cy * SCALE;
  if (dx === 0 ? h.x !== ex : h.y !== ey) return NaN;
  return dx === 0 ? (h.y - ey) * dy : (h.x - ex) * dx;
}

// a hero that ran on past the junction into a wall stands at that wall's centre
const atCentre = (h) => h.x % SCALE === 0 && h.y % SCALE === 0;

// every cell from the centre (cx, cy) up to the hero's, along its heading, is open
function openRun(h, cx, cy, past, canEnter){
  const [dx, dy] = DIRS[h.h];
  const n = Math.ceil(past / SCALE);
  for (let i = 0; i <= n; i++) if (!canEnter(cx + dx * i, cy + dy * i)) return false;
  return true;
}

// h: a hero (its code's intent already applied); cell: [cx, cy] the junction
// in the code, or null; window: mc (0 = off); canEnter(cx, cy): the hero's open
// cells -> the mc past that junction the turn takes the hero back from; 0 =
// no turn there. The ONE answer to "does it turn at the junction in its code":
// the step below and the drawing's own reading of a pressed turn
// (src/app/draw/fold.js) both ask it, so they cannot disagree
export function seenPast(h, cell, window, canEnter){
  if (!cell || !(window > 0) || !h.alive || !(h.moving || atCentre(h)) || !isSide(h) || !(h.h >= 0 && h.h < DIRS.length)) return 0;
  const [cx, cy] = cell;
  const past = pastOf(h, cx, cy);
  if (!(past > 0) || past > window) return 0;
  const d = DIRS[h.want];
  if (!openRun(h, cx, cy, past, canEnter) || !canEnter(cx + d[0], cy + d[1])) return 0;
  return past;
}

// walk(h, mc): moves it along its heading the usual way -> true = turned
export function seenTurn(h, cell, window, canEnter, walk){
  const past = seenPast(h, cell, window, canEnter);
  if (!past) return false;
  const [cx, cy] = cell;
  h.x = cx * SCALE; h.y = cy * SCALE;
  rotateCamTo(h, h.want);
  h.moving = true;                       // it may have run on into a wall and stopped there
  walk(h, past);
  return true;
}
