// artifacts-bombs-blast.test.mjs — artifacts plan Task 7 (ported from
// bombs-blast; bombs spec 2026-11-18 Task 4): the fuse, the
// same-tick chain reaction and the cross flame stopped by walls (Rulings
// 8–11). The map is weave (50x70, an open border corridor, the hero starts
// near the bottom); the cells are picked by reading the maze, the bombs in
// most tests are put straight into the layer.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = (await import("./fixtures/core.mjs")).onMap("weave");
const { artOf: bombsOf, packOf } = await import("../src/plugins/artifacts/layer.js");
const { addTo } = await import("../src/plugins/artifacts/pack.js");
const { CATALOG } = await import("../src/plugins/artifacts/catalog.js");
const { blastCells } = await import("../src/plugins/artifacts/blast.js");
const { INTENT } = await import("../src/core/units.js");
const { keyOf, keyXY } = await import("../src/core/machine/util.js");
const DROP = INTENT.indexOf("use");

// a started world, ghosts kept away, no box queued
function world(){
  const w = Core.createWorld({ seed: 3 });
  w.start(); w.stepTick();
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
  return w;
}
// the first cell (row by row, top half: far from the hero) where every
// [dx, open] of `pattern` holds for the cell dx to the east
function findRow(w, pattern){
  for (let y = 1; y < w.ROWS / 2; y++)
    for (let x = 1; x < w.COLS - 8; x++)
      if (w.cell(x, y) && pattern.every(([dx, open]) => w.cell(x + dx, y) === open)) return [x, y];
  throw new Error("no cell for the pattern");
}
const flameAt = (w, k) => bombsOf(w).flames.find(f => f.key === k);
// a bomb straight into the layer, with the next id
function put(w, x, y, fuse, by){
  const s = bombsOf(w);
  s.bombs.push({ id: s.nextBomb, key: keyOf(x, y), fuse, by });
  s.nextBomb += 1;
}
// hero h's pack holds n bombs, selected
function armed(w, h, n){
  addTo(packOf(w, h), CATALOG, "bombs", n);
  bombsOf(w).sel[h.id] = packOf(w, h).findIndex(s => s.type === "bombs");
}

test("blastCells: own cell + up to 3 per ray, stops before a wall", () => {
  const w = world();
  const R = w.numbers.BOMB_RANGE;
  // a horizontal corridor: walls N and S, 4 open to the east, one open then
  // a wall to the west
  let found = null;
  for (let y = 1; y < w.ROWS - 1 && !found; y++)
    for (let x = 2; x < w.COLS - 5 && !found; x++){
      const ok = w.cell(x, y) && !w.cell(x, y - 1) && !w.cell(x, y + 1) &&
        [1, 2, 3, 4].every(d => w.cell(x + d, y)) && w.cell(x - 1, y) && !w.cell(x - 2, y);
      if (ok) found = [x, y];
    }
  assert.ok(found, "a corridor cell exists on weave");
  const [x, y] = found;
  assert.equal(R, 3);
  assert.deepEqual(blastCells(w, keyOf(x, y), R),
    [keyOf(x, y), keyOf(x + 1, y), keyOf(x + 2, y), keyOf(x + 3, y), keyOf(x - 1, y)]);
});

test("blastCells at the map edge: no wrap, no throw", () => {
  const w = world();
  const R = w.numbers.BOMB_RANGE;
  for (const [x, y] of [[0, 0], [w.COLS - 1, w.ROWS - 1], [0, 10], [10, 0]]){
    assert.equal(w.cell(x, y), true, "weave's border is open");
    const cells = blastCells(w, keyOf(x, y), R);
    assert.equal(cells[0], keyOf(x, y));
    for (const k of cells){
      const [cx, cy] = keyXY(k);
      assert.ok(cx >= 0 && cx < w.COLS && cy >= 0 && cy < w.ROWS, "inside the map");
      assert.ok(Math.abs(cx - x) + Math.abs(cy - y) <= R, "no wrap to the far side");
      assert.equal(w.cell(cx, cy), true);
    }
  }
});

test("a bomb explodes exactly bombs.fuse ticks after the drop", () => {
  const w = world();
  const h = w.heroes[0];
  armed(w, h, 1);
  w.stepTick([DROP]);
  const [b] = bombsOf(w).bombs;
  assert.ok(b);
  for (let t = 1; t < w.numbers.BOMB_FUSE; t++) w.stepTick([0]);
  assert.deepEqual(bombsOf(w).bombs.map(x => x.fuse), [1]);
  assert.deepEqual(bombsOf(w).flames, []);
  w.stepTick([0]);
  assert.deepEqual(bombsOf(w).bombs, []);
  const f = flameAt(w, b.key);
  assert.deepEqual(f, { id: b.id, key: b.key, left: w.numbers.BOMB_FLAME, by: h.id });
});

