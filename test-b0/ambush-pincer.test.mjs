// ambush-pincer.test.mjs — ambush-pincer Task 3: the pure pincer geometry
// (src/plugins/ghost-ambush/pincer.js). pincerSpots(w, hero) finds the first
// junction ahead of the intruder (front) and behind (back) and the other
// exits of each; assignPincer(w, spots, joiners, commander) gives each slot
// (order from the layer pincer, src/plugins/ghost-ambush/tables.json, read
// through w.machine: state machine Task 8) the nearest free joiner.
// The expected values come from a test-local walk, written from the spec.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = (await import("./fixtures/core.mjs")).onMap("weave"); // size matters: the 50x70 map
const { pincerSpots, assignPincer } = await import("../src/plugins/ghost-ambush/pincer.js");
const { createMachine } = await import("../src/core/machine/machine.js");
const { DEFAULTS } = await import("../src/config/numbers.js");
// the stub worlds' machine: the STD plugins' tables (the pincer slot order)
const MACH = createMachine(Core.loadPlugins(Core.STD_PLUGINS).machine, DEFAULTS);

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const key = (x, y) => x * 1000 + y;
const hero = (x, y, h) => ({ x: x * 1000, y: y * 1000, h });
const openDirs = (w, x, y) => [0, 1, 2, 3].filter(d => w.cell(x + DIRS[d][0], y + DIRS[d][1]));
const nOpen = (w, k) => openDirs(w, (k / 1000) | 0, k % 1000).length;

// test-local walk: from (x, y) one step in d, then on through corridors;
// stops at a junction (3+ open), a dead end (1 open) or after COLS*ROWS cells
function walk(w, x, y, d){
  let cx = x + DIRS[d][0], cy = y + DIRS[d][1], from = (d + 2) % 4;
  for (let s = 1; s < w.COLS * w.ROWS; s++){
    const open = openDirs(w, cx, cy);
    if (open.length !== 2) break;
    const nd = open[0] === from ? open[1] : open[0];
    cx += DIRS[nd][0]; cy += DIRS[nd][1]; from = (nd + 2) % 4;
  }
  return { x: cx, y: cy, from, k: key(cx, cy) };
}
function exitsOf(w, end, drop){
  if (openDirs(w, end.x, end.y).length < 3) return [];
  const out = [];
  for (const d of openDirs(w, end.x, end.y)){
    if (d === end.from) continue;
    const k = walk(w, end.x, end.y, d).k;
    if (!out.includes(k) && !drop.includes(k)) out.push(k);
  }
  return out;
}

const worlds = [];
for (let seed = 1; seed <= 6; seed++)
  worlds.push(Core.createWorld({ seed, mode: "conquest", owned: true, nHeroes: 2, ghosts: 5, maxGhosts: 5 }));  // maps cap 4; 5 as before

// the first open cell (any seed, row-major) passing pred(w, x, y)
function findCell(pred){
  for (const w of worlds)
    for (let y = 0; y < w.ROWS; y++)
      for (let x = 0; x < w.COLS; x++)
        if (w.cell(x, y) && w.reach.has(y * w.COLS + x) && pred(w, x, y)) return { w, x, y };
  throw new Error("no such cell");
}

test("front and back are the first junctions along the corridor", () => {
  const { w, x, y } = findCell((w, x, y) => {
    const o = openDirs(w, x, y);
    return o.length === 2 && o[1] === o[0] + 2 &&
      nOpen(w, walk(w, x, y, o[0]).k) >= 3 && nOpen(w, walk(w, x, y, o[1]).k) >= 3;
  });
  const [b, f] = openDirs(w, x, y);                   // face the second one
  const s = pincerSpots(w, hero(x, y, f));
  const fe = walk(w, x, y, f), be = walk(w, x, y, b);
  assert.equal(s.front.cell, fe.k);
  assert.equal(s.back.cell, be.k);
  assert.ok(nOpen(w, s.front.cell) >= 3 && nOpen(w, s.back.cell) >= 3);
  const drop = [key(x, y), fe.k, be.k];
  assert.deepEqual(s.front.exits, exitsOf(w, fe, drop));
  assert.deepEqual(s.back.exits, exitsOf(w, be, drop));
  assert.ok(s.front.exits.length > 0);
});

test("hero on a junction: its own cell never counts", () => {
  const { w, x, y } = findCell((w, x, y) => openDirs(w, x, y).length >= 3);
  const f = openDirs(w, x, y)[0];
  const s = pincerSpots(w, hero(x, y, f));
  assert.notEqual(s.front.cell, key(x, y));
  assert.equal(s.front.cell, walk(w, x, y, f).k);
  const back = openDirs(w, x, y).includes((f + 2) % 4) ? (f + 2) % 4
    : openDirs(w, x, y).find(d => d !== f);
  assert.equal(s.back.cell, walk(w, x, y, back).k);
  assert.ok(!s.front.exits.includes(key(x, y)) && !s.back.exits.includes(key(x, y)));
});

