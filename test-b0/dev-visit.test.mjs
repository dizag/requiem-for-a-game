// dev-visit.test.mjs — the ?dev=visit bot (src/app/dev-visit.js), siege
// Task 15 fix round 1. Captured in the owned gate (test-b0-owned.py V1e, a
// red run): the bot walked hero 1 back and forth for 600+ ticks at the edge
// of an aggressive patrol's area and never came within the patrol's BFS
// range. Its pick flipped with the patrolling ghost's Manhattan distance:
// <= 6 -> the ghost's cell (a path one way), 7 -> the area's middle (a path
// the other way). The maze below is that run's, cut out around hero 1
// (x 9..37, y 25..45, as the run dumped it; the rest is wall); the region is the panel's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createVisitPolicy } from "../src/app/dev-visit.js";

const X0 = 9, Y0 = 25;
const ROWS_TXT = [            // y 25..45, x 9..37
  "..#.#.....#.....#.#.#...#....",
  "###.#.###.#####.#.#.#####.###",
  "#...#...#.......#.#.........#",
  "#.###.#.#########.#########.#",
  "#...#.#.....#.....#..........",
  "#.#.#.#.###.#.###.#.#########",
  "..#.#.#...#.#.....#.#...#...#",
  "###.#.#.#.#.#.#####.#.#.#.#.#",
  "....#.....#...#...#...#.#.#..",
  "#.###.#####.###.#.#####.#.#.#",
  "..#...#.....#...#.....#...#..",
  "###.###.#.###.#.#####.###.###",
  "..#...#.#.....#.#...#...#....",
  "#.#.#.#.#######.#.#.#.#.#####",
  "#...#.#.#.....#...#...#.....#",
  "#.###.#.#.#.#.#.###.#######.#",
  "#.....#.#...#.....#.#.....#.#",
  "#####.#.#.#######.#.#.###.#.#",
  "#.....#.#.#.........#...#...#",
  "#.#.###.#.#.###.#######.#####",
  "#.#.....#.#.#...#.......#....",
];
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

function world(gx){
  const COLS = 40, ROWS = 46;
  const cell = (x, y) => {
    const r = ROWS_TXT[y - Y0];
    return !!r && x >= X0 && x - X0 < r.length && r[x - X0] === ".";
  };
  return {
    mode: "owned", state: "play", SCALE: 1000, COLS, ROWS, cell,
    heroes: [{ id: 0, alive: true, moving: false, x: 34000, y: 37000, h: 0 },
             { id: 1, alive: true, moving: true, x: 23000, y: 35000, h: 3 }],
    ghosts: [{ ci: 0, eaten: false, x: gx * 1000, y: 31000 }],
    tpl: [{ kind: "ghost.patrol", region: [24, 31, 27, 36], onDetect: "aggressive", range: 8 }],
  };
}
// BFS steps between two open cells of w
function steps(w, ax, ay, bx, by){
  const seen = new Map([[ay * w.COLS + ax, 0]]), q = [[ax, ay]];
  for (let i = 0; i < q.length; i++){
    const [x, y] = q[i], d = seen.get(y * w.COLS + x);
    if (x === bx && y === by) return d;
    for (const [dx, dy] of DIRS){
      const nx = x + dx, ny = y + dy, k = ny * w.COLS + nx;
      if (w.cell(nx, ny) && !seen.has(k)){ seen.set(k, d + 1); q.push([nx, ny]); }
    }
  }
  return Infinity;
}

test("the captured maze: hero 1 sits out of the patrol's BFS range, the ghost's corridor is one way", () => {
  const w = world(24);
  assert.ok(w.cell(23, 35) && w.cell(24, 31) && w.cell(26, 31));
  assert.ok(steps(w, 24, 31, 23, 35) > 8, "the patrol does not see hero 1 from there");
});

test("once at a patrolling ghost, the bot keeps to it: no flip as the ghost walks its corridor", () => {
  const bot = createVisitPolicy({ seat: 1 });
  // the ghost walks x 24 -> 26 -> 24 -> 26 (its in-region corridor); hero 1
  // stays put (the bot is polled at the same cell): every answer must be the
  // first step toward the ghost, never toward the area's middle
  const near = bot(world(24))[0].d;
  const w1 = world(24), d1 = steps(w1, 23 + DIRS[near][0], 35 + DIRS[near][1], 24, 31);
  assert.ok(d1 < steps(w1, 23, 35, 24, 31), "the first answer heads to the ghost");
  for (const gx of [25, 26, 25, 24, 26]){
    const d = bot(world(gx))[0].d;
    assert.equal(d, near, "ghost at x " + gx + ": the bot turned to " + d + " (was " + near + ")");
  }
});
