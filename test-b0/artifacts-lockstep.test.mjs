// artifacts-lockstep.test.mjs — artifacts plan 2026-11-22, Task 12: two
// worlds with the same seed and the same intent script reach the same
// wireHash() every tick (the lockstep promise, spec §6.10). The script covers
// every artifact path that touches the world: pick up, next, use jump,
// select speed and run on it, drop a bomb, die in its flame and scatter the
// pack, pick a scattered pile up again. The script is decided on world A
// and fed unchanged to world B, as two lockstep pages would; every set-up
// step (a placed pile, a placed hero) runs on both. Default map (maze-28x31
// 28x31): row 27 the hero's corridor, (9,26) a single wall (the jump tests').
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { artOf, packOf, selOf } = await import("../src/plugins/artifacts/layer.js");
const { INTENT } = await import("../src/core/units.js");
const { keyOf, keyXY, cellKey } = await import("../src/core/machine/util.js");

const NEXT = INTENT.indexOf("next");
const USE = INTENT.indexOf("use");
const NORTH = 0;
const NONE = [0, 0];
const terrainAt = (w, x, y) => (w.at(x, y).find(([l]) => l === "terrain") ?? [])[1];

// a started two-hero world, ghosts kept away
function world(){
  const w = Core.createWorld({ seed: 11, nHeroes: 2 });
  w.start(); w.stepTick();
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
  return w;
}
// plain floor cells (row-major) with an open neighbour: no item, no pile,
// not a tower, reachable
function plainCells(w, n){
  const out = [], piles = new Set(artOf(w).floor.map(f => f.key));
  for (let y = 1; y < w.ROWS - 1 && out.length < n; y++)
    for (let x = 1; x < w.COLS - 1 && out.length < n; x++){
      const k = keyOf(x, y);
      if (piles.has(k) || terrainAt(w, x, y) !== "floor" || !w.reach.has(y * w.COLS + x)) continue;
      if (w.at(x, y).some(([l]) => l === "item") || w.towerCells.includes(k)) continue;
      if (w.DIRS.some(([dx, dy]) => w.cell(x + dx, y + dy))) out.push(k);
    }
  return out;
}
// hero i at the centre of cell k, moving to an open neighbour
function onCell(w, i, k){
  const [x, y] = keyXY(k);
  const d = w.DIRS.findIndex(([dx, dy]) => w.cell(x + dx, y + dy));
  w.setPos(i, x, y, d);
}
const pile = (key, type, count) => ({ key, type, count, left: null, hp: null });

// the pair under test: every set-up step and every tick runs on both, and
// the wire hashes must agree after each tick
function pair(){
  const a = world(), b = world();
  let ticks = 0;
  return {
    a, b,
    both(fn){ fn(a); fn(b); },
    step(codes = NONE){
      a.stepTick(codes); b.stepTick(codes); ticks += 1;
      assert.equal(a.wireHash(), b.wireHash(), "wireHash after script tick " + ticks);
    },
    // next until hero 0's selected slot is `type` (decided on A)
    select(type){
      for (let i = 0; selOf(a, a.heroes[0])?.type !== type; i++){
        assert.ok(i < 10, "no " + type + " slot");
        this.step([NEXT, 0]);
      }
    },
    get ticks(){ return ticks; },
  };
}

test("two worlds agree", () => {
  const p = pair(), { a } = p;
  const h0 = a.heroes[0], h1 = a.heroes[1];
  const types = () => packOf(a, h0).map(s => s.type);

  // pick up: three piles, the hero stepped onto each
  const [k1, k2, k3] = plainCells(a, 3);
  p.both(w => artOf(w).floor.push(pile(k1, "bombs", 3), pile(k2, "jump", 1), pile(k3, "speed", 1)));
  for (const k of [k1, k2, k3]){ p.both(w => onCell(w, 0, k)); p.step(); }
  assert.deepEqual(types().sort(), ["bombs", "jump", "speed"]);

  // next to the jump; use it over the single wall (9,26)
  p.select("jump");
  p.both(w => w.placeHero(w.heroes[0], 9, 27, NORTH));
  p.step([USE, 0]);
  assert.equal(Math.round(h0.y / a.SCALE), 25, "jumped over (9,26)");
  assert.ok(!types().includes("jump"), "the one jump is spent");

  // select speed, turn it on (follow-up 2026-11-22: only by hand) and run on it
  p.select("speed");
  p.step([USE, 0]);
  assert.equal(packOf(a, h0).find(s => s.type === "speed").on, true, "speed turned on");
  const left = packOf(a, h0).find(s => s.type === "speed").left;
  for (let t = 0; t < 20; t++) p.step();
  assert.equal(packOf(a, h0).find(s => s.type === "speed").left, left - 20, "speed timer ran");

  // drop a bomb and stand on it until the flame kills the dropper
  p.select("bombs");
  const bombCell = cellKey(h0);
  p.step([USE, 0]);
  assert.equal(artOf(a).bombs.length, 1);
  assert.equal(artOf(a).bombs[0].key, bombCell);
  const fuse = a.numbers.BOMB_FUSE;
  for (let t = 0; t < fuse + 5 && h0.alive; t++){
    p.both(w => { w.heroes[0].moving = false; });
    p.step();
  }
  assert.equal(h0.alive, false, "the dropper died in its own flame");
  assert.deepEqual(packOf(a, h0), [], "death empties the pack");
  const scattered = artOf(a).floor.filter(f => f.type === "bombs" || f.type === "speed");
  assert.deepEqual(scattered.map(f => f.type).sort(), ["bombs", "speed"], "the pack lies on the floor");

  // pick up again, once the flame is out: hero 1 steps onto a scattered pile
  for (let t = 0; t < a.numbers.BOMB_FLAME + 1 && artOf(a).flames.length; t++) p.step();
  assert.deepEqual(artOf(a).flames, []);
  assert.ok(h1.alive);
  const again = scattered[0];
  p.both(w => onCell(w, 1, again.key));
  p.step();
  assert.ok(packOf(a, h1).some(s => s.type === again.type), "hero 1 picked up " + again.type);

  // a while longer: the worlds stay together; the end states are equal
  for (let t = 0; t < 30; t++) p.step();
  assert.ok(p.ticks > 60);
  assert.equal(a.serialize(), p.b.serialize(), "the end states are equal");
});
