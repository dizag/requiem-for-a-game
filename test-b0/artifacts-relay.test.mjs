// artifacts-relay.test.mjs — artifacts plan Task 9 (spec §6.9): the relay's
// kit / give carry the backpack, and the world tells the relay its packs.
// kit{seat, pack, hp, rescue} sets the pack absolutely after the in-world
// check (catalog.js cleanPack), the hp clamped to 1..HERO_HP_MAX (none:
// HERO_HP), sel 0; give{seat, type, count} adds through addTo, a leftover
// reports capped. A hero whose pack or hp changed gets one {k:"pack", seat,
// pack, hp} report per tick (the absolute pack); a real death tells at once.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { artOf, packOf } = await import("../src/plugins/artifacts/layer.js");
const { CATALOG } = await import("../src/plugins/artifacts/catalog.js");
const { keyOf, keyXY } = await import("../src/core/machine/util.js");

const SHIELD = CATALOG.types.shield;
const slot = (type, count, left = null, hp = null) => ({ type, count, left, hp });
// follow-up 2026-11-22: a slot in the world also has `on` (a kit's start off);
// the relay's reports never carry it
const held = (...a) => ({ ...slot(...a), on: false });
const offAll = (pack) => pack.map((s) => ({ ...s, on: false }));

// a started world, ghosts kept away, no floor spawn; reports cleared
function world(opts = {}){
  const w = Core.createWorld({ seed: 3, numbers: { ART_ON_MAP: 0 }, ...opts });
  w.start(); w.stepTick();
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
  w.reports = [];
  return w;
}
const kit = (w, c) => w.applyCmd(0, { k: "kit", seat: 0, rescue: 0, ...c });
const packReports = (w) => w.reports.filter(r => r.k === "pack");
// one net tick as the loop runs it: reports cleared, then the step
const netTick = (w) => { w.beginTick(); w.stepTick(); return packReports(w); };

test("kit sets pack and hp", () => {
  const w = world();
  const h = w.heroes[0];
  artOf(w).sel[h.id] = 1;
  const pack = [slot("bombs", 4), slot("shield", 1, 100, 3), slot("jump", 2)];
  assert.equal(kit(w, { pack, hp: 7, rescue: 1 }), true);
  assert.deepEqual(packOf(w, h), offAll(pack));
  assert.equal(h.hp, 7);
  assert.equal(artOf(w).sel[h.id], 0);
  assert.equal(w.layerState.mission.rescue[h.id], 1, "mission still reads rescue");
  // hp missing: HERO_HP; out of range: clamped to 1..HERO_HP_MAX
  assert.equal(kit(w, { pack: [] }), true);
  assert.equal(h.hp, w.numbers.HERO_HP);
  assert.deepEqual(packOf(w, h), []);
  kit(w, { pack: [], hp: 99 });
  assert.equal(h.hp, w.numbers.HERO_HP_MAX);
  kit(w, { pack: [], hp: 0 });
  assert.equal(h.hp, 1);
  // refused: a non-integer hp, a pack that is not a list, a missing rescue
  for (const c of [{ hp: 2.5 }, { pack: "bombs" }, { rescue: undefined }])
    assert.equal(kit(w, c), false, JSON.stringify(c));
  // the kit is the relay's own value: nothing to tell back
  assert.deepEqual(netTick(w), []);
});

test("kit pack is clamped in-world", () => {
  const w = world();
  const h = w.heroes[0];
  kit(w, { pack: [slot("sword", 1), slot("bombs", 99), slot("shield", 2, 9999, 99), slot("speed", 1, 7, 4)] });
  assert.deepEqual(packOf(w, h), [held("bombs", 10), held("shield", 2, SHIELD.durTicks, SHIELD.hp),
                                  held("speed", 1, 7, null)]);
});

test("a zero kit on a fresh seat writes nothing", () => {
  const w = world();
  const before = w.wireHash();
  assert.equal(kit(w, { pack: [] }), true);
  assert.equal(w.wireHash(), before);
});

