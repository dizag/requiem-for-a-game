// mission-plugin.test.mjs — economy plan (2026-11-21) Task 2: the mission
// plugin's package pickup, the hero's carries flag, the death drop and the
// relay's place / drop / clear / carry commands.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const MAPS = (await import("../src/config/maps.json", { with: { type: "json" } })).default;
const { carryOf, setCarry } = await import("../src/plugins/mission/index.js");
const { nearestFree, placeAt } = await import("../src/plugins/mission/parcels.js");

const keyXY = (k) => [Math.floor(k / 1000), k % 1000];
const keyOf = (x, y) => x * 1000 + y;
const cellOfHero = (w, h) => [Math.round(h.x / w.SCALE), Math.round(h.y / w.SCALE)];

// a started world on the default map (pacman-28x31), ghosts kept away, the
// reports array the page loop adds in Task 5
function world(seed = 3){
  const w = Core.createWorld({ seed });
  w.start(); w.stepTick();
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
  w.reports = [];
  return w;
}
// the first wall cell of the maze, row by row
function aWall(w){
  for (let y = 0; y < w.ROWS; y++) for (let x = 0; x < w.COLS; x++)
    if (!w.cell(x, y)) return [x, y];
  throw new Error("no wall");
}
// hero 0 on (x, y)'s centre, heading to an open neighbour: the next substep
// fires enterCell there
function stepOn(w, x, y){
  const d = w.DIRS.findIndex(v => w.cell(x + v[0], y + v[1]));
  w.setPos(0, x, y, d);
  w.stepTick();
}
// a package on the cell nearest to hero 0's cell (its own, when free)
function packageNearHero(w){
  const [x, y] = cellOfHero(w, w.heroes[0]);
  assert.equal(w.applyCmd(0, { k: "pkgPlace", x, y }), true);
  const [k] = [...w.parcels];
  return keyXY(k);
}

test("pkgPlace on a wall snaps to the nearest floor cell, same on two worlds", () => {
  const a = world(7), b = world(7);
  const [x, y] = aWall(a);
  assert.equal(a.applyCmd(0, { k: "pkgPlace", x, y }), true);
  assert.equal(b.applyCmd(0, { k: "pkgPlace", x, y }), true);
  assert.deepEqual([...a.parcels], [...b.parcels]);
  assert.equal(a.parcels.size, 1);
  const [px, py] = keyXY([...a.parcels][0]);
  assert.equal(a.cell(px, py), true);
  const r = a.reports.find(e => e.k === "pkgPlaced");
  assert.deepEqual(r, { k: "pkgPlaced", ref: x + "," + y, x: px, y: py });
  assert.equal(a.wireHash(), b.wireHash());
});

test("the free cell is never an item, a tower or a portal, nor the same cell twice", () => {
  const w = world(3);
  const [hx, hy] = cellOfHero(w, w.heroes[0]);
  const seen = new Set();
  for (let i = 0; i < 20; i++){
    const c = placeAt(w, hx, hy);
    assert.ok(c);
    const k = keyOf(c.x, c.y);
    assert.equal(seen.has(k), false);
    seen.add(k);
    // artifacts T7: no bomb box any more (the floor comes in Task 8)
    assert.equal(w.energ.has(k) || w.towerCells.includes(k), false);
    assert.ok(w.reach.has(c.y * w.COLS + c.x));
  }
  assert.equal(w.parcels.size, 20);
  // an energizer cell is not free: its nearest free cell is elsewhere
  const [ek] = [...w.energ];
  const [ex, ey] = keyXY(ek);
  const n = nearestFree(w, ex, ey);
  assert.notDeepEqual([n.x, n.y], [ex, ey]);
});

test("stepping on a package sets carry", () => {
  const w = world(3);
  const h = w.heroes[0];
  const [x, y] = packageNearHero(w);
  w.reports = [];
  stepOn(w, x, y);
  assert.equal(carryOf(w, h), 1);
  assert.equal(w.parcels.size, 0);
  const r = w.reports.find(e => e.k === "pkgTaken");
  assert.deepEqual(r, { k: "pkgTaken", seat: 0, x, y, drop: null });
});

test("a carrier taking a second package drops the first on a free neighbour", () => {
  const w = world(3);
  const h = w.heroes[0];
  const [x, y] = packageNearHero(w);
  setCarry(w, h, 1);
  w.reports = [];
  stepOn(w, x, y);
  assert.equal(carryOf(w, h), 1);
  assert.equal(w.parcels.size, 1);
  const [dk] = [...w.parcels];
  assert.notEqual(dk, keyOf(x, y));
  const [dx, dy] = keyXY(dk);
  assert.equal(Math.abs(dx - x) + Math.abs(dy - y), 1);
  const r = w.reports.find(e => e.k === "pkgTaken");
  assert.deepEqual(r.drop, keyXY(dk));
  assert.equal(r.x, x); assert.equal(r.y, y);
});

