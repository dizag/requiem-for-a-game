// bombs-paid.test.mjs — economy plan (2026-11-21) Task 3: paid bombs in the
// bombs layer (they survive onReset / onOwned and are spent after the box
// bombs) and the relay's kit / give commands (mission plugin, written
// through the bombs helpers, pre-flight F20).
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const bombs = (await import("../src/plugins/bombs/index.js")).default;
const { bombsOf, stockOf, paidOf } = await import("../src/plugins/bombs/index.js");
const { INTENT } = await import("../src/core/units.js");
const DROP = INTENT.indexOf("drop");
// artifacts T1: the cap is the catalog's bombs max (10; was bombs.max 3)
const { CATALOG } = await import("../src/plugins/artifacts/catalog.js");
const MAX = CATALOG.types.bombs.max;

const keyXY = (k) => [Math.floor(k / 1000), k % 1000];
const rescueOf = (w, h) => w.layerState.mission.rescue[h.id] ?? 0;

// a started two-hero world, ghosts kept away, the reports array the page
// loop adds in Task 5
function world(seed = 4){
  const w = Core.createWorld({ seed, nHeroes: 2 });
  w.start(); w.stepTick([0, 0]);
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
  w.reports = [];
  return w;
}
// hero 0 on the box cell's centre, moving to an open neighbour
function onBox(w){
  const [k] = w.bombBox;
  const [x, y] = keyXY(k);
  const d = w.DIRS.findIndex(v => w.cell(x + v[0], y + v[1]));
  w.setPos(0, x, y, d);
}

test("onReset keeps paid bombs, wipes box bombs", () => {
  for (const hook of ["onReset", "onOwned"]){
    const w = world();
    const h = w.heroes[0];
    bombsOf(w).stock[h.id] = 2;
    bombsOf(w).paid[h.id] = 1;
    bombs.hooks[hook](w);
    assert.equal(stockOf(w, h), 0, hook);
    assert.equal(paidOf(w, h), 1, hook);
    assert.deepEqual(bombsOf(w).bombs, [], hook);
  }
});

test("a hero with only paid bombs is armed", () => {
  const w = world();
  const h = w.heroes[0];
  bombsOf(w).paid[h.id] = 1;
  w.stepTick([DROP, 0]);
  assert.equal(bombsOf(w).bombs.length, 1);
  assert.equal(paidOf(w, h), 0);
});

test("box bombs are spent before paid, and only a paid spend reports", () => {
  const w = world();
  const h = w.heroes[0];
  bombsOf(w).stock[h.id] = 1;
  bombsOf(w).paid[h.id] = 1;
  w.stepTick([DROP, 0]);
  assert.equal(stockOf(w, h), 0);
  assert.equal(paidOf(w, h), 1);
  assert.deepEqual(w.reports, []);
  bombsOf(w).bombs = [];                    // the cell is free again
  w.stepTick([DROP, 0]);
  assert.equal(paidOf(w, h), 0);
  assert.deepEqual(w.reports.filter(r => r.k === "spent"),
                   [{ k: "spent", seat: h.id, item: "bomb", ref: "bomb" }]);
  assert.equal(w.reports.length, 1);
});

test("box pickup never lifts the total over the bombs max", () => {
  const w = Core.createWorld({ seed: 3 });
  w.start(); w.stepTick();
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
  const h = w.heroes[0];
  bombsOf(w).paid[h.id] = MAX - 1;
  onBox(w);
  w.stepTick();
  assert.equal(w.bombBox.size, 0);
  assert.equal(stockOf(w, h), 1);
  assert.equal(stockOf(w, h) + paidOf(w, h), MAX);
});

test("give over the cap reports capped with the cut", () => {
  const w = world();
  const h = w.heroes[0];
  bombsOf(w).paid[h.id] = MAX - 1;
  assert.equal(w.applyCmd(0, { k: "give", seat: 0, bombs: 3, rescue: 0 }), true);
  assert.equal(paidOf(w, h), MAX);
  assert.deepEqual(w.reports, [{ k: "capped", seat: 0, item: "bomb", ref: "bomb", n: 2 }]);
});

test("give caps rescue at shop.rescueMax and reports the cut", () => {
  const w = world();
  const h = w.heroes[1];
  const max = w.numbers.SHOP_RESCUE_MAX;
  assert.equal(w.applyCmd(0, { k: "give", seat: 1, bombs: 0, rescue: max + 2 }), true);
  assert.equal(rescueOf(w, h), max);
  assert.deepEqual(w.reports, [{ k: "capped", seat: 1, item: "rescue", ref: "rescue", n: 2 }]);
});

test("kit is absolute", () => {
  const w = world();
  const h = w.heroes[0];
  bombsOf(w).paid[h.id] = 2;
  assert.equal(w.applyCmd(0, { k: "kit", seat: 0, bombs: 1, rescue: 2 }), true);
  assert.equal(paidOf(w, h), 1);
  assert.equal(rescueOf(w, h), 2);
  assert.equal(w.applyCmd(0, { k: "kit", seat: 0, bombs: 0, rescue: 0 }), true);
  assert.equal(paidOf(w, h), 0);
  assert.equal(rescueOf(w, h), 0);
  assert.deepEqual(w.reports, []);
});

test("kit and give refuse negative or non-integer counts and a bad seat", () => {
  const w = world();
  const bad = [
    { bombs: -1, rescue: 0 }, { bombs: 0, rescue: -1 }, { bombs: 1.5, rescue: 0 },
    { bombs: 0, rescue: "1" }, { bombs: 0 }, { bombs: 0, rescue: 0, seat: 9 },
  ];
  for (const k of ["kit", "give"])
    for (const c of bad)
      assert.equal(w.applyCmd(0, { k, seat: 0, ...c }), false, k + " " + JSON.stringify(c));
  assert.equal(paidOf(w, w.heroes[0]), 0);
});

test("paid bombs travel in the snapshot and the wire hash", () => {
  const a = world();
  bombsOf(a).paid[0] = 2;
  const b = Core.createWorld({ seed: 4, nHeroes: 2 });
  b.restore(a.serialize());
  assert.equal(paidOf(b, b.heroes[0]), 2);
  assert.equal(b.wireHash(), a.wireHash());
  const c = world();
  assert.notEqual(c.wireHash(), a.wireHash());
  const d = JSON.parse(a.serialize());
  d.layers.bombs.paid = { 0: -1 };
  assert.throws(() => b.restore(JSON.stringify(d)), /невалиден пласт bombs/);
});

test("the HUD count is box plus paid bombs", () => {
  const w = world();
  bombsOf(w).stock[0] = 1;
  bombsOf(w).paid[0] = 2;
  assert.equal(bombs.viewData(w).stock[0], 3);
});