test("give adds bombs", () => {
  const w = world();
  const h = w.heroes[0];
  kit(w, { pack: [slot("jump", 1), slot("bombs", 2)] });
  artOf(w).sel[h.id] = 1;
  assert.equal(w.applyCmd(0, { k: "give", seat: 0, type: "bombs", count: 3 }), true);
  assert.deepEqual(packOf(w, h), [held("jump", 1), held("bombs", 5)]);
  assert.equal(artOf(w).sel[h.id], 1, "the selected slot stays selected");
  assert.deepEqual(w.reports, []);
  // over the max: the leftover reports capped
  w.applyCmd(0, { k: "give", seat: 0, type: "bombs", count: 8 });
  assert.equal(packOf(w, h)[1].count, 10);
  assert.deepEqual(w.reports, [{ k: "capped", seat: 0, item: "bombs", ref: "bombs", n: 3 }]);
  // refused: an unknown type, a bad count
  for (const c of [{ type: "sword", count: 1 }, { type: "bombs", count: -1 }, { type: "bombs" }])
    assert.equal(w.applyCmd(0, { k: "give", seat: 0, ...c }), false, JSON.stringify(c));
  // rescue alone is mission's: the pack is untouched
  assert.equal(w.applyCmd(0, { k: "give", seat: 0, rescue: 1 }), true);
  assert.equal(packOf(w, h)[1].count, 10);
  assert.equal(w.layerState.mission.rescue[h.id], 1);
});

// hero 0 at the centre of cell k, moving to an open neighbour
function onCell(w, k){
  const [x, y] = keyXY(k);
  const d = w.DIRS.findIndex(([dx, dy]) => w.cell(x + dx, y + dy));
  w.setPos(0, x, y, d);
}
const terrainAt = (w, x, y) => (w.at(x, y).find(([l]) => l === "terrain") ?? [])[1];
function plainCell(w){
  for (let y = 1; y < w.ROWS - 1; y++)
    for (let x = 1; x < w.COLS - 1; x++){
      if (terrainAt(w, x, y) !== "floor" || !w.reach.has(y * w.COLS + x)) continue;
      if (w.at(x, y).some(([l]) => l === "item") || w.towerCells.includes(keyOf(x, y))) continue;
      if (w.DIRS.some(([dx, dy]) => w.cell(x + dx, y + dy))) return keyOf(x, y);
    }
  throw new Error("no plain cell");
}

test("pack report on pickup, use, death", () => {
  const w = world();
  const h = w.heroes[0];
  for (const o of w.heroes.slice(1)) o.moving = false;
  // pickup: a pile under the hero; told once, on the next tick only
  const k = plainCell(w);
  artOf(w).floor.push({ key: k, ...slot("life", 1) });
  onCell(w, k);
  netTick(w);
  assert.deepEqual(packOf(w, h), [held("life", 1)]);
  assert.deepEqual(netTick(w), [{ k: "pack", seat: 0, pack: [slot("life", 1)], hp: h.hp }]);
  assert.deepEqual(netTick(w), []);
  // use: life heals; pack and hp told together, once
  const hp0 = h.hp;
  w.stepTick([4]);
  assert.deepEqual(netTick(w), [{ k: "pack", seat: 0, pack: [], hp: hp0 + CATALOG.types.life.hp }]);
  assert.deepEqual(netTick(w), []);
  // death: the pack falls and hp resets; told at the death itself (the
  // hero dies with hp 8, the report carries the reset hp)
  kit(w, { pack: [slot("jump", 2)], hp: 8 });
  w.reports = [];
  w.killHeroes([{ h, by: null }], false);
  assert.deepEqual(packReports(w), [{ k: "pack", seat: 0, pack: [], hp: w.numbers.HERO_HP }]);
  w.reports = [];
  assert.deepEqual(netTick(w), []);
});

test("no report when nothing changed", () => {
  const w = world();
  for (const h of w.heroes) h.moving = false;
  kit(w, { pack: [slot("jump", 1), slot("bombs", 3)] });
  for (let t = 0; t < 30; t++) assert.deepEqual(netTick(w), []);
  // a selection change alone is no change
  for (const h of w.heroes) h.moving = true;
  w.stepTick([5]);
  assert.equal(artOf(w).sel[0], 1);
  for (const h of w.heroes) h.moving = false;
  assert.deepEqual(netTick(w), []);
});

// fix round 1, ruling 2: a running clock is no event
test("a timed piece running down tells nothing until it expires", () => {
  const w = world();
  const h = w.heroes[0];
  for (const o of w.heroes) o.moving = false;
  // the selected speed (slot 0) runs from 6; a second piece waits
  kit(w, { pack: [slot("speed", 2, 6)] });
  packOf(w, h)[0].on = true;    // the player turned it on (no report: on is not told)
  for (let t = 1; t < 6; t++){
    assert.deepEqual(netTick(w), [], "tick " + t);
    assert.equal(packOf(w, h)[0].left, 6 - t);
  }
  // the clock is out: one piece spent, the next one full; told at once
  const FULL = CATALOG.types.speed.durTicks;
  assert.deepEqual(netTick(w), [{ k: "pack", seat: 0, pack: [slot("speed", 1, FULL)], hp: h.hp }]);
  assert.equal(packOf(w, h)[0].on, false, "the next piece waits for the use button");
  packOf(w, h)[0].on = true;
  // another event while it runs: told with the left of that moment
  for (let t = 0; t < 3; t++) assert.deepEqual(netTick(w), []);
  w.applyCmd(0, { k: "give", seat: 0, type: "jump", count: 1 });
  assert.deepEqual(netTick(w), [{ k: "pack", seat: 0, hp: h.hp,
    pack: [slot("speed", 1, FULL - 4), slot("jump", 1)] }]);
});

