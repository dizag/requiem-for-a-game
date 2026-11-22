// bombs.test.mjs — bombs spec (2026-11-18) Task 2: the bombs plugin's layer,
// the random bomb box and its pickup (stock = min(stock + give, max)).
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const bombs = (await import("../src/plugins/bombs/index.js")).default;
const { bombsOf, stockOf } = await import("../src/plugins/bombs/index.js");
// artifacts T1: a box gives the catalog's bombs count (3), capped at its max
// (10; was bombs.give 3 / bombs.max 3)
const { CATALOG } = await import("../src/plugins/artifacts/catalog.js");
const { count: GIVE, max: MAX } = CATALOG.types.bombs;

const keyXY = (k) => [Math.floor(k / 1000), k % 1000];

// a started world whose first play tick placed the box; ghosts kept away
function boxWorld(seed, numbers){
  const w = Core.createWorld({ seed, ...(numbers ? { numbers } : {}) });
  w.start(); w.stepTick();
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
  return w;
}
// hero 0 on the box cell's centre, moving to an open neighbour: the next
// substep fires enterCell there
function onBox(w){
  const [k] = w.bombBox;
  const [x, y] = keyXY(k);
  const d = w.DIRS.findIndex(v => w.cell(x + v[0], y + v[1]));
  w.setPos(0, x, y, d);
  return k;
}

test("STD worlds of every mode carry the bombs layer", () => {
  for (const mode of [undefined, "conquest"]){
    const w = Core.createWorld({ seed: 3, mode });
    assert.ok("bombs" in w.layerSums());
    assert.ok(w.bombBox instanceof Set);
  }
});

test("the first play tick places one bomb box on a valid cell; never more than onMap", () => {
  const w = Core.createWorld({ seed: 3 }); w.start(); w.stepTick();
  assert.equal(w.bombBox.size, 1);
  const [k] = w.bombBox;
  assert.equal(w.energ.has(k) || w.dots.has(k) || w.towerCells.includes(k), false);
  for (let t = 0; t < 2 * 900; t++) w.stepTick();   // two more recharges
  assert.ok(w.bombBox.size <= 1);
});

test("entering the box cell takes it: stock min(stock+give, max), box gone", () => {
  const w = boxWorld(3);
  const h = w.heroes[0];
  bombsOf(w).stock[h.id] = 1;
  onBox(w);
  w.stepTick();
  assert.equal(stockOf(w, h), Math.min(1 + GIVE, MAX));
  assert.equal(w.bombBox.size, 0);
});

test("a full hero still empties the box", () => {
  const w = boxWorld(3);
  const h = w.heroes[0];
  bombsOf(w).stock[h.id] = MAX;
  onBox(w);
  w.stepTick();
  assert.equal(stockOf(w, h), MAX);
  assert.equal(w.bombBox.size, 0);
});

test("a hero with no stock entry has 0; a box gives it give", () => {
  const w = boxWorld(3);
  const h = w.heroes[0];
  assert.equal(stockOf(w, h), 0);
  onBox(w);
  w.stepTick();
  assert.equal(stockOf(w, h), GIVE);
});

// final review: after a box is taken the schedule places a new one (state
// boxRoom = bombsOn and not boxCapped, sim.js runs world.schedule only while
// w.state is "play"); a small recharge (the numbers override) keeps it short.
// Artifacts T1: the box's return time is artifacts.spawn.every (was
// bombs.recharge, the same 45 s)
test("a taken box comes back after artifacts.spawn.every", () => {
  const RECHARGE = 20;
  const w = boxWorld(3, { ART_SPAWN_EVERY: RECHARGE });
  assert.equal(w.numbers.ART_SPAWN_EVERY, RECHARGE);
  onBox(w);
  w.stepTick();
  assert.equal(w.bombBox.size, 0);
  for (let t = 0; t < RECHARGE + 1; t++) w.stepTick();
  assert.equal(w.bombBox.size, 1);
});

test("onReset clears stock, bombs, flames and boxes", () => {
  for (const hook of ["onReset", "onOwned"]){
    const w = boxWorld(3);
    const s = bombsOf(w);
    s.stock[0] = 2;
    s.bombs.push({ key: 1001, fuse: 5, by: 0 });
    s.flames.push({ key: 1002, left: 5, by: 0 });
    assert.equal(w.bombBox.size, 1);
    bombs.hooks[hook](w);
    assert.deepEqual(bombsOf(w).stock, {}, hook);
    assert.deepEqual(bombsOf(w).bombs, [], hook);
    assert.deepEqual(bombsOf(w).flames, [], hook);
    assert.equal(w.bombBox.size, 0, hook);
  }
});

