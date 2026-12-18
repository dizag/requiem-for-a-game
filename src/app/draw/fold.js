// src/app/draw/fold.js — a turn taken at a junction the body is already past (owner 2026-12-18:
// "at a turn it puts the hero back and turns along the diagonal"). A turn code carries the
// junction the player saw (seen-cell.js) and the world turns there when the code lands, D + 1
// ticks later (core/controllers/seen-turn.js): the hero, by then up to a few cells past the
// junction, is put back on it and the same distance into the side passage. Drawn as the world
// has it, the hero ran on and then jumped back and sideways. A fold is that turn as the drawing
// reads it: a place past the junction on the old line IS the same distance into the side passage
// (never past its first wall) — exactly where the world puts the hero when the code lands, so
// nothing jumps then. Pure: places in, places out. Two sources, one rule:
//   makeFold: my own pressed turn, known at the press (a hint of my next corridor: drawing.js)
//   seenFold: any actor the world put back like that, read from two control points
import { SCALE, DIRS } from "../../core/units.js";

const across = (h, to) => h >= 0 && h < DIRS.length && (to - h + DIRS.length) % 2 === 1;

// mc the place is past the centre (ex, ey) along its heading, on that centre's line; else 0
function pastOf(m, ex, ey){
  const [dx, dy] = DIRS[m.h];
  if (Math.abs(dx === 0 ? m.x - ex : m.y - ey) > 1e-6) return 0;
  return dx === 0 ? (m.y - ey) * dy : (m.x - ex) * dx;
}

// open cells in a row from (cx, cy) toward `to`, at most `most`
function runOf(cx, cy, to, open, most){
  const [dx, dy] = DIRS[to];
  let n = 0;
  while (n < most && open(cx + dx * (n + 1), cy + dy * (n + 1))) n++;
  return n;
}

/** cell: [cx, cy] the junction; to: the side taken; open(cx, cy); most: cells the world may put
    the body back; until: the last tick whose places it folds -> a fold, or null */
export function makeFold({ cell, to, open, most, until }){
  if (!cell || !(to >= 0 && to < DIRS.length)) return null;
  const [cx, cy] = cell;
  return { ex: cx * SCALE, ey: cy * SCALE, to, run: runOf(cx, cy, to, open, most) * SCALE, until };
}

/** a, b: an actor's places {t, x, y, h} at two ticks in a row. The world put it back to a junction
    behind a and into the side passage -> that fold (for the places up to a), else null */
export function seenFold(a, b, open){
  if (!a || !b || !across(a.h, b.h)) return null;
  const [dx] = DIRS[a.h];
  const ex = dx === 0 ? a.x : b.x, ey = dx === 0 ? b.y : a.y;      // where b's line crosses a's
  if (ex % SCALE !== 0 || ey % SCALE !== 0 || !(pastOf(a, ex, ey) > 0)) return null;
  if (!(pastOf(b, ex, ey) >= 0)) return null;
  return makeFold({ cell: [ex / SCALE, ey / SCALE], to: b.h, open, most: 64, until: a.t });
}

/** m: a place {x, y, h} of tick t; folds: oldest first -> the place as drawn (m itself when none bends it) */
export function folded(m, t, folds){
  let out = m;
  for (const f of folds){
    if (t > f.until || !across(out.h, f.to)) continue;
    const past = pastOf(out, f.ex, f.ey);
    if (!(past > 0)) continue;
    const s = Math.min(past, f.run), [dx, dy] = DIRS[f.to];
    out = Object.assign({}, out, { x: f.ex + dx * s, y: f.ey + dy * s, h: f.to });
  }
  return out;
}
