// pincer.js — the AMBUSH commander's pincer: pure geometry + ghost assignment
// (ambush-pincer Task 3). Logic only: no hooks, no state, no w.rnd().
//
// pincerSpots(w, hero) -> {front: Spot, back: Spot}, Spot = {cell, exits}
//   front direction = hero.h (a DIRS index, as the core stores it) if that
//   neighbour is open, else the first open of DIRS [up, right, down, left];
//   back = the opposite if open, else the first other open direction; none
//   -> back is the hero's own cell with no exits.
//   The walk starts at the neighbour (the hero's cell never counts) and goes
//   on through corridors (2 open neighbours); it stops at a junction (3+),
//   a dead end (1) or after w.COLS * w.ROWS cells (a junction-less loop).
//   A junction's exits = the same walk from each of its other open
//   neighbours, deduped, without the hero's cell and the two jaw cells; a
//   dead end (or a bound stop) has none.
// assignPincer(w, spots, joiners, commander) -> [{ghost, act, cell}]
//   the commander first ({act:"chase"}); then each slot, in the order of
//   the layer pincer (state machine Task 8, ./tables.json: default.ambush.slots,
//   one method per slot, each adds its cells; read with spots as the
//   subject), held by the nearest free joiner (BFS steps,
//   unreachable = skipped, ties -> lowest index); slots nobody reaches are
//   skipped, and so is a cell already listed (one ghost per distinct cell);
//   leftover joiners chase.
// The maze does not wrap: w.cell is false off the grid, so a neighbour is
// just (x + dx, y + dy).
import { bfs, key } from "../ghost-patrol/index.js";

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

const opp = d => (d + 2) % 4;
const cellX = k => (k / 1000) | 0;
const cellY = k => k % 1000;
const openDirs = (w, x, y) => [0, 1, 2, 3].filter(d => w.cell(x + DIRS[d][0], y + DIRS[d][1]));

// one walk step by the count of open neighbours: the next direction, or -1 = stop
const stop = () => -1;
const STEP = [stop, stop, (open, from) => open.find(d => d !== from), stop, stop];

// the walk from (x, y) one step in d: {x, y, from, open} of the cell it stops on
function walk(w, x, y, d){
  let cx = x + DIRS[d][0], cy = y + DIRS[d][1], from = opp(d);
  let open = openDirs(w, cx, cy);
  for (let s = 1; s < w.COLS * w.ROWS; s++){
    const nd = STEP[open.length](open, from);
    if (nd < 0) break;
    cx += DIRS[nd][0]; cy += DIRS[nd][1]; from = opp(nd);
    open = openDirs(w, cx, cy);
  }
  return { x: cx, y: cy, from, open };
}

// exits of a walk's end, by its count of open neighbours (junction = 3+)
const endKey = e => key(e.x, e.y);
const noExits = () => [];
const junctionExits = (w, e) => e.open.filter(d => d !== e.from).map(d => endKey(walk(w, e.x, e.y, d)));
const EXITS = [noExits, noExits, noExits, junctionExits, junctionExits];

const uniqueWithout = (list, drop) =>
  list.filter((k, i) => list.indexOf(k) === i && !drop.includes(k));

// the jaw directions: front by facing, back by the opposite; undefined = none open
function jawDirs(open, h){
  const front = open.includes(h) ? h : open[0];
  const back = open.includes(opp(front)) ? opp(front) : open.find(d => d !== front);
  return [front, back];
}

// a jaw with no direction stays on the hero's cell
const here = (x, y) => ({ x, y, from: -1, open: [] });
const jawEnd = (w, x, y, d) => d === undefined ? here(x, y) : walk(w, x, y, d);

function pincerSpots(w, hero){
  const x = Math.round(hero.x / 1000), y = Math.round(hero.y / 1000);
  const [fd, bd] = jawDirs(openDirs(w, x, y), hero.h);
  const f = jawEnd(w, x, y, fd), b = jawEnd(w, x, y, bd);
  const drop = [key(x, y), endKey(f), endKey(b)];
  const spot = e => ({ cell: endKey(e),
                       exits: uniqueWithout(EXITS[e.open.length](w, e), drop) });
  return { front: spot(f), back: spot(b) };
}

// the slot methods of the layer pincer: each adds its cells, in order
const slot = cells => (acc, { subject: s }) => [...(acc ?? []), ...cells(s)];
const PINCER_METHODS = Object.freeze({
  pincerFront: slot(s => [s.front.cell]),
  pincerBack: slot(s => [s.back.cell]),
  pincerFrontExits: slot(s => s.front.exits),
  pincerBackExits: slot(s => s.back.exits),
});

const ghostCell = g => key(Math.round(g.x / 1000), Math.round(g.y / 1000));

// the nearest of `free` (ascending) to cell k by BFS steps; -1 = none reaches it
function nearest(w, k, free){
  const dist = bfs(w, cellX(k), cellY(k), null, Infinity);
  const ds = free.map(g => dist.get(ghostCell(w.ghosts[g])) ?? Infinity);
  const bd = Math.min(...ds);
  return bd === Infinity ? -1 : free[ds.indexOf(bd)];
}

const chase = ghost => ({ ghost, act: "chase", cell: null });

function assignPincer(w, spots, joiners, commander){
  const free = [...new Set(joiners)].filter(g => g !== commander).sort((a, b) => a - b);
  const holds = [];
  // one ghost per distinct cell: a repeated cell (shared exit, front == back) is skipped
  const cells = w.machine.value("pincer", "ambush", "slots", w, spots) ?? [];
  for (const k of new Set(cells)){
    const g = nearest(w, k, free);
    if (g < 0) continue;
    free.splice(free.indexOf(g), 1);
    holds.push({ ghost: g, act: "hold", cell: k });
  }
  return [chase(commander), ...holds, ...free.map(chase)];
}

export { pincerSpots, assignPincer, PINCER_METHODS };