test("a leave tells the stopped clock once", () => {
  const w = world();
  const h = w.heroes[0];
  for (const o of w.heroes) o.moving = false;
  kit(w, { pack: [slot("speed", 1, 9)] });
  packOf(w, h)[0].on = true;
  netTick(w); netTick(w);
  h.alive = false;              // off the board (seat out, portal park)
  assert.deepEqual(netTick(w), [{ k: "pack", seat: 0, pack: [slot("speed", 1, 7)], hp: h.hp }]);
  for (let t = 0; t < 5; t++) assert.deepEqual(netTick(w), []);
  assert.equal(packOf(w, h)[0].left, 7, "the clock stands off the board");
});

// fix round 1, ruling 1: the tick that ends the run tells what it changed
test("a bomb used on the ending tick is told", () => {
  const w = world();
  const h = w.heroes[0];
  kit(w, { pack: [slot("bombs", 3)] });
  // one dot left; the hero on its neighbour, heading at it
  const dot = [...w.dots][0];
  const [x, y] = keyXY(dot);
  const d = w.DIRS.findIndex(([dx, dy]) => w.cell(x + dx, y + dy));
  const [dx, dy] = w.DIRS[d];
  w.setPos(0, x + dx, y + dy, (d + 2) % 4);
  w.dots.clear(); w.dots.add(dot);
  // how many ticks to the win (a copy runs ahead)
  const ahead = Core.createWorld({ seed: 3, numbers: { ART_ON_MAP: 0 } });
  ahead.restore(w.serialize());
  let n = 0;
  while (ahead.state === "play" && n < 100){ ahead.stepTick(); n++; }
  assert.equal(ahead.state, "win");
  for (let t = 1; t < n; t++) assert.deepEqual(netTick(w), []);
  // the last tick: the bomb goes down and the run is won
  w.beginTick(); w.stepTick([4]);
  assert.equal(w.state, "win");
  assert.deepEqual(packReports(w), [{ k: "pack", seat: 0, pack: [slot("bombs", 2)], hp: h.hp }]);
});

test("rescue still spent", () => {
  const w = world();
  const h = w.heroes[0];
  kit(w, { rescue: 1 });
  w.reports = [];
  assert.deepEqual(w.killHeroes([{ h, by: null }], false), []);
  assert.deepEqual(w.reports, [{ k: "spent", seat: 0, item: "rescue", ref: "rescue" }]);
});

test("the last told pack travels with the snapshot", () => {
  const w = world();
  kit(w, { pack: [slot("jump", 1)] });
  w.applyCmd(0, { k: "give", seat: 0, type: "jump", count: 1 });
  const snap = w.serialize();
  const x = Core.createWorld({ seed: 3, numbers: { ART_ON_MAP: 0 } });
  x.restore(snap);
  assert.equal(x.wireHash(), w.wireHash());
  for (const v of [w, x]) for (const h of v.heroes) h.moving = false;
  assert.deepEqual(netTick(x), netTick(w));
});

// follow-up 2026-11-22: `on` stays in the page: turning a slot on tells
// nothing, a report carries no `on`, a purchase keeps the slot on
test("on is not told; a give keeps it", () => {
  const w = world();
  const h = w.heroes[0];
  for (const o of w.heroes) o.moving = false;
  kit(w, { pack: [slot("shield", 1)] });
  w.stepTick([4]);
  assert.equal(packOf(w, h)[0].on, true, "use turned it on");
  assert.deepEqual(netTick(w), [], "turning on is no event");
  w.applyCmd(0, { k: "give", seat: 0, type: "shield", count: 1 });
  assert.equal(packOf(w, h)[0].on, true, "the purchase kept the current piece on");
  const [r] = netTick(w);
  assert.equal(r.pack[0].count, 2);
  assert.equal("on" in r.pack[0], false, "a report has no on");
});
