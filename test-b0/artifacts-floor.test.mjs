// artifacts-floor.test.mjs — artifacts plan Task 8 (spec §6.7, §6.8,
// §6.12): the floor piles. A pile appears every artifacts.spawn.every while
// fewer than spawn.onMap lie on the floor (the type drawn by spawnChance
// with w.rnd); stepping on it puts it in the backpack (what does not fit
// stays); a real death scatters every slot as its own pile near the death
// cell; a reset clears the floor and keeps the pack.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const artifacts = (await import("../src/plugins/artifacts/index.js")).default;
const { artOf, packOf } = await import("../src/plugins/artifacts/layer.js");
const { addTo } = await import("../src/plugins/artifacts/pack.js");
const { CATALOG } = await import("../src/plugins/artifacts/catalog.js");
const { scatterPack } = await import("../src/plugins/artifacts/floor.js");
const { keyOf, keyXY } = await import("../src/core/machine/util.js");

const floorOf = (w) => artOf(w).floor;
const terrainAt = (w, x, y) => (w.at(x, y).find(([l]) => l === "terrain") ?? [])[1];
const BY = { key: "by.bomb", n: 1 };

// a started world, ghosts kept away; the first play tick ran
function world(opts = {}){
  const w = Core.createWorld({ seed: 3, ...opts });
  w.start(); w.stepTick();
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
  return w;
}
// a world whose floor starts empty (nothing spawns: onMap 0)
const bare = (opts = {}) => world({ numbers: { ART_ON_MAP: 0 }, ...opts });

// the first plain floor cell (row-major) with an open neighbour: no item,
// not a tower, not taken by `skip`
function plainCell(w, skip = new Set()){
  for (let y = 1; y < w.ROWS - 1; y++)
    for (let x = 1; x < w.COLS - 1; x++){
      const k = keyOf(x, y);
      if (skip.has(k) || terrainAt(w, x, y) !== "floor" || !w.reach.has(y * w.COLS + x)) continue;
      if (w.at(x, y).some(([l]) => l === "item") || w.towerCells.includes(k)) continue;
      if (w.DIRS.some(([dx, dy]) => w.cell(x + dx, y + dy))) return k;
    }
  throw new Error("no plain cell");
}
// hero i at the centre of cell k, moving to an open neighbour: the next
// substep fires enterCell there
function onCell(w, i, k){
  const [x, y] = keyXY(k);
  const d = w.DIRS.findIndex(([dx, dy]) => w.cell(x + dx, y + dy));
  w.setPos(i, x, y, d);
}
const pile = (key, type, count, extra = {}) =>
  ({ key, type, count, left: null, hp: null, ...extra });

test("spawns on schedule up to onMap", () => {
  const EVERY = 20;
  const w = world({ numbers: { ART_SPAWN_EVERY: EVERY, ART_ON_MAP: 3 } });
  for (const h of w.heroes) h.moving = false;
  assert.equal(floorOf(w).length, 1, "the first play tick places one");
  for (let t = 0; t < EVERY; t++) w.stepTick();
  assert.equal(floorOf(w).length, 2);
  for (let t = 0; t < 5 * EVERY; t++){
    w.stepTick();
    assert.ok(floorOf(w).length <= 3);
  }
  assert.equal(floorOf(w).length, 3);
  for (const f of floorOf(w)){
    const [x, y] = keyXY(f.key);
    assert.equal(terrainAt(w, x, y), "floor");
    assert.ok(Object.hasOwn(CATALOG.types, f.type));
    assert.equal(f.count, CATALOG.types[f.type].count ?? 1);
  }
  assert.equal(new Set(floorOf(w).map(f => f.key)).size, 3);
});

test("spawn is seeded", () => {
  const run = (seed) => {
    const w = world({ seed, numbers: { ART_SPAWN_EVERY: 20, ART_ON_MAP: 3 } });
    for (const h of w.heroes) h.moving = false;
    for (let t = 0; t < 60; t++) w.stepTick();
    return floorOf(w);
  };
  assert.deepEqual(run(7), run(7));
  assert.equal(run(7).length, 3);
});

test("pickup adds to pack", () => {
  const w = bare();
  const h = w.heroes[0];
  const k = plainCell(w);
  floorOf(w).push(pile(k, "shield", 1, { left: 100, hp: 3 }));
  assert.equal(w.kindAt(k), "artifact");
  onCell(w, 0, k);
  w.stepTick();
  assert.deepEqual(packOf(w, h), [{ type: "shield", count: 1, left: 100, hp: 3, on: false }]);
  assert.deepEqual(floorOf(w), []);
  assert.equal(w.kindAt(k), undefined);
});

