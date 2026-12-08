// src/adapters/hud-dom/plan-path.js — the way a ghost really walks between
// two cells of the View's maze, for the COMMAND panel's plan (owner
// 2026-12-08: "не само права линия, а истинския път"). The same rule as the
// core's steering (core/controllers/ghost-steer.js): a BFS wave from the
// target, then from the start always the open neighbour one step nearer,
// the first in N E S W order on a tie. Walls are the View's maze cells === 1;
// the maze's edge is closed. Pure: reads only its arguments.

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // N E S W, as core/units.js

const openIn = (view) => (x, y) =>
  x >= 0 && y >= 0 && x < view.cols && y < view.rows && view.maze[y * view.cols + x] !== 1;

// the BFS distance of every reachable cell from (tx, ty), by index y*cols+x
function waveFrom(view, open, tx, ty){
  const dist = new Map([[ty * view.cols + tx, 0]]);
  let frontier = [[tx, ty]];
  for (let d = 1; frontier.length; d++){
    const next = [];
    for (const [x, y] of frontier)
      for (const [dx, dy] of DIRS){
        const nx = x + dx, ny = y + dy, k = ny * view.cols + nx;
        if (!dist.has(k) && open(nx, ny)){ dist.set(k, d); next.push([nx, ny]); }
      }
    frontier = next;
  }
  return dist;
}

/** the cells [[x, y], ...] from a to b, both ends included; [a, b] (a
 *  straight hop) when either is a wall or b cannot be reached from a */
function mazePath(view, a, b){
  const open = openIn(view);
  if (!open(a[0], a[1]) || !open(b[0], b[1])) return [a.slice(), b.slice()];
  const dist = waveFrom(view, open, b[0], b[1]);
  let d = dist.get(a[1] * view.cols + a[0]);
  if (d === undefined) return [a.slice(), b.slice()];
  const out = [a.slice()];
  let [x, y] = a;
  while (d > 0){
    const step = DIRS.find(([dx, dy]) => dist.get((y + dy) * view.cols + x + dx) === d - 1 && open(x + dx, y + dy));
    x += step[0]; y += step[1]; d--;
    out.push([x, y]);
  }
  return out;
}

/** a route walked round: the maze path through every point and, for three
 *  or more, back to the first (as the ghost does); no point repeated at the
 *  joins */
function routePath(view, route){
  if (!Array.isArray(route) || route.length < 2) return Array.isArray(route) ? route.map(p => p.slice()) : [];
  const legs = route.length > 2 ? route.length : 1;
  const out = [route[0].slice()];
  for (let i = 0; i < legs; i++)
    out.push(...mazePath(view, route[i], route[(i + 1) % route.length]).slice(1));
  return out;
}

export { mazePath, routePath };
