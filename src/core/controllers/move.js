// move.js — the movement loop the hero and ghost controllers share (state
// machine Task 3). It only moves a body in integer mc along one axis, segment
// by segment, and emits what happens on the way; it decides nothing.
//
//   emit("atCenter",  { m, x, y })        at an exact cell center, before the
//                                         segment; the answer true = stay put
//   emit("hitWall",   { m, x, y, maze })  maze false: the step would reach
//                                         (x, y) — the answer "stop" or
//                                         "reverse" blocks it, anything else
//                                         lets it pass; maze true: the maze
//                                         wall stopped the body (answer unused)
//   emit("enterCell", { m, x, y })        the body landed on the center (x, y)
//
// x, y are mc. maze = { open(cx, cy), trace } (trace: an array or null; a
// segment is pushed as [x0, y0, x1, y1, side]). The budget is the mc this
// substep may move (at least one); a body with rest spends it and stays.
"use strict";

import { SCALE, SUB_MS, DIRS, HALF_TURN, MOVE_GUARD } from "../units.js";

const own = Object.prototype.hasOwnProperty;

// a listener's answer to a blocked step
const ON_BLOCK = Object.freeze({
  stop:    (m) => { m.moving = false; },
  reverse: (m) => { m.h = (m.h + HALF_TURN) % DIRS.length; },
});

// the center a body off-center is heading to, by heading (N E S W); exported
// so that what the core measures about a stopped hero is this very cell
export const AHEAD = [
  (m, cx) => [cx, Math.ceil(m.y / SCALE) - 1],
  (m, cx, cy) => [Math.floor(m.x / SCALE) + 1, cy],
  (m, cx) => [cx, Math.floor(m.y / SCALE) + 1],
  (m, cx, cy) => [Math.ceil(m.x / SCALE) - 1, cy],
];

function segment(m, x1, y1, maze){
  const x0 = m.x, y0 = m.y;
  m.x = x1; m.y = y1;
  if (maze.trace) maze.trace.push([x0, y0, m.x, m.y, m.side]);
}

function hitMaze(m, emit){
  m.moving = false;
  emit("hitWall", { m, x: m.x, y: m.y, maze: true });
  return 0;
}

// true = a listener blocked the step to (x1, y1) and the body took its answer
function blocked(m, x1, y1, emit){
  const v = emit("hitWall", { m, x: x1, y: y1, maze: false });
  const act = own.call(ON_BLOCK, v) ? ON_BLOCK[v] : null;
  if (act) act(m);
  return act !== null;
}

function arrive(m, rest, emit){
  emit("enterCell", { m, x: m.x, y: m.y });
  return rest;
}

// at an exact center: the decision first, then at most one cell
function fromCenter(m, budget, cx, cy, maze, emit){
  if (emit("atCenter", { m, x: m.x, y: m.y }) === true || !m.moving) return 0;
  const d = DIRS[m.h];
  if (!maze.open(cx, cy) || !maze.open(cx + d[0], cy + d[1])) return hitMaze(m, emit);
  const step = budget < SCALE ? budget : SCALE;
  const x1 = m.x + d[0] * step, y1 = m.y + d[1] * step;
  if (blocked(m, x1, y1, emit)) return 0;
  segment(m, x1, y1, maze);
  return step < SCALE ? budget - step : arrive(m, budget - step, emit);
}

// mid-cell: toward the center ahead, landing exactly on it when the budget lasts
function toCenter(m, budget, cx, cy, maze, emit){
  const d = DIRS[m.h];
  const [tx, ty] = AHEAD[m.h](m, cx, cy);
  const ex = tx * SCALE, ey = ty * SCALE;
  const len = Math.abs(ex - m.x) + Math.abs(ey - m.y);
  if (!maze.open(cx, cy) || !maze.open(tx, ty)) return hitMaze(m, emit);
  const reach = budget >= len;
  const x1 = reach ? ex : m.x + d[0] * budget, y1 = reach ? ey : m.y + d[1] * budget;
  if (blocked(m, x1, y1, emit)) return 0;
  segment(m, x1, y1, maze);
  return reach ? arrive(m, budget - len, emit) : 0;
}

export function move(m, budgetIn, maze, emit){
  if (m.rest > 0){ m.rest -= SUB_MS; return; }
  let budget = budgetIn < 1 ? 1 : budgetIn;
  let guard = MOVE_GUARD;
  while (budget > 0 && m.moving && guard-- > 0){
    const cx = Math.round(m.x / SCALE), cy = Math.round(m.y / SCALE);
    const phase = m.x === cx * SCALE && m.y === cy * SCALE ? fromCenter : toCenter;
    budget = phase(m, budget, cx, cy, maze, emit);
  }
}
