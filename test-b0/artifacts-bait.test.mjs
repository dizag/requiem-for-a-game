// artifacts-bait.test.mjs — ghost-command Task 2: the bait, a real pile on
// the floor owned by the maze. Relay-only baitSet / baitClear / packTake,
// reports baitBack / baitTook, taken like any pile, seen by the owner.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { artOf, packOf, artifactsLayer } = await import("../src/plugins/artifacts/layer.js");
const { baitOf } = await import("../src/plugins/artifacts/bait.js");
const artifacts = (await import("../src/plugins/artifacts/index.js")).default;
const view = await import("../src/plugins/artifacts/view.js");
const { CATALOG } = await import("../src/plugins/artifacts/catalog.js");
const { keyOf, keyXY } = await import("../src/core/machine/util.js");
const { RELAY_ONLY } = await import("../src/adapters/net-relay/relay-protocol.js");
const LIMITS = (await import("node:module")).createRequire(import.meta.url)("../server/config/relay-limits.cjs");

const floorOf = (w) => artOf(w).floor;
const terrainAt = (w, x, y) => (w.at(x, y).find(([l]) => l === "terrain") ?? [])[1];

function world(opts = {}){
  const w = Core.createWorld({ seed: 3, numbers: { ART_ON_MAP: 0 }, nHeroes: 2, ...opts });
  w.start(); w.stepTick();
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
  w.reports = [];
  return w;
}
function plainCells(w, n){
  const out = [];
  for (let y = 1; y < w.ROWS - 1 && out.length < n; y++)
    for (let x = 1; x < w.COLS - 1 && out.length < n; x++){
      const k = keyOf(x, y);
      if (terrainAt(w, x, y) !== "floor" || !w.reach.has(y * w.COLS + x)) continue;
      if (w.at(x, y).some(([l]) => l === "item") || w.towerCells.includes(k)) continue;
      if (w.DIRS.some(([dx, dy]) => w.cell(x + dx, y + dy))) out.push(k);
    }
  return out;
}
function onCell(w, i, k){
  const [x, y] = keyXY(k);
  const d = w.DIRS.findIndex(([dx, dy]) => w.cell(x + dx, y + dy));
  w.setPos(i, x, y, d);
}
const bset = (w, k, type = "bombs", extra = {}) => {
  const [x, y] = keyXY(k);
  return w.applyCmd(0, { k: "baitSet", type, count: 1, left: null, hp: null, x, y, ...extra });
};
const reps = (w, kind) => w.reports.filter(r => r.k === kind);

test("baitSet puts one bait pile", () => {
  const w = world();
  const [a] = plainCells(w, 1);
  assert.equal(baitOf(w), null);
  assert.equal(bset(w, a), true);
  assert.deepEqual(baitOf(w), { key: a, x: keyXY(a)[0], y: keyXY(a)[1] });
  assert.equal(floorOf(w).length, 1);
  assert.equal(floorOf(w)[0].bait, 1);
  assert.equal(w.kindAt(a), "artifact");
});

test("baitSet refuses a bad left or hp", () => {
  const w = world();
  const [a] = plainCells(w, 1);
  for (const c of [{ left: "x" }, { hp: 1.5 }, { left: -1 }, { hp: "3" }])
    assert.equal(bset(w, a, "shield", c), false, JSON.stringify(c));
  assert.equal(bset(w, a, "shield", { left: 5, hp: 2 }), true);
});

test("a reset or a capture keeps the bait, clears other piles", () => {
  for (const hook of ["onReset", "onOwned"]){
    const w = world();
    const [a, b] = plainCells(w, 2);
    bset(w, a);
    floorOf(w).push({ key: b, type: "bombs", count: 1, left: null, hp: null });
    const bait = baitOf(w);
    artifacts.hooks[hook](w);
    assert.deepEqual(baitOf(w), bait, hook);
    assert.equal(floorOf(w).length, 1, hook);
  }
});

test("baitSet check refuses bad input", () => {
  const w = world();
  const [a] = plainCells(w, 1);
  const [x, y] = keyXY(a);
  for (const c of [{ type: "nope" }, { count: 2 }, { x: 1.5 }])
    assert.equal(w.applyCmd(0, { k: "baitSet", type: "bombs", count: 1, left: null, hp: null, x, y, ...c }),
      false, JSON.stringify(c));
  assert.equal(baitOf(w), null);
});

