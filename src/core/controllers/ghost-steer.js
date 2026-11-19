// ghost-steer.js — the ghost's steering controller (state machine Task 4): it
// turns a target cell into a heading (0..3, N E S W; -1 = none). It decides
// no target: the caller says toward what, away from what, or at random, and
// sets the heading itself. Targets are cells {x, y}; the ghost is in mc.
// maze = { open(cx, cy) } (the movement controllers' maze will do), rnd = the
// world's draw, depth = how many BFS steps a search may take.
//
// The exits: the open neighbours of the ghost's cell in N E S W order; the
// candidates are the exits without the way back, unless that is the only one.
"use strict";

import { SCALE, DIRS, CELL_KEY, UNREACHED } from "../units.js";

const key = (x, y) => x * CELL_KEY + y;

// {gx, gy, exits, cand}: each exit and candidate is [x, y, dir]
function around(g, maze){
  const gx = Math.round(g.x / SCALE), gy = Math.round(g.y / SCALE);
  const exits = [];
  DIRS.forEach(([dx, dy], d) => {
    if (maze.open(gx + dx, gy + dy)) exits.push([gx + dx, gy + dy, d]);
  });
  const bk = DIRS[g.h];
  const cand = exits.filter(o => o[0] !== gx - bk[0] || o[1] !== gy - bk[1]);
  return { gx, gy, exits, cand: cand.length ? cand : exits };
}

// The wave (BFS) from the target: the target is 0, its open neighbours 1,
// theirs 2, ... at most maxDepth steps. It is numbered lazily: reach(list)
// numbers rings only until every cell of `list` (the ghost's exits) has its
// number, or the wave is spent; a number once given never changes, so the
// choice is the one a full-maze wave gives. One wave can serve every ghost
// that steers to the same target (the `fields` map of the callers).
function wave(sx, sy, maxDepth, maze){
  const dist = new Map();
  dist.set(key(sx, sy), 0);
  let frontier = [[sx, sy]], d = 0;
  const ring = () => {
    const next = [];
    for (const [x, y] of frontier){
      for (const [dx, dy] of DIRS){
        const nx = x + dx, ny = y + dy, k = key(nx, ny);
        if (!dist.has(k) && maze.open(nx, ny)){ dist.set(k, d + 1); next.push([nx, ny]); }
      }
    }
    frontier = next;
    d++;
  };
  const missing = (list) => list.some(o => !dist.has(key(o[0], o[1])));
  return {
    dist,
    reach(list){
      while (d < maxDepth && frontier.length && missing(list)) ring();
      return dist;
    },
  };
}

// the wave from (sx, sy) for `list`: from `fields` (a Map shared by the
// ghosts of one decision round, keyed by target and depth) or a fresh one
function fieldFor(sx, sy, maxDepth, maze, list, fields){
  if (!fields) return wave(sx, sy, maxDepth, maze).reach(list);
  const k = sx + "," + sy + "," + maxDepth;
  let f = fields.get(k);
  if (!f){ f = wave(sx, sy, maxDepth, maze); fields.set(k, f); }
  return f.reach(list);
}

// the dir of the cell of `list` nearest by `field` (the first on a tie), -1 none
function nearestIn(field, list){
  let pick = -1, best = Infinity;
  for (const o of list){
    const dd = field.get(key(o[0], o[1]));
    if (dd !== undefined && dd < best){ best = dd; pick = o[2]; }
  }
  return pick;
}

// a random candidate: one rnd draw; -1 (no draw) when there is no exit
export function wander(g, maze, rnd){
  const { cand } = around(g, maze);
  return cand.length ? cand[(rnd() * cand.length) | 0][2] : -1;
}

// the first step toward `target` among the candidates: the one nearest to it
// within `depth` steps; -1 = none in reach (the caller picks something else)
export function stepToward(g, target, maze, depth, fields){
  const { cand } = around(g, maze);
  return nearestIn(fieldFor(target.x, target.y, depth, maze, cand, fields), cand);
}

// toward `target`: an adjacent target straight (the way back too); else the
// nearest candidate within `depth`, else the way back if that is nearer;
// -1 = unreachable. A target is required (null throws: no hidden random
// walk); it takes no rnd, so it never draws.
export function steerToward(g, target, maze, depth, fields){
  if (target === null) throw new Error("steerToward: no target");
  const { exits, cand } = around(g, maze);
  const adj = exits.find(o => o[0] === target.x && o[1] === target.y);
  if (adj) return adj[2];
  const field = fieldFor(target.x, target.y, depth, maze, exits, fields);
  const d = nearestIn(field, cand);
  return d >= 0 ? d : nearestIn(field, exits);
}

// away from `from`: the candidate farthest from it by BFS within `depth`
// steps; a candidate out of reach counts UNREACHED (far). -1 = no exit.
export function steerAway(g, from, maze, depth, fields){
  const { cand } = around(g, maze);
  const field = fieldFor(from.x, from.y, depth, maze, cand, fields);
  let best = -Infinity, pick = -1;
  for (const o of cand){
    const dd = field.get(key(o[0], o[1]));
    const v = dd === undefined ? UNREACHED : dd;
    if (v > best){ best = v; pick = o[2]; }
  }
  return pick;
}
