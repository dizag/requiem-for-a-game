// src/app/draw/fold.js — a turn taken at a junction the body is already past (owner 2026-12-18:
// "at a turn it puts the hero back and turns along the diagonal"). A turn code carries the
// junction the press was made at (app/seen-cell.js) and the world turns there when the code lands, D + 1
// ticks later (core/controllers/seen-turn.js): the hero, by then up to two cells past the
// junction, is put back on it and the same distance into the side passage. Drawn as the world
// has it, the hero ran on and then jumped back and sideways. A fold is that turn as the drawing
// reads it: a place past the junction on the old line IS the same distance into the side passage
// (never past its first wall) — exactly where the world puts the hero when the code lands, so
// nothing jumps then.
// WHETHER a place turns there is not decided here: it is the world's own rule, asked as it stands
// (core seenPast: on the junction's line, past it by no more than the window, every cell between
// open, the side cell open). A place the world would not turn is not folded.
// Pure: places in, places out. Two sources, one rule:
//   makeFold: my own turn code as it was sent (ports/steer.js SentTurn), kept until the world's
//     tick after the code answers (lands)
//   seenFold: any actor the world put back like that, read from two control points
import { SCALE, DIRS } from "../../core/units.js";
import { seenPast } from "../../core/controllers/seen-turn.js";

const across = (h, to) => h >= 0 && h < DIRS.length && (to - h + DIRS.length) % 2 === 1;
const MOST = 64;                           // cells of side passage looked along

// the place as the world's rule reads a hero: walking, with the side as its want
const asHero = (m, to) => ({ x: m.x, y: m.y, h: m.h, want: to, alive: true, moving: true });

/** mc the place m is put back from at fold f (the world's rule: 0 = it does not turn there) */
export const foldPast = (m, f, open) => (across(m.h, f.to) ? seenPast(asHero(m, f.to), [f.cx, f.cy], f.window, open) : 0);

// open cells in a row from (cx, cy) toward `to`
function runOf(cx, cy, to, open){
  const [dx, dy] = DIRS[to];
  let n = 0;
  while (n < MOST && open(cx + dx * (n + 1), cy + dy * (n + 1))) n++;
  return n;
}

/** cell: [cx, cy] the junction; to: the side taken; open(cx, cy); window: mc past the junction
    the world still turns from; until: the last tick whose places it folds; lands: (my own sent
    turn) the last tick BEFORE the world's answer — the tick after it shows whether the world
    turned (follower.js drops the fold then) -> a fold, or null */
export function makeFold({ cell, to, open, window = Infinity, until = Infinity, lands = null }){
  if (!cell || !(to >= 0 && to < DIRS.length) || !(window > 0)) return null;
  const [cx, cy] = cell;
  return { cx, cy, ex: cx * SCALE, ey: cy * SCALE, to, run: runOf(cx, cy, to, open) * SCALE, window, until, lands };
}

/** a, b: an actor's places {t, x, y, h} at two ticks in a row. The world put it back to a junction
    behind a and into the side passage -> that fold (for the places up to a), else null */
export function seenFold(a, b, open){
  if (!a || !b || !across(a.h, b.h)) return null;
  const [dx, dy] = DIRS[a.h], [bx, by] = DIRS[b.h];
  const ex = dx === 0 ? a.x : b.x, ey = dx === 0 ? b.y : a.y;      // where b's line crosses a's
  if (ex % SCALE !== 0 || ey % SCALE !== 0) return null;
  const pastA = dx === 0 ? (a.y - ey) * dy : (a.x - ex) * dx, pastB = bx === 0 ? (b.y - ey) * by : (b.x - ex) * bx;
  if (!(pastA > 0) || !(pastB >= 0)) return null;
  const f = makeFold({ cell: [ex / SCALE, ey / SCALE], to: b.h, open, until: a.t });
  return f && foldPast(a, f, open) > 0 ? f : null;
}

/** m: a place {x, y, h} of tick t; folds: oldest first; open(cx, cy) -> the place as drawn (m
    itself when none bends it) */
export function folded(m, t, folds, open){
  let out = m;
  for (const f of folds){
    if (t > f.until) continue;
    const past = foldPast(out, f, open);
    if (!(past > 0)) continue;
    const s = Math.min(past, f.run), [dx, dy] = DIRS[f.to];
    out = Object.assign({}, out, { x: f.ex + dx * s, y: f.ey + dy * s, h: f.to });
  }
  return out;
}