test("baitSet off the map is given back, not dropped", () => {
  const w = world();
  for (const c of [{ x: -1 }, { y: w.ROWS }, { x: w.COLS }]) {
    w.reports = [];
    const [a] = plainCells(w, 1);
    const [x, y] = keyXY(a);
    assert.notEqual(w.applyCmd(0, { k: "baitSet", type: "shield", count: 1, left: 40, hp: 1, x, y, ...c }), false);
    assert.equal(baitOf(w), null);
    assert.deepEqual(reps(w, "baitBack"), [{ k: "baitBack", type: "shield", count: 1, left: 40, hp: 1, ref: "0" }], JSON.stringify(c));
  }
});

test("a second baitSet returns the first", () => {
  const w = world();
  const [a, b] = plainCells(w, 2);
  bset(w, a, "bombs");
  w.reports = [];
  bset(w, b, "shield", { left: 50, hp: 2 });
  assert.equal(baitOf(w).key, b);
  assert.equal(floorOf(w).length, 1);
  assert.deepEqual(reps(w, "baitBack"), [{ k: "baitBack", type: "bombs", count: 1, left: null, hp: null, ref: "0" }]);
});

test("baitSet on an occupied cell returns the same item", () => {
  const w = world();
  const [a, b] = plainCells(w, 2);
  floorOf(w).push({ key: a, type: "jump", count: 1, left: null, hp: null });
  bset(w, a, "shield", { left: 40, hp: 1 });
  assert.equal(baitOf(w), null);
  assert.equal(floorOf(w).length, 1);
  assert.deepEqual(reps(w, "baitBack"), [{ k: "baitBack", type: "shield", count: 1, left: 40, hp: 1, ref: "0" }]);
  // a wall cell
  w.reports = [];
  let wall = null;
  for (let x = 0; x < w.COLS && wall === null; x++) if (terrainAt(w, x, 0) !== "floor") wall = keyOf(x, 0);
  bset(w, wall, "bombs");
  assert.equal(baitOf(w), null);
  assert.equal(reps(w, "baitBack")[0].type, "bombs");
  // an occupied cell with a bait already set: the old one goes back too
  bset(w, b, "bombs");
  w.reports = [];
  bset(w, a, "shield", { left: 40, hp: 1 });
  assert.equal(reps(w, "baitBack").length, 2);
  // two baitBack of one tick: two refs, so two relay keys (final review I1)
  assert.deepEqual(reps(w, "baitBack").map(r => [r.type, r.ref]), [["bombs", "0"], ["shield", "1"]]);
  assert.equal(baitOf(w), null);
});

test("baitClear removes the bait and reports", () => {
  const w = world();
  const [a] = plainCells(w, 1);
  assert.equal(w.applyCmd(0, { k: "baitClear" }), true);
  assert.deepEqual(w.reports, []);
  bset(w, a, "shield", { left: 9, hp: 2 });
  w.reports = [];
  w.applyCmd(0, { k: "baitClear" });
  assert.equal(baitOf(w), null);
  assert.deepEqual(floorOf(w), []);
  assert.deepEqual(w.reports, [{ k: "baitBack", type: "shield", count: 1, left: 9, hp: 2, ref: "0" }]);
});

test("a hero takes the bait like any pile", () => {
  for (const seat of [0, 1]){
    const w = world();
    const [a] = plainCells(w, 1);
    bset(w, a, "bombs");
    onCell(w, seat, a);
    w.stepTick();
    assert.deepEqual(packOf(w, w.heroes[seat]).map(s => [s.type, s.count]), [["bombs", 1]]);
    assert.equal(baitOf(w), null);
  }
});

const give = (w, seat, slots) => { const h = w.heroes[seat]; artOf(w).pack[h.id] = slots; };
const sl = (type, count, extra = {}) => ({ type, count, left: null, hp: null, on: false, ...extra });
const take = (w, seat, type) => w.applyCmd(0, { k: "packTake", seat, type });