test("restore round-trip keeps the bombs layer; a malformed one is refused", () => {
  const a = boxWorld(3);
  const s = bombsOf(a);
  s.stock[0] = 2;
  s.bombs.push({ key: 1001, fuse: 5, by: 0 });
  s.flames.push({ key: 1002, left: 5, by: 0 });
  const b = Core.createWorld({ seed: 3 });
  b.restore(a.serialize());
  assert.equal(b.serialize(), a.serialize());
  assert.equal(b.wireHash(), a.wireHash());
  assert.ok(b.bombBox instanceof Set);
  assert.deepEqual([...b.bombBox], [...a.bombBox]);
  const d = JSON.parse(a.serialize());
  d.layers.bombs.flames = [{ key: 1.5, left: 5, by: 0 }];
  assert.throws(() => b.restore(JSON.stringify(d)), /невалиден пласт bombs/);
  const e = JSON.parse(a.serialize());
  e.layers.bombs.stock = { 0: -1 };
  assert.throws(() => b.restore(JSON.stringify(e)), /невалиден пласт bombs/);
});

test("worlds without the bombs plugin have no bombs layer and no box", () => {
  const w = Core.createWorld({ seed: 3, plugins: Core.STD_PLUGINS.filter(p => p.id !== "bombs") });
  w.start(); w.stepTick();
  assert.equal("bombs" in w.layerSums(), false);
  assert.equal(bombsOf(w), null);
  assert.equal(stockOf(w, w.heroes[0]), 0);
});

// ---- Task 3: intent drop (Ruling 7) --------------------------------------
const { INTENT } = await import("../src/core/units.js");
const { cellKey, keyXY: utilXY } = await import("../src/core/machine/util.js");
const DROP = INTENT.indexOf("drop");          // 4

// a started two-hero world, ghosts kept away, no box near (cleared)
function dropWorld(opts = {}){
  const w = Core.createWorld({ seed: 4, nHeroes: 2, ...opts });
  w.start(); w.stepTick([0, 0]);
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
  return w;
}

test("drop with stock: one bomb at the hero's cell, stock - 1, fuse = bombs.fuse", () => {
  const w = dropWorld();
  const h = w.heroes[0];
  bombsOf(w).stock[h.id] = 2;
  const key = cellKey(h), want0 = h.want;
  w.stepTick([DROP, 0]);
  assert.deepEqual(bombsOf(w).bombs, [{ key, fuse: w.numbers.BOMB_FUSE, by: h.id }]);
  assert.equal(stockOf(w, h), 1);
  assert.equal(h.want, want0);
});

test("drop without stock is a 180° turn (want = reverse heading), no bomb", () => {
  const w = dropWorld();
  const h = w.heroes[0];
  bombsOf(w).stock[h.id] = 0;
  const back = (h.h + 2) % 4;
  w.stepTick([DROP, 0]);
  assert.equal(h.want, back);
  assert.deepEqual(bombsOf(w).bombs, []);
  assert.equal(stockOf(w, h), 0);
});

test("drop on a cell that has a bomb: nothing, stock unchanged, no turn", () => {
  const w = dropWorld();
  const h = w.heroes[0];
  bombsOf(w).stock[h.id] = 2;
  const key = cellKey(h), want0 = h.want;
  bombsOf(w).bombs.push({ key, fuse: 5, by: 1 });
  w.stepTick([DROP, 0]);
  // bombs Task 4 (intended spec change, Ruling 8): the play tick burns one
  // tick of the lying bomb's fuse (5 -> 4); still the one bomb, no new one
  assert.deepEqual(bombsOf(w).bombs, [{ key, fuse: 4, by: 1 }]);
  assert.equal(stockOf(w, h), 2);
  assert.equal(h.want, want0);
});

test("two heroes on one cell drop in one tick: one bomb, hero 0 pays, hero 1 keeps stock and heading", () => {
  const w = dropWorld();
  const [a, b] = w.heroes;
  const [x, y] = utilXY(cellKey(a));
  w.setPos(1, x, y, a.h);
  w.heroes[1].want = a.want;
  bombsOf(w).stock[a.id] = 2;
  bombsOf(w).stock[b.id] = 2;
  const key = cellKey(a), want1 = b.want;
  w.stepTick([DROP, DROP]);
  assert.deepEqual(bombsOf(w).bombs, [{ key, fuse: w.numbers.BOMB_FUSE, by: a.id }]);
  assert.equal(stockOf(w, a), 1);
  assert.equal(stockOf(w, b), 2);
  assert.equal(b.want, want1);
});

test("a hero with no stock entry (new seat) turns back on drop", () => {
  const w = dropWorld();
  const h = w.heroes[1];
  delete bombsOf(w).stock[h.id];
  const back = (h.h + 2) % 4;
  w.stepTick([0, DROP]);
  assert.equal(h.want, back);
  assert.deepEqual(bombsOf(w).bombs, []);
  assert.equal(stockOf(w, h), 0);
});

test("without the bombs plugin drop does nothing", () => {
  const w = Core.createWorld({ seed: 4, plugins: [] });
  w.start(); w.stepTick([0]);
  const h = w.heroes[0], want0 = h.want;
  w.stepTick([DROP]);
  assert.equal(h.want, want0);
  assert.equal(bombsOf(w), null);
});
