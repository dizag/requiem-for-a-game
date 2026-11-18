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

// BFS distances (cell key -> steps) from (sx, sy), at most maxDepth steps
function bfsField(sx, sy, maxDepth, maze){
  const dist = new Map();
  dist.set(key(sx, sy), 0);
  let frontier = [[sx, sy]];
  for (let d = 0; d < maxDepth && frontier.length; d++){
    const next = [];
    for (const [x, y] of frontier){
      for (const [dx, dy] of DIRS){
        const nx = x + dx, ny = y + dy, k = key(nx, ny);
        if (!dist.has(k) && maze.open(nx, ny)){ dist.set(k, d + 1); next.push([nx, ny]); }
      }
    }
    frontier = next;
  }
  return dist;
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
export function stepToward(g, target, maze, depth){
  return nearestIn(bfsField(target.x, target.y, depth, maze), around(g, maze).cand);
}

// toward `target`: an adjacent target straight (the way back too); else the
// nearest candidate within `depth`, else the way back if that is nearer;
// -1 = unreachable. A target is required (null throws: no hidden random
// walk, it never draws); `rnd` is kept in the signature and never called.
export function steerToward(g, target, maze, rnd, depth){
  if (target === null) throw new Error("steerToward: no target");
  const { exits, cand } = around(g, maze);
  const adj = exits.find(o => o[0] === target.x && o[1] === target.y);
  if (adj) return adj[2];
  const field = bfsField(target.x, target.y, depth, maze);
  const d = nearestIn(field, cand);
  return d >= 0 ? d : nearestIn(field, exits);
}

// away from `from`: the candidate farthest from it by BFS within `depth`
// steps; a candidate out of reach counts UNREACHED (far). -1 = no exit.
export function steerAway(g, from, maze, depth){
  const field = bfsField(from.x, from.y, depth, maze);
  let best = -Infinity, pick = -1;
  for (const o of around(g, maze).cand){
    const dd = field.get(key(o[0], o[1]));
    const v = dd === undefined ? UNREACHED : dd;
    if (v > best){ best = v; pick = o[2]; }
  }
  return pick;
}