test("packTake takes one piece", () => {
  const w = world();
  give(w, 0, [sl("bombs", 2)]);
  assert.equal(take(w, 0, "bombs"), true);
  assert.equal(packOf(w, w.heroes[0])[0].count, 1);
  const f = CATALOG.types.bombs;
  assert.deepEqual(reps(w, "baitTook"),
    [{ k: "baitTook", seat: 0, type: "bombs", left: f.durTicks ?? null, hp: null, ref: "0" }]);
  w.reports = [];
  take(w, 0, "bombs");
  assert.deepEqual(packOf(w, w.heroes[0]), []);
  assert.equal(reps(w, "baitTook").length, 1);
});

test("packTake of the last piece carries the slot's left and hp", () => {
  const w = world();
  give(w, 1, [sl("shield", 1, { left: 33, hp: 2 })]);
  take(w, 1, "shield");
  assert.deepEqual(reps(w, "baitTook"), [{ k: "baitTook", seat: 1, type: "shield", left: 33, hp: 2, ref: "0" }]);
});

test("two packTake of one seat in one tick: two baitTook with two refs (final review I1)", () => {
  const w = world();
  give(w, 0, [sl("bombs", 3)]);
  take(w, 0, "bombs"); take(w, 0, "bombs");
  assert.deepEqual(reps(w, "baitTook").map(r => r.ref), ["0", "1"]);
});

test("packTake does nothing without the type or on an on slot", () => {
  const w = world();
  give(w, 0, [sl("shield", 2, { left: 33, hp: 2, on: true })]);
  assert.equal(take(w, 0, "bombs"), true);
  assert.equal(take(w, 0, "shield"), true);
  assert.equal(packOf(w, w.heroes[0])[0].count, 2);
  assert.deepEqual(w.reports, []);
  assert.equal(take(w, 5, "bombs"), false);
  assert.equal(take(w, 0, "nope"), false);
});

test("the ordinary pack report follows a packTake", () => {
  const w = world();
  give(w, 0, [sl("bombs", 2)]);
  w.beginTick(); w.stepTick();
  w.reports = [];
  take(w, 0, "bombs");
  w.beginTick(); w.stepTick();
  const p = reps(w, "pack").find(r => r.seat === 0);
  assert.ok(p);
  assert.equal(p.pack[0].count, 1);
});

test("serialize / restore keep bait; checksum moves with it", () => {
  const w = world();
  const [a] = plainCells(w, 1);
  const before = artifactsLayer.checksum(w);
  bset(w, a);
  const snap = artifactsLayer.serialize(w);
  assert.equal(snap.floor[0].bait, 1);
  assert.notEqual(artifactsLayer.checksum(w), before);
  const v = world();
  artifactsLayer.check(v, JSON.parse(JSON.stringify(snap)));
  artifactsLayer.restore(v, JSON.parse(JSON.stringify(snap)));
  assert.equal(baitOf(v).key, a);
  assert.equal(artifactsLayer.checksum(v), artifactsLayer.checksum(w));
  // a plain pile has no bait key (an old record hashes the same)
  const p = world();
  floorOf(p).push({ key: a, type: "bombs", count: 1, left: null, hp: null });
  assert.equal("bait" in artifactsLayer.serialize(p).floor[0], false);
});

test("the view shows bait to the owner and a commander, not to a foreign hero", () => {
  const w = world();
  w.ownerSeat = 0;
  const [a] = plainCells(w, 1);
  bset(w, a);
  const [x, y] = keyXY(a);
  assert.equal(view.viewData(w, 0).floor[0].bait, true);
  assert.equal(view.viewData(w, null).floor[0].bait, true);
  assert.equal(view.viewData(w, 7).floor[0].bait, true);
  assert.equal("bait" in view.viewData(w, 1).floor[0], false);
  assert.equal(view.viewData(w, 1).floor[0].x, x);
  assert.equal(view.viewData(w, 1).floor[0].y, y);
  // a plain pile never carries it
  const p = world();
  p.ownerSeat = 0;
  floorOf(p).push({ key: a, type: "bombs", count: 1, left: null, hp: null });
  assert.equal("bait" in view.viewData(p, 0).floor[0], false);
});

test("the page may not send the bait commands", () => {
  for (const k of ["baitSet", "baitClear", "packTake"]){
    assert.equal(RELAY_ONLY.has(k), true, k);
    assert.equal(LIMITS.RELAY_ONLY.has(k), true, k);
  }
});