test("flame lasts bombs.flame ticks, then the cells are clear", () => {
  const w = world();
  const [x, y] = findRow(w, [[1, true]]);
  put(w, x, y, 1, 0);
  w.stepTick();
  const n = bombsOf(w).flames.length;
  assert.ok(n > 1);
  for (let t = 1; t < w.numbers.BOMB_FLAME; t++){
    w.stepTick();
    assert.equal(bombsOf(w).flames.length, n, "tick " + t);
    assert.equal(flameAt(w, keyOf(x, y)).left, w.numbers.BOMB_FLAME - t);
  }
  w.stepTick();
  assert.deepEqual(bombsOf(w).flames, []);
});

test("chain: a bomb inside another's ray explodes in the same tick", () => {
  const w = world();
  // B two cells east of A; its flame reaches 5 east of A (beyond A's 3)
  const [x, y] = findRow(w, [[1, true], [2, true], [3, true], [4, true], [5, true]]);
  put(w, x, y, 1, 0);
  put(w, x + 2, y, 30, 1);
  w.stepTick();
  assert.deepEqual(bombsOf(w).bombs, []);
  assert.ok(flameAt(w, keyOf(x + 5, y)), "B's ray burns");
  assert.equal(flameAt(w, keyOf(x + 5, y)).by, 1);
  // E1 is hit by A, then by B: the later bomb's id and by
  assert.equal(flameAt(w, keyOf(x + 1, y)).by, 1);
  assert.equal(flameAt(w, keyOf(x + 1, y)).id, 1);
});

test("no chain through a wall: a bomb behind a wall keeps its fuse", () => {
  const w = world();
  const [x, y] = findRow(w, [[1, false], [2, true]]);
  put(w, x, y, 1, 0);
  put(w, x + 2, y, 30, 1);
  w.stepTick();
  assert.deepEqual(bombsOf(w).bombs, [{ id: 1, key: keyOf(x + 2, y), fuse: 29, by: 1 }]);
  assert.equal(flameAt(w, keyOf(x + 2, y)), undefined);
});

test("overlap: a cell hit twice restarts its flame time and takes the later bomb's id and by", () => {
  const w = world();
  const F = w.numbers.BOMB_FLAME, LATER = 3;
  // A at x (by 0) with an open cell west; B later on A's east end x+3 (by 1)
  const [x, y] = findRow(w, [[-1, true], [1, true], [2, true], [3, true]]);
  put(w, x, y, 1, 0);
  w.stepTick();
  put(w, x + 3, y, LATER, 1);
  for (let t = 0; t < LATER; t++) w.stepTick();
  assert.deepEqual(bombsOf(w).bombs, []);
  assert.deepEqual(flameAt(w, keyOf(x + 1, y)), { id: 1, key: keyOf(x + 1, y), left: F, by: 1 });
  assert.deepEqual(flameAt(w, keyOf(x, y)), { id: 1, key: keyOf(x, y), left: F, by: 1 });
  // A only: its west cell, burnt down LATER ticks
  assert.deepEqual(flameAt(w, keyOf(x - 1, y)), { id: 0, key: keyOf(x - 1, y), left: F - LATER, by: 0 });
});

test("dots, energizers and towers are untouched by flame", () => {
  const w = world();
  const [x, y] = findRow(w, [[1, true], [2, true], [3, true]]);
  w.energ.add(keyOf(x + 1, y));
  w.dots.add(keyOf(x + 3, y));
  const [tx, ty] = keyXY(w.towerCells[0]);
  put(w, x, y, 1, 0);
  put(w, tx, ty, 1, 0);
  const cells = [...blastCells(w, keyOf(x, y), w.numbers.BOMB_RANGE),
                 ...blastCells(w, w.towerCells[0], w.numbers.BOMB_RANGE)];
  const has = () => cells.map(k => [w.dots.has(k), w.energ.has(k)]);
  const before = has(), towers = w.towerCells.slice();
  w.stepTick();
  assert.ok(flameAt(w, keyOf(x + 2, y)) && flameAt(w, w.towerCells[0]), "the cells burn");
  assert.deepEqual(has(), before);
  assert.deepEqual(w.towerCells, towers);
});

test("restore mid-fuse and mid-flame continues with the same wireHash sequence", () => {
  // A: a bomb that blows at tick ~25 (mid-flame at 30) and drops at 10 and
  // 20 (mid-fuse at 30); B restores A's snapshot at tick 30
  const SNAP = 30, END = 120;
  const frame = t => [t === 10 || t === 20 ? DROP : 0];
  const a = world();
  const [x, y] = findRow(a, [[1, true]]);
  put(a, x, y, 25, 0);
  armed(a, a.heroes[0], 2);
  let snap = null, b = null;
  const hashA = [], hashB = [];
  for (let t = 0; t < END; t++){
    if (t === SNAP){
      snap = a.serialize();
      assert.ok(bombsOf(a).bombs.length > 0 && bombsOf(a).flames.length > 0, "mid-fuse and mid-flame");
      b = Core.createWorld({ seed: 3 });
      b.restore(snap);
    }
    a.stepTick(frame(t));
    hashA.push(a.wireHash());
    if (b){ b.stepTick(frame(t)); hashB.push(b.wireHash()); }
  }
  assert.deepEqual(hashB, hashA.slice(SNAP));
});
