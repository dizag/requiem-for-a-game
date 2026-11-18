// bombs.test.mjs — bombs spec (2026-11-18) Task 2: the bombs plugin's layer,
// the random bomb box and its pickup (stock = min(stock + give, max)).
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const bombs = (await import("../src/plugins/bombs/index.js")).default;
const { bombsOf, stockOf } = await import("../src/plugins/bombs/index.js");

const keyXY = (k) => [Math.floor(k / 1000), k % 1000];

// a started world whose first play tick placed the box; ghosts kept away
function boxWorld(seed){
  const w = Core.createWorld({ seed });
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

test("entering the box cell takes it: stock min(stock+3, 3), box gone", () => {
  const w = boxWorld(3);
  const h = w.heroes[0];
  bombsOf(w).stock[h.id] = 1;
  onBox(w);
  w.stepTick();
  assert.equal(stockOf(w, h), 3);
  assert.equal(w.bombBox.size, 0);
});

test("a full hero still empties the box", () => {
  const w = boxWorld(3);
  const h = w.heroes[0];
  bombsOf(w).stock[h.id] = 3;
  onBox(w);
  w.stepTick();
  assert.equal(stockOf(w, h), 3);
  assert.equal(w.bombBox.size, 0);
});

test("a hero with no stock entry has 0; a box gives it give", () => {
  const w = boxWorld(3);
  const h = w.heroes[0];
  assert.equal(stockOf(w, h), 0);
  onBox(w);
  w.stepTick();
  assert.equal(stockOf(w, h), w.numbers.BOMB_GIVE);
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