test("full pack leaves remainder on floor", () => {
  const w = bare();
  const h = w.heroes[0];
  const { max } = CATALOG.types.bombs;
  addTo(packOf(w, h), CATALOG, "bombs", max - 1);
  const k = plainCell(w);
  floorOf(w).push(pile(k, "bombs", 3));
  onCell(w, 0, k);
  w.stepTick();
  assert.equal(packOf(w, h)[0].count, max);
  assert.deepEqual(floorOf(w), [pile(k, "bombs", 2)]);
});

test("same-tick pickup goes to lower index", () => {
  const w = bare({ nHeroes: 2 });
  const [h0, h1] = w.heroes;
  const k = plainCell(w);
  floorOf(w).push(pile(k, "bombs", 3));
  onCell(w, 1, k);
  onCell(w, 0, k);
  w.stepTick();
  assert.deepEqual(packOf(w, h0).map(s => [s.type, s.count]), [["bombs", 3]]);
  assert.deepEqual(packOf(w, h1), []);
  assert.deepEqual(floorOf(w), []);
});

test("death scatters every slot", () => {
  const w = bare({ nHeroes: 2 });
  const h = w.heroes[0];
  const s = artOf(w);
  s.pack[h.id] = [
    { type: "bombs", count: 4, left: null, hp: null },
    { type: "shield", count: 2, left: 77, hp: 2 },
    { type: "speed", count: 1, left: 33, hp: null, on: true },
  ];
  s.sel[h.id] = 2;
  s.dash[h.id] = 9;
  const died = w.killHeroes([{ h, by: BY }], false);
  assert.equal(died.length, 1);
  assert.deepEqual(s.pack[h.id], []);
  assert.equal(s.sel[h.id], 0);
  assert.equal(s.dash[h.id], undefined, "a running dash ends at death");
  const byType = Object.fromEntries(s.floor.map(f => [f.type, f]));
  assert.deepEqual(Object.keys(byType).sort(), ["bombs", "shield", "speed"]);
  assert.deepEqual([byType.bombs.count, byType.bombs.left, byType.bombs.hp], [4, null, null]);
  assert.deepEqual([byType.shield.count, byType.shield.left, byType.shield.hp], [2, 77, 2]);
  assert.deepEqual([byType.speed.count, byType.speed.left, byType.speed.hp], [1, 33, null]);
  assert.equal(new Set(s.floor.map(f => f.key)).size, 3);
  // follow-up 2026-11-22: a pile carries no `on` (picked up, it starts off)
  assert.equal(s.floor.some(f => "on" in f), false, "no pile has on");
  for (const f of s.floor){
    const [x, y] = keyXY(f.key);
    assert.equal(terrainAt(w, x, y), "floor");
  }
});

test("scatter is seeded and stays near the death cell", () => {
  const run = () => {
    const w = bare({ nHeroes: 2 });
    const h = w.heroes[0];
    for (const t of ["bombs", "shield", "speed", "life"]) addTo(packOf(w, h), CATALOG, t, 1);
    w.killHeroes([{ h, by: BY }], false);
    return { w, h, floor: floorOf(w) };
  };
  const a = run(), b = run();
  assert.deepEqual(a.floor, b.floor);
  const cx = Math.round(a.h.x / a.w.SCALE), cy = Math.round(a.h.y / a.w.SCALE);
  for (const f of a.floor){
    const [x, y] = keyXY(f.key);
    assert.ok(Math.abs(x - cx) + Math.abs(y - cy) <= 6, "near the death cell");
  }
});