test("hero facing a wall turns to the first open direction", () => {
  const { w, x, y } = findCell((w, x, y) => {
    const o = openDirs(w, x, y);
    return o.length === 2 && o[0] !== 0 && !w.cell(x, y - 1);  // up is a wall, first open is not up
  });
  const s = pincerSpots(w, hero(x, y, 0));
  const [f, b] = openDirs(w, x, y);
  assert.equal(s.front.cell, walk(w, x, y, f).k);
  assert.equal(s.back.cell, walk(w, x, y, b).k);
});

test("dead end ahead: the dead end is the spot, no exits", () => {
  // any cell with an open direction whose walk ends in a dead end; face it
  const deadDir = (w, x, y) => openDirs(w, x, y).find(d => nOpen(w, walk(w, x, y, d).k) === 1);
  const { w, x, y } = findCell((w, x, y) => openDirs(w, x, y).length >= 2 && deadDir(w, x, y) !== undefined);
  const f = deadDir(w, x, y);
  const s = pincerSpots(w, hero(x, y, f));
  assert.equal(s.front.cell, walk(w, x, y, f).k);
  assert.equal(nOpen(w, s.front.cell), 1);
  assert.deepEqual(s.front.exits, []);
});

test("hero in a dead end facing out: back is the hero's cell", () => {
  const { w, x, y } = findCell((w, x, y) => openDirs(w, x, y).length === 1);
  const f = openDirs(w, x, y)[0];
  const s = pincerSpots(w, hero(x, y, f));
  assert.equal(s.front.cell, walk(w, x, y, f).k);
  assert.deepEqual(s.back, { cell: key(x, y), exits: [] });
});

test("walk on a junction-less loop stops at the bound", () => {
  // a 5x4 ring corridor (border open, inside walls): 14 cells, every one with
  // two open neighbours; bound = 20 cells
  const COLS = 5, ROWS = 4;
  const w = { COLS, ROWS,
    cell: (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS &&
      (x === 0 || y === 0 || x === COLS - 1 || y === ROWS - 1) };
  const s = pincerSpots(w, hero(2, 0, 1));            // top edge, facing right
  // the 20th cell clockwise from (3,0) is (3,3) after the 14-cell lap: (3,0)
  // .. lap .. back at (2,0) on step 14, then (3,0) 15, (4,0) 16, (4,1) 17,
  // (4,2) 18, (4,3) 19, (3,3) 20
  assert.equal(s.front.cell, walk(w, 2, 0, 1).k);
  assert.equal(s.front.cell, key(3, 3));
  assert.deepEqual(s.front.exits, []);
  assert.equal(s.back.cell, walk(w, 2, 0, 3).k);
  assert.deepEqual(s.back.exits, []);
});

// owned world, 5 ghosts placed by ghostSet; the expected holder of each slot
// is the nearest free non-commander joiner by a test-local BFS
function bfs(w, sx, sy){
  const d = new Map([[key(sx, sy), 0]]);
  let fr = [[sx, sy]];
  for (let s = 1; fr.length; s++){
    const nx = [];
    for (const [x, y] of fr)
      for (const [dx, dy] of DIRS){
        const k = key(x + dx, y + dy);
        if (!d.has(k) && w.cell(x + dx, y + dy)){ d.set(k, s); nx.push([x + dx, y + dy]); }
      }
    fr = nx;
  }
  return d;
}

test("assign: nearest to FRONT, then BACK, then exits, rest chase, commander chases", () => {
  const { w, x, y } = findCell((w, x, y) => {
    const o = openDirs(w, x, y);
    return w.ghosts.length === 5 && o.length === 2 && o[1] === o[0] + 2 &&
      nOpen(w, walk(w, x, y, o[0]).k) >= 3 && nOpen(w, walk(w, x, y, o[1]).k) >= 3;
  });
  const [b, f] = openDirs(w, x, y);
  const spots = pincerSpots(w, hero(x, y, f));
  const at = k => [(k / 1000) | 0, k % 1000];
  // ghost 0 (commander) sits ON the front jaw, ghosts 1 and 2 both one cell
  // from the front jaw (a tie -> 1), ghost 3 on the back jaw, ghost 4 on the
  // hero's cell
  const [fx, fy] = at(spots.front.cell), [bx, by] = at(spots.back.cell);
  const fn = openDirs(w, fx, fy).map(d => [fx + DIRS[d][0], fy + DIRS[d][1]]);
  w.ghostSet(0, fx, fy, 0, 0);
  w.ghostSet(1, fn[0][0], fn[0][1], 0, 0);
  w.ghostSet(2, fn[1][0], fn[1][1], 0, 0);
  w.ghostSet(3, bx, by, 0, 0);
  w.ghostSet(4, x, y, 0, 0);
  const out = assignPincer(w, spots, [4, 3, 2, 1, 0], 0);

  // the expected list, from the spec, by the test-local BFS
  const slots = [spots.front.cell, spots.back.cell, ...spots.front.exits, ...spots.back.exits];
  const free = [1, 2, 3, 4], holds = [];
  for (const k of slots){
    const d = bfs(w, ...at(k));
    let best = -1, bd = Infinity;
    for (const g of free){
      const v = d.get(key(Math.round(w.ghosts[g].x / 1000), Math.round(w.ghosts[g].y / 1000)));
      if (v !== undefined && v < bd){ bd = v; best = g; }
    }
    if (best < 0) continue;
    free.splice(free.indexOf(best), 1);
    holds.push({ ghost: best, act: "hold", cell: k });
  }
  const want = [{ ghost: 0, act: "chase", cell: null }, ...holds,
                ...free.map(g => ({ ghost: g, act: "chase", cell: null }))];
  assert.deepEqual(out, want);
  assert.deepEqual(out[0], { ghost: 0, act: "chase", cell: null });
  assert.deepEqual(out[1], { ghost: 1, act: "hold", cell: spots.front.cell });   // tie -> 1
  assert.deepEqual(out[2], { ghost: 3, act: "hold", cell: spots.back.cell });
  assert.equal(out.length, 5);
});

test("assign: an unreachable slot cell is skipped, its ghost goes on to the next", () => {
  // stub: a 7x1 corridor and a walled-off cell (3,2)
  const open = new Set([key(0, 0), key(1, 0), key(2, 0), key(3, 0), key(4, 0), key(5, 0),
                        key(6, 0), key(3, 2)]);
  const w = { COLS: 7, ROWS: 3, machine: MACH, cell: (x, y) => open.has(key(x, y)),
    ghosts: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 6000, y: 0 }] };
  const spots = { front: { cell: key(3, 2), exits: [] }, back: { cell: key(5, 0), exits: [key(0, 0)] } };
  assert.deepEqual(assignPincer(w, spots, [0, 1, 2], 2), [
    { ghost: 2, act: "chase", cell: null },
    { ghost: 1, act: "hold", cell: key(5, 0) },
    { ghost: 0, act: "hold", cell: key(0, 0) },
  ]);
  // no joiner left for a slot: the slot is skipped
  assert.deepEqual(assignPincer(w, spots, [2], 2), [{ ghost: 2, act: "chase", cell: null }]);
});