test("death drops the package on the death cell", () => {
  const w = world(3);
  const h = w.heroes[0];
  setCarry(w, h, 1);
  const [x, y] = cellOfHero(w, h);
  w.killHeroes([{ h, by: null }], false);
  assert.equal(w.parcels.has(keyOf(x, y)), true);
  assert.equal(carryOf(w, h), 0);
  assert.deepEqual(w.reports.find(e => e.k === "pkgDropped"), { k: "pkgDropped", seat: 0, x, y });
});

test("a death without a package drops nothing", () => {
  const w = world(3);
  const h = w.heroes[0];
  w.killHeroes([{ h, by: null }], false);
  assert.equal(w.parcels.size, 0);
  assert.equal(w.reports.some(e => e.k === "pkgDropped"), false);
});

test("pkgDrop drops at the hero's cell, alive or not", () => {
  const w = world(3);
  const h = w.heroes[0];
  setCarry(w, h, 1);
  h.alive = false;
  const [x, y] = cellOfHero(w, h);
  assert.equal(w.applyCmd(0, { k: "pkgDrop", seat: 0 }), true);
  assert.equal(w.parcels.has(keyOf(x, y)), true);
  assert.equal(carryOf(w, h), 0);
  assert.deepEqual(w.reports.find(e => e.k === "pkgDropped"), { k: "pkgDropped", seat: 0, x, y });
});

test("pkgClear removes it with no report", () => {
  const w = world(3);
  const [x, y] = packageNearHero(w);
  w.reports = [];
  assert.equal(w.applyCmd(0, { k: "pkgClear", x, y }), true);
  assert.equal(w.parcels.size, 0);
  assert.deepEqual(w.reports, []);
});

test("carry sets and clears the flag; on 1 reports carried", () => {
  const w = world(3);
  const h = w.heroes[1] ?? w.heroes[0];
  const seat = h.id;
  assert.equal(w.applyCmd(0, { k: "carry", seat, on: 1 }), true);
  assert.equal(carryOf(w, h), 1);
  assert.deepEqual(w.reports, [{ k: "carried", seat, alive: h.alive }]);
  w.reports = [];
  assert.equal(w.applyCmd(0, { k: "carry", seat, on: 0 }), true);
  assert.equal(carryOf(w, h), 0);
  assert.deepEqual(w.reports, []);
});

test("every check refuses a bad seat, a non-integer cell or a cell off the maze", () => {
  const w = world(3);
  const bad = [
    { k: "pkgPlace", x: 1.5, y: 1 }, { k: "pkgPlace", x: -1, y: 1 },
    { k: "pkgPlace", x: w.COLS, y: 1 }, { k: "pkgPlace", x: 1, y: w.ROWS },
    { k: "pkgPlace", x: "1", y: 1 },
    { k: "pkgClear", x: 1, y: 1.5 }, { k: "pkgClear", x: 1, y: -1 },
    { k: "pkgDrop", seat: -1 }, { k: "pkgDrop", seat: w.heroes.length }, { k: "pkgDrop", seat: 0.5 },
    { k: "carry", seat: w.heroes.length, on: 1 }, { k: "carry", seat: 0, on: 2 },
  ];
  const before = w.wireHash();
  for (const c of bad) assert.equal(w.applyCmd(0, c), false, JSON.stringify(c));
  assert.equal(w.applyCmd(w.heroes.length, { k: "pkgPlace", x: 1, y: 1 }), false);
  assert.equal(w.wireHash(), before);
});

test("package never spawns at random", () => {
  assert.equal(Object.hasOwn(MAPS.pickups, "package"), false);
  assert.equal(MAPS.pickupSets.package, "parcels");
  const w = world(3);
  const [x, y] = packageNearHero(w);
  const pk = keyOf(x, y);
  // artifacts T7: the bomb box spawn went with the bombs plugin (Task 8:
  // the floor); the energizer is the one random pickup now
  for (let i = 0; i < 50; i++){
    w.energ.clear();
    w.spawnEnerg();
    assert.equal(w.energ.has(pk), false);
    assert.deepEqual([...w.parcels], [pk]);
  }
});

test("checksum differs when carry differs", () => {
  const a = world(3), b = world(3);
  assert.equal(a.wireHash(), b.wireHash());
  setCarry(b, b.heroes[0], 1);
  assert.notEqual(a.layerSums().mission, b.layerSums().mission);
  assert.notEqual(a.wireHash(), b.wireHash());
  setCarry(b, b.heroes[0], 0);
  assert.equal(a.wireHash(), b.wireHash());
});

test("the mission layer travels in the snapshot", () => {
  const a = world(3);
  packageNearHero(a);
  setCarry(a, a.heroes[0], 1);
  const snap = a.serialize();
  const b = world(3);
  b.restore(snap);
  assert.deepEqual([...b.parcels], [...a.parcels]);
  assert.equal(carryOf(b, b.heroes[0]), 1);
  assert.equal(b.layerSums().mission, a.layerSums().mission);
});
