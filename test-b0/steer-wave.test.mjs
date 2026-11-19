// steer-wave.test.mjs — the ghost's path search (ghost-steer.js) stops its
// wave once it has numbered the ghost's neighbours, and one wave per
// (target, depth) can be shared by every ghost that steers to it (fields).
// The choices must be exactly those of the old full-maze wave: the old
// search is kept here as the reference and both run on the real maps.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { steerToward, stepToward, steerAway } from "../src/core/controllers/ghost-steer.js";
import { SCALE, DIRS, CELL_KEY, UNREACHED } from "../src/core/units.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// ---- the old search, verbatim in behaviour (the reference) ----
const key = (x, y) => x * CELL_KEY + y;
function oldField(sx, sy, maxDepth, maze){
  const dist = new Map([[key(sx, sy), 0]]);
  let frontier = [[sx, sy]];
  for (let d = 0; d < maxDepth && frontier.length; d++){
    const next = [];
    for (const [x, y] of frontier)
      for (const [dx, dy] of DIRS){
        const nx = x + dx, ny = y + dy, k = key(nx, ny);
        if (!dist.has(k) && maze.open(nx, ny)){ dist.set(k, d + 1); next.push([nx, ny]); }
      }
    frontier = next;
  }
  return dist;
}
function around(g, maze){
  const gx = Math.round(g.x / SCALE), gy = Math.round(g.y / SCALE);
  const exits = [];
  DIRS.forEach(([dx, dy], d) => { if (maze.open(gx + dx, gy + dy)) exits.push([gx + dx, gy + dy, d]); });
  const bk = DIRS[g.h];
  const cand = exits.filter(o => o[0] !== gx - bk[0] || o[1] !== gy - bk[1]);
  return { exits, cand: cand.length ? cand : exits };
}
function nearestIn(field, list){
  let pick = -1, best = Infinity;
  for (const o of list){ const dd = field.get(key(o[0], o[1])); if (dd !== undefined && dd < best){ best = dd; pick = o[2]; } }
  return pick;
}
const OLD = {
  stepToward: (g, t, maze, depth) => nearestIn(oldField(t.x, t.y, depth, maze), around(g, maze).cand),
  steerToward: (g, t, maze, depth) => {
    const { exits, cand } = around(g, maze);
    const adj = exits.find(o => o[0] === t.x && o[1] === t.y);
    if (adj) return adj[2];
    const f = oldField(t.x, t.y, depth, maze);
    const d = nearestIn(f, cand);
    return d >= 0 ? d : nearestIn(f, exits);
  },
  steerAway: (g, from, maze, depth) => {
    const f = oldField(from.x, from.y, depth, maze);
    let best = -Infinity, pick = -1;
    for (const o of around(g, maze).cand){
      const dd = f.get(key(o[0], o[1])); const v = dd === undefined ? UNREACHED : dd;
      if (v > best){ best = v; pick = o[2]; }
    }
    return pick;
  },
};

// ---- the real maps: '#' is a wall, out of bounds is a wall ----
function mapMaze(file){
  const rows = fs.readFileSync(path.join(ROOT, "mazes", file), "utf8").split("\n")
    .map(r => r.replace(/\r$/, "")).filter(r => r.trim() !== "" && r[0] !== ";");
  const open = (x, y) => y >= 0 && y < rows.length && x >= 0 && x < rows[y].length && rows[y][x] !== "#";
  const cells = [];
  rows.forEach((r, y) => [...r].forEach((c, x) => { if (c !== "#") cells.push([x, y]); }));
  return { open, cells };
}
// a counting maze: how many times the search asked open()
const counting = (m) => { const c = { n: 0, open: (x, y) => { c.n++; return m.open(x, y); } }; return c; };
// deterministic picks (no Math.random: the same cases every run)
function lcg(seed){ let s = seed >>> 0; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }

const MAPS = ["pacman-28x31.txt", "weave-50x70.txt"];
const FNS = ["stepToward", "steerToward", "steerAway"];
const NEW = { stepToward, steerToward, steerAway };

for (const file of MAPS){
  const m = mapMaze(file);
  const all = m.cells.length;
  test("wave: same choices as the full-maze wave, " + file, () => {
    const r = lcg(7);
    const pick = () => m.cells[(r() * m.cells.length) | 0];
    for (let i = 0; i < 400; i++){
      const [gx, gy] = pick(), [tx, ty] = pick();
      const g = { x: gx * SCALE, y: gy * SCALE, h: (r() * 4) | 0 };
      const t = { x: tx, y: ty };
      for (const depth of [12, 49, all])
        for (const fn of FNS)
          assert.equal(NEW[fn](g, t, m, depth), OLD[fn](g, t, m, depth),
            fn + " ghost " + gx + "," + gy + " target " + tx + "," + ty + " depth " + depth);
    }
  });

  test("wave: a shared wave gives the same choices to many ghosts, " + file, () => {
    const r = lcg(11);
    const pick = () => m.cells[(r() * m.cells.length) | 0];
    for (let i = 0; i < 60; i++){
      const [tx, ty] = pick(), t = { x: tx, y: ty };
      const fields = new Map();
      for (let j = 0; j < 8; j++){
        const [gx, gy] = pick();
        const g = { x: gx * SCALE, y: gy * SCALE, h: (r() * 4) | 0 };
        for (const fn of FNS)
          assert.equal(NEW[fn](g, t, m, all, fields), OLD[fn](g, t, m, all),
            "shared " + fn + " ghost " + gx + "," + gy + " target " + tx + "," + ty);
      }
    }
  });

  test("wave: stops near the ghost instead of filling the maze, " + file, () => {
    // ghost two cells from the target: the wave needs only a few rings
    const [tx, ty] = m.cells.find(([x, y]) => m.open(x + 2, y) && m.open(x + 1, y));
    const g = { x: (tx + 2) * SCALE, y: ty * SCALE, h: 1 };
    const c = counting(m);
    stepToward(g, { x: tx, y: ty }, c, all);
    assert.ok(c.n < 200, "asked open() " + c.n + " times");
  });
}

test("wave: a shared wave is numbered once for many ghosts", () => {
  const m = mapMaze("weave-50x70.txt");
  const t = { x: m.cells[0][0], y: m.cells[0][1] };
  const ghosts = m.cells.slice(-6).map(([x, y]) => ({ x: x * SCALE, y: y * SCALE, h: 0 }));
  const alone = counting(m), shared = counting(m), fields = new Map();
  for (const g of ghosts){ stepToward(g, t, alone, m.cells.length); stepToward(g, t, shared, m.cells.length, fields); }
  assert.ok(shared.n * 3 < alone.n, "shared " + shared.n + " vs alone " + alone.n);
});