// Fix round 1: one ghost per distinct cell. Hand-built stub mazes; front,
// back and exits written as literal coordinates (not re-walked).
const stub = (rows, ghosts) => ({ COLS: rows[0].length, ROWS: rows.length, machine: MACH,
  cell: (x, y) => y >= 0 && y < rows.length && x >= 0 && x < rows[0].length && rows[y][x] === ".",
  ghosts: ghosts.map(([x, y]) => ({ x: x * 1000, y: y * 1000 })) });

test("assign: FRONT and BACK share an exit, only one ghost holds it", () => {
  // jaws (5,3) and (1,3) both lead up to the junction C = (3,1)
  const w = stub(["###.###",
                  "#.....#",
                  "#.###.#",
                  "#.....#",
                  "#.###.#"],
                 [[3, 3], [5, 3], [1, 3], [3, 1], [3, 0], [2, 1]]);
  const spots = pincerSpots(w, hero(3, 3, 1));
  assert.deepEqual(spots, {
    front: { cell: key(5, 3), exits: [key(3, 1), key(5, 4)] },
    back: { cell: key(1, 3), exits: [key(3, 1), key(1, 4)] },
  });
  // distinct cells: (5,3) (1,3) (3,1) (5,4) (1,4); ghost 4 (tie at 6 with 5 for
  // (5,4) -> 4) and ghost 5 take the next distinct spots, C is held once
  assert.deepEqual(assignPincer(w, spots, [0, 1, 2, 3, 4, 5], 0), [
    { ghost: 0, act: "chase", cell: null },
    { ghost: 1, act: "hold", cell: key(5, 3) },
    { ghost: 2, act: "hold", cell: key(1, 3) },
    { ghost: 3, act: "hold", cell: key(3, 1) },
    { ghost: 4, act: "hold", cell: key(5, 4) },
    { ghost: 5, act: "hold", cell: key(1, 4) },
  ]);
});

test("assign: FRONT == BACK, only one ghost holds it, the next takes the next spot, the rest chase", () => {
  // a ring with one junction J = (2,1) and a stub (2,0): both walks from the
  // hero reach J; each side's other exit loops back to J (dropped)
  const w = stub(["##.##",
                  ".....",
                  ".###.",
                  "....."],
                 [[2, 3], [2, 1], [1, 1], [3, 1]]);
  const spots = pincerSpots(w, hero(2, 3, 1));
  assert.deepEqual(spots, {
    front: { cell: key(2, 1), exits: [key(2, 0)] },
    back: { cell: key(2, 1), exits: [key(2, 0)] },
  });
  assert.deepEqual(assignPincer(w, spots, [0, 1, 2, 3], 0), [
    { ghost: 0, act: "chase", cell: null },
    { ghost: 1, act: "hold", cell: key(2, 1) },
    { ghost: 2, act: "hold", cell: key(2, 0) },     // tie at 2 with ghost 3 -> 2
    { ghost: 3, act: "chase", cell: null },
  ]);
});
