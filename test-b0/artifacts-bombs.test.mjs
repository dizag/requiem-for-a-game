// artifacts-bombs.test.mjs — artifacts plan Task 7 (ported from bombs.test:
// bombs spec 2026-11-18 Tasks 2-3): the bombs live in the artifacts layer;
// "use" with a bombs slot selected drops one (EFFECTS.bombs.use, fuse.js).
// The box and stock tests went with the bombs plugin (the floor: Task 8).
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { artOf, packOf } = await import("../src/plugins/artifacts/layer.js");
const { addTo } = await import("../src/plugins/artifacts/pack.js");
const { CATALOG } = await import("../src/plugins/artifacts/catalog.js");
const { INTENT } = await import("../src/core/units.js");
const { cellKey, keyXY } = await import("../src/core/machine/util.js");
const DROP = INTENT.indexOf("use");          // 4
const NO_ARTS = Core.STD_PLUGINS.filter(p => p.id !== "artifacts");

// the bombs count of hero h's pack (0: none)
const bombsLeft = (w, h) => packOf(w, h).filter(s => s.type === "bombs").reduce((n, s) => n + s.count, 0);
// hero h's pack holds n bombs, selected
function armed(w, h, n){
  addTo(packOf(w, h), CATALOG, "bombs", n);
  artOf(w).sel[h.id] = packOf(w, h).findIndex(s => s.type === "bombs");
}

// a started two-hero world, ghosts kept away
function dropWorld(opts = {}){
  const w = Core.createWorld({ seed: 4, nHeroes: 2, ...opts });
  w.start(); w.stepTick([0, 0]);
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
  return w;
}

test("STD worlds of every mode carry the artifacts layer with the bombs; no bombs layer", () => {
  for (const mode of [undefined, "conquest"]){
    const w = Core.createWorld({ seed: 3, mode });
    assert.ok("artifacts" in w.layerSums());
    assert.equal("bombs" in w.layerSums(), false);
    const s = artOf(w);
    assert.deepEqual([s.bombs, s.flames, s.hit, s.nextBomb], [[], [], {}, 0]);
  }
});

test("restore round-trip keeps the bombs; a malformed one is refused", () => {
  const a = dropWorld();
  const s = artOf(a);
  s.bombs.push({ id: 0, key: 1001, fuse: 5, by: 0 });
  s.flames.push({ id: 1, key: 1002, left: 5, by: 0 });
  s.hit[1] = [0];
  s.nextBomb = 2;
  const b = Core.createWorld({ seed: 4, nHeroes: 2 });
  b.restore(a.serialize());
  assert.equal(b.serialize(), a.serialize());
  assert.equal(b.wireHash(), a.wireHash());
  assert.deepEqual(artOf(b).hit, { 1: [0] });
  const d = JSON.parse(a.serialize());
  d.layers.artifacts.flames = [{ id: 1, key: 1.5, left: 5, by: 0 }];
  assert.throws(() => b.restore(JSON.stringify(d)), /невалиден пласт artifacts/);
  const e = JSON.parse(a.serialize());
  e.layers.artifacts.bombs = [{ key: 1001, fuse: 5, by: 0 }];
  assert.throws(() => b.restore(JSON.stringify(e)), /невалиден пласт artifacts/);
});

test("a change in the bombs moves the wire hash", () => {
  const a = dropWorld(), b = dropWorld();
  artOf(b).bombs.push({ id: 0, key: 1001, fuse: 5, by: 0 });
  assert.notEqual(b.wireHash(), a.wireHash());
});

test("worlds without the artifacts plugin have no bombs", () => {
  const w = Core.createWorld({ seed: 3, plugins: NO_ARTS });
  w.start(); w.stepTick();
  assert.equal("artifacts" in w.layerSums(), false);
  assert.equal(artOf(w), null);
});

test("drop with bombs selected: one bomb at the hero's cell, count - 1, fuse = bombs.fuse", () => {
  const w = dropWorld();
  const h = w.heroes[0];
  armed(w, h, 2);
  const key = cellKey(h), want0 = h.want;
  w.stepTick([DROP, 0]);
  assert.deepEqual(artOf(w).bombs, [{ id: 0, key, fuse: w.numbers.BOMB_FUSE, by: h.id }]);
  assert.equal(artOf(w).nextBomb, 1);
  assert.equal(bombsLeft(w, h), 1);
  assert.equal(h.want, want0);
});

test("the last bomb empties its slot; the next use does nothing", () => {
  const w = dropWorld();
  const h = w.heroes[0];
  armed(w, h, 1);
  w.stepTick([DROP, 0]);
  assert.equal(artOf(w).bombs.length, 1);
  assert.deepEqual(packOf(w, h), []);
  for (let t = 0; t < 3; t++) w.stepTick([0, 0]);
  const back = (h.h + 2) % 4;
  w.stepTick([DROP, 0]);
  assert.notEqual(h.want, back, "no turn back");
  assert.equal(artOf(w).bombs.length, 1);
});

test("drop with an empty pack does nothing (no turn), no bomb", () => {
  const w = dropWorld();
  const h = w.heroes[0];
  const back = (h.h + 2) % 4;
  w.stepTick([DROP, 0]);
  assert.notEqual(h.want, back, "no turn back");
  assert.deepEqual(artOf(w).bombs, []);
  assert.equal(bombsLeft(w, h), 0);
});

// a bombed cell is a use that cannot go: nothing (owner 2026-11-28: no
// turn back; it was one since artifacts T7)
test("drop on a cell that has a bomb: no new bomb, count unchanged, no turn", () => {
  const w = dropWorld();
  const h = w.heroes[0];
  armed(w, h, 2);
  const key = cellKey(h), back = (h.h + 2) % 4;
  artOf(w).bombs.push({ id: 7, key, fuse: 5, by: 1 });
  w.stepTick([DROP, 0]);
  // the play tick burns one tick of the lying bomb's fuse (5 -> 4)
  assert.deepEqual(artOf(w).bombs, [{ id: 7, key, fuse: 4, by: 1 }]);
  assert.equal(bombsLeft(w, h), 2);
  assert.notEqual(h.want, back, "no turn back");
});

test("two heroes on one cell drop in one tick: one bomb, hero 0 pays, hero 1 keeps its bombs and its way", () => {
  const w = dropWorld();
  const [a, b] = w.heroes;
  const [x, y] = keyXY(cellKey(a));
  w.setPos(1, x, y, a.h);
  b.want = a.want;
  armed(w, a, 2);
  armed(w, b, 2);
  const key = cellKey(a), back = (b.h + 2) % 4;
  w.stepTick([DROP, DROP]);
  assert.deepEqual(artOf(w).bombs, [{ id: 0, key, fuse: w.numbers.BOMB_FUSE, by: a.id }]);
  assert.equal(bombsLeft(w, a), 1);
  assert.equal(bombsLeft(w, b), 2);
  assert.notEqual(b.want, back, "no turn back");
});

test("without the artifacts plugin drop does nothing", () => {
  const w = Core.createWorld({ seed: 4, plugins: [] });
  w.start(); w.stepTick([0]);
  const h = w.heroes[0], want0 = h.want;
  w.stepTick([DROP]);
  assert.equal(h.want, want0);
  assert.equal(artOf(w), null);
});