test("scatter widens and never overlaps", () => {
  const w = bare({ nHeroes: 2 });
  const h = w.heroes[0];
  const cx = Math.round(h.x / w.SCALE), cy = Math.round(h.y / w.SCALE);
  // every hero-open floor cell within 3 steps of the death cell holds a pile
  // already, but one: 4 slots must reach further
  const near = [];
  for (let y = cy - 3; y <= cy + 3; y++)
    for (let x = cx - 3; x <= cx + 3; x++)
      if (Math.abs(x - cx) + Math.abs(y - cy) <= 3 && terrainAt(w, x, y) === "floor") near.push(keyOf(x, y));
  const taken = near.filter(k => w.at(...keyXY(k)).every(([l]) => l !== "item")).slice(1);
  for (const k of taken) floorOf(w).push(pile(k, "life", 1));
  for (const t of ["bombs", "shield", "speed", "dash"]) addTo(packOf(w, h), CATALOG, t, 1);
  w.killHeroes([{ h, by: BY }], false);
  const fresh = floorOf(w).slice(taken.length);
  assert.equal(fresh.length, 4);
  const keys = floorOf(w).map(f => f.key);
  assert.equal(new Set(keys).size, keys.length, "no two piles on one cell");
  assert.deepEqual(fresh.map(f => f.type).sort(), ["bombs", "dash", "shield", "speed"]);
  assert.deepEqual(packOf(w, h), []);
});

test("scatter with no room drops the rest and still empties the pack", () => {
  const w = bare({ nHeroes: 2 });
  const h = w.heroes[0];
  // every free cell of the map holds a pile but two
  const free = [];
  for (let y = 0; y < w.ROWS; y++)
    for (let x = 0; x < w.COLS; x++)
      if (terrainAt(w, x, y) === "floor" && w.at(x, y).every(([l]) => l !== "item")
          && !w.towerCells.includes(keyOf(x, y))) free.push(keyOf(x, y));
  for (const k of free.slice(2)) floorOf(w).push(pile(k, "life", 1));
  for (const t of ["bombs", "shield", "speed", "dash"]) addTo(packOf(w, h), CATALOG, t, 1);
  scatterPack(w, h);
  assert.equal(floorOf(w).length, free.length);
  const keys = floorOf(w).map(f => f.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.deepEqual(packOf(w, h), []);
  assert.equal(artOf(w).sel[h.id], 0);
});

test("rescue keeps the pack", () => {
  const w = bare({ nHeroes: 2 });
  const h = w.heroes[0];
  assert.equal(w.applyCmd(0, { k: "kit", seat: 0, bombs: 0, rescue: 1 }), true);
  addTo(packOf(w, h), CATALOG, "shield", 1);
  const before = structuredClone(packOf(w, h));
  assert.deepEqual(w.killHeroes([{ h, by: BY }], false), []);
  assert.equal(h.alive, true);
  assert.deepEqual(packOf(w, h), before);
  assert.deepEqual(floorOf(w), []);
});

test("reset clears floor keeps pack", () => {
  for (const hook of ["onReset", "onOwned"]){
    const w = bare();
    const h = w.heroes[0];
    addTo(packOf(w, h), CATALOG, "bombs", 2);
    floorOf(w).push(pile(plainCell(w), "life", 1));
    artifacts.hooks[hook](w);
    assert.deepEqual(floorOf(w), [], hook);
    assert.deepEqual(packOf(w, h).map(s => [s.type, s.count]), [["bombs", 2]], hook);
  }
});

test("piles count toward onMap", () => {
  const w = bare({ nHeroes: 2, numbers: { ART_ON_MAP: 3, ART_SPAWN_EVERY: 20 } });
  for (const g of w.heroes) g.moving = false;
  const h = w.heroes[0];
  floorOf(w).length = 0;
  for (const t of ["bombs", "shield", "speed"]) addTo(packOf(w, h), CATALOG, t, 1);
  scatterPack(w, h);
  assert.equal(floorOf(w).length, 3);
  assert.equal(w.state, "play");
  for (let t = 0; t < 100; t++) w.stepTick();
  assert.equal(floorOf(w).length, 3, "no new pile while the scattered ones lie");
});

test("a pile is serialized, checked and moves the wire hash", () => {
  const a = bare(), b = bare();
  const k = plainCell(a);
  floorOf(b).push(pile(k, "bombs", 3));
  assert.notEqual(a.wireHash(), b.wireHash());
  a.restore(b.serialize());
  assert.equal(a.wireHash(), b.wireHash());
  assert.equal(a.kindAt(k), "artifact");
  for (const bad of [pile(-1, "bombs", 1), pile(1.5, "bombs", 1), pile(k, "bombs", 0), pile(k, "nope", 1)]){
    const d = JSON.parse(b.serialize());
    d.layers.artifacts.floor = [bad];
    assert.throws(() => a.restore(JSON.stringify(d)), /невалиден пласт artifacts/);
  }
});
