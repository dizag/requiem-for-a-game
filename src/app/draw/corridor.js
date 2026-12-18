// src/app/draw/corridor.js — the ways a drawn actor may take: along the maze's corridors, never
// through a wall. Pure geometry on places in mc (1000 per cell, a cell's centre at a multiple of
// it) and open(cx, cy), the actor's open cells:
//   sight(a, b, open, body): the straight line a -> b lies in open cells — with body, so does a
//     body that wide on each side of it (a cut across a junction never clips the wall's corner)
//   route(a, b): the way a -> b as places: straight along a corridor; else round ONE corner, a cell's
//     centre (the corner on a's heading line first: an actor walks on to a centre and turns there); with
//     chord (mc: the body's half width) and to (b's heading), a body off b's line first cuts
//     across to that line at 45 degrees where it has room (a rounded turn inside a junction, never
//     a long diagonal), then goes along it. null: no such way
//   lengthOf(way), pointAt(way, dist): its length and the place dist along it
//   runAhead(p, h): how far a body at p may go on along heading h (to the last open centre)
import { SCALE, DIRS } from "../../core/units.js";

const EPS = 1e-6;
const STEP = SCALE / 50;                  // sight: a sample every fiftieth of a cell
const cellOf = (v) => Math.round(v / SCALE);
const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const same = (a, b) => Math.abs(a.x - b.x) < EPS && Math.abs(a.y - b.y) < EPS;
const mid = (v) => Math.abs(v - cellOf(v) * SCALE) < EPS;                 // on a line of cell centres
const centre = (p) => mid(p.x) && mid(p.y);
const onLine = (a, b) => Math.abs(a.x - b.x) < EPS ? mid(a.x) : mid(a.y);   // a -> b runs along a corridor's middle
const onAxis = (a, b) => Math.abs(a.x - b.x) < EPS || Math.abs(a.y - b.y) < EPS;

export function sight(a, b, open, body = 0){
  const n = Math.max(1, Math.ceil(dist(a, b) / STEP));
  for (let i = 0; i <= n; i++){
    const k = i / n, x = a.x + (b.x - a.x) * k, y = a.y + (b.y - a.y) * k;
    if (!open(cellOf(x), cellOf(y))) return false;
    if (body > 0 && !(open(cellOf(x - body), cellOf(y - body)) && open(cellOf(x + body), cellOf(y - body))
                   && open(cellOf(x - body), cellOf(y + body)) && open(cellOf(x + body), cellOf(y + body)))) return false;
  }
  return true;
}

// the two corners of an L from a to b; the one on a's heading line (h) first
function corners(a, b, h){
  const stay = { x: a.x, y: b.y }, turn = { x: b.x, y: a.y };   // stay: a's x kept (a north / south leg first)
  const d = DIRS[h];
  return d && d[0] !== 0 ? [turn, stay] : [stay, turn];
}

// a is off b's line (b heads `to`): across to that line at 45 degrees, then along it to b. A body
// on a corridor's middle starts a cut only with room for its width; one already in a cut (off
// every middle line) finishes it in open cells
function cut(a, b, to, open, width){
  const d = DIRS[to];
  if (!d) return null;
  const body = mid(a.x) || mid(a.y) ? width : 0;
  const foot = d[0] !== 0 ? { x: a.x, y: b.y } : { x: b.x, y: a.y };
  const off = dist(a, foot), along = (b.x - foot.x) * d[0] + (b.y - foot.y) * d[1];
  if (off < EPS) return null;
  if (along <= off) return sight(a, b, open, body) ? [a, b] : null;
  const t = { x: foot.x + d[0] * off, y: foot.y + d[1] * off };
  return sight(a, t, open, body) && sight(t, b, open) ? [a, t, b] : null;
}

/** a, b: {x, y} in mc; o.h: a's heading (which corner first); o.chord: mc, the half width of the
    body a cut must have room for (0: no cuts); o.to: b's heading (the line a cut joins) */
export function route(a, b, open, { h = 0, chord = 0, to = -1 } = {}){
  if (same(a, b)) return open(cellOf(a.x), cellOf(a.y)) ? [a, b] : null;
  if (onAxis(a, b) && onLine(a, b)) return sight(a, b, open) ? [a, b] : null;
  const across = chord > 0 ? cut(a, b, to, open, chord) : null;
  if (across) return across;
  for (const c of corners(a, b, h)) if (centre(c) && sight(a, c, open) && sight(c, b, open)) return [a, c, b];
  return null;
}

export const lengthOf = (way) => way.slice(1).reduce((s, p, i) => s + dist(way[i], p), 0);

/** way: places; d: mc along it -> {x, y, leg} (leg: the index of the piece it is on) */
export function pointAt(way, d){
  let left = Math.max(0, d);
  for (let i = 0; i < way.length - 1; i++){
    const len = dist(way[i], way[i + 1]);
    if (left <= len || i === way.length - 2){
      const k = len > EPS ? Math.min(1, left / len) : 1;
      return { x: way[i].x + (way[i + 1].x - way[i].x) * k, y: way[i].y + (way[i + 1].y - way[i].y) * k, leg: i };
    }
    left -= len;
  }
  return { x: way[0].x, y: way[0].y, leg: 0 };
}

/** mc a body at p (on a corridor's line) may still go along heading h: to the centre of the last open cell */
export function runAhead(p, h, open, most = 64){
  const d = DIRS[h];
  if (!d) return 0;
  const along = d[0] !== 0 ? p.x * d[0] : p.y * d[1];
  let cx = cellOf(p.x), cy = cellOf(p.y), n = 0;
  if (!open(cx, cy)) return 0;
  while (n < most && open(cx + d[0], cy + d[1])){ cx += d[0]; cy += d[1]; n++; }
  const centre = (d[0] !== 0 ? cx * d[0] : cy * d[1]) * SCALE;
  return Math.max(0, centre - along);
}
