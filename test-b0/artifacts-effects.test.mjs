// artifacts-effects.test.mjs — artifacts plan 2026-11-22, Task 6: the
// effects (spec §6.3, §6.5): shield (absorbs while selected), speed (faster
// while selected), dash (a paid burst that runs out on its own), life (hp up
// to hpMax). Timed effects tick only while selected and only for an alive
// hero in play. The bombs plugin still answers use until Task 7, so the use
// tests run on STD without bombs (as Task 5's).
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { artOf, packOf, setPack, selOf } = await import("../src/plugins/artifacts/layer.js");
const { CATALOG } = await import("../src/plugins/artifacts/catalog.js");
const { fresh } = await import("../src/plugins/artifacts/pack.js");
const { INTENT, DIRS, HALF_TURN } = await import("../src/core/units.js");
const { STD_PLUGINS } = await import("../src/plugins/index.js");

const NEXT = INTENT.indexOf("next");
const USE = INTENT.indexOf("use");
const WEST = 3;
const T = CATALOG.types;

// follow-up 2026-11-22: a timed slot runs only once turned on; the older
// tests here start with the piece already on (on = true)
const slot = (type, count = 1, on = true) => ({ type, count, ...fresh(CATALOG, type), on });

// a started world on STD without bombs, ghosts kept away
function world(opts = {}){
  const w = Core.createWorld({ seed: 3, plugins: STD_PLUGINS, ...opts });
  w.start(); w.stepTick();
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
  return w;
}
const run = (w, n, codes = [0, 0]) => { for (let i = 0; i < n; i++) w.stepTick(codes); };
const kOf = (w, h) => w.machine.value("speed", "hero", "pace", w, h).k;

test("selected speed is faster", () => {
  const moved = (pack) => {
    const w = world();
    const h = w.heroes[0];
    w.placeHero(h, 14, 27, WEST);
    setPack(w, h, pack);
    const x0 = h.x;
    run(w, 40);
    return x0 - h.x;
  };
  const slow = moved([]), fast = moved([slot("speed")]);
  assert.ok(slow > 0, "the plain hero moved");
  assert.ok(fast > slow, "speed moved more: " + fast + " > " + slow);
});

test("speed timer runs only while selected", () => {
  const w = world();
  const h = w.heroes[0];
  setPack(w, h, [slot("speed"), slot("jump")]);
  run(w, 10);
  assert.equal(packOf(w, h)[0].left, T.speed.durTicks - 10);
  w.stepTick([NEXT]);
  assert.equal(selOf(w, h).type, "jump");
  const left = packOf(w, h)[0].left;
  run(w, 10);
  assert.equal(packOf(w, h)[0].left, left);
});

test("timer frozen while dead", () => {
  const w = world({ nHeroes: 2 });
  const [a, b] = w.heroes;
  setPack(w, a, [slot("speed")]);
  w.killHeroes([{ h: b, by: null }], false);
  assert.equal(b.alive, false);
  // artifacts T8: death drops the pack and ends the dash (floor.js
  // scatterPack); a dead hero's pack set afterwards (a kit) must not run
  setPack(w, b, [slot("shield")]);
  artOf(w).dash[b.id] = 5;
  run(w, 10);
  assert.equal(w.state, "play", "the world still runs");
  assert.equal(packOf(w, a)[0].left, T.speed.durTicks - 10, "the alive hero's timer ran");
  assert.equal(packOf(w, b)[0].left, T.shield.durTicks, "the dead hero's timer did not");
  assert.equal(artOf(w).dash[b.id], 5, "the dead hero's dash did not");
});

test("dash runs out even after switching", () => {
  const w = world();
  const h = w.heroes[0];
  setPack(w, h, [slot("dash", 2), slot("jump")]);
  w.stepTick([USE]);
  assert.equal(artOf(w).dash[h.id], T.dash.durTicks);
  assert.equal(packOf(w, h)[0].count, 1, "one dash spent");
  w.stepTick([NEXT]);
  assert.equal(selOf(w, h).type, "jump");
  assert.equal(artOf(w).dash[h.id], T.dash.durTicks - 1);
  run(w, T.dash.durTicks - 1);
  assert.equal(artOf(w).dash[h.id] ?? 0, 0);
  assert.equal(kOf(w, h), 1000, "back to the base pace");
});

test("dash and speed take the larger", () => {
  const w = world();
  const h = w.heroes[0];
  assert.equal(kOf(w, h), 1000);
  setPack(w, h, [slot("speed")]);
  assert.equal(kOf(w, h), 1300);
  artOf(w).dash[h.id] = 3;
  assert.equal(kOf(w, h), 2500);
  setPack(w, h, []);
  assert.equal(kOf(w, h), 2500, "the dash alone");
});

test("life adds hp up to max", () => {
  const w = world();
  const h = w.heroes[0];
  h.hp = 9;
  setPack(w, h, [slot("life", 2)]);
  w.stepTick([USE]);
  assert.equal(h.hp, 10);
  assert.equal(packOf(w, h)[0].count, 1, "one life spent");
  run(w, 3);
  const back = (h.h + HALF_TURN) % DIRS.length;
  assert.notEqual(h.want, back);
  w.stepTick([USE]);
  assert.equal(h.hp, 10);
  assert.equal(packOf(w, h)[0].count, 1, "not spent at hpMax");
  assert.notEqual(h.want, back, "no turn back (owner 2026-11-28)");
});

test("shield absorbs bomb points", () => {
  const w = world();
  const h = w.heroes[0];
  setPack(w, h, [slot("shield")]);
  assert.equal(w.hurtHero(h, 2, "bomb", null), "none");
  assert.equal(packOf(w, h)[0].hp, 3);
  assert.equal(h.alive, true);
});

test("shield unselected does not absorb", () => {
  const w = world();
  const h = w.heroes[0];
  setPack(w, h, [slot("jump"), slot("shield")]);
  assert.equal(w.hurtHero(h, 2, "bomb", null), "died");
  assert.equal(h.alive, false);
});

test("shield ignores ghosts", () => {
  const w = world();
  const h = w.heroes[0];
  setPack(w, h, [slot("shield")]);
  const g = w.ghosts[0];
  g.x = h.x; g.y = h.y; g.rest = 0;
  w.stepTick([0]);
  assert.equal(h.alive, false);
});

test("third bomb breaks shield and kills", () => {
  const w = world();
  const h = w.heroes[0];
  setPack(w, h, [slot("shield", 2)]);
  assert.equal(w.hurtHero(h, 2, "bomb", null), "none");
  assert.equal(packOf(w, h)[0].hp, 3);
  assert.equal(w.hurtHero(h, 2, "bomb", null), "none");
  assert.equal(packOf(w, h)[0].hp, 1);
  // the piece breaks (1 point), the rest reaches the hero, not the next piece
  assert.equal(w.hurtHero(h, 2, "bomb", null), "died");
  assert.equal(h.alive, false);
});

test("a shield takes shots, not more than its piece", () => {
  const w = world();
  const h = w.heroes[0];
  setPack(w, h, [slot("shield")]);
  packOf(w, h)[0].hp = 1;
  assert.equal(w.hurtHero(h, 3, "shot", null), "hurt");
  assert.equal(h.hp, 3, "2 of 3 reach the hero");
  assert.equal(packOf(w, h).length, 0, "the piece broke");
});

test("dash ticks enter the checksum and round-trip", () => {
  const w = world();
  const h = w.heroes[0];
  setPack(w, h, [slot("dash")]);
  const before = w.wireHash();
  w.stepTick([USE]);
  assert.notEqual(w.wireHash(), before);
  const snap = w.serialize();
  const v = world();
  v.restore(snap);
  assert.equal(artOf(v).dash[h.id], artOf(w).dash[h.id]);
  assert.equal(v.wireHash(), w.wireHash());
});

// follow-up 2026-11-22: timed artifacts start only by hand (the use button)
const back = (h) => (h.h + HALF_TURN) % DIRS.length;

test("a timed slot starts off: no tick, no speed, no shield", () => {
  const w = world();
  const h = w.heroes[0];
  setPack(w, h, [slot("speed", 1, false)]);
  run(w, 10);
  assert.equal(packOf(w, h)[0].left, T.speed.durTicks, "an off speed does not run down");
  assert.equal(kOf(w, h), 1000, "an off speed gives no pace");
  setPack(w, h, [slot("shield", 1, false)]);
  const hp = h.hp;
  assert.equal(w.hurtHero(h, 1, "shot", null), "hurt", "an off shield absorbs nothing");
  assert.equal(h.hp, hp - 1);
  assert.equal(packOf(w, h)[0].hp, T.shield.hp);
});

test("use turns a timed slot on; a second use does nothing (no turn back)", () => {
  const w = world();
  const h = w.heroes[0];
  setPack(w, h, [slot("speed", 1, false)]);
  w.stepTick([USE]);
  assert.equal(packOf(w, h)[0].on, true);
  assert.equal(packOf(w, h)[0].count, 1, "turning on spends nothing");
  assert.equal(kOf(w, h), 1300);
  const left = packOf(w, h)[0].left;
  run(w, 3);
  assert.equal(packOf(w, h)[0].left, left - 3, "it runs");
  const turned = back(h);
  assert.notEqual(h.want, turned);
  w.stepTick([USE]);
  assert.equal(packOf(w, h)[0].on, true);
  assert.notEqual(h.want, turned, "already on: nothing, no turn back");
});

test("switching away pauses an on slot; it resumes when selected again", () => {
  const w = world();
  const h = w.heroes[0];
  setPack(w, h, [slot("speed", 1, false), slot("jump")]);
  w.stepTick([USE]);
  w.stepTick([NEXT]);
  const left = packOf(w, h)[0].left;
  run(w, 5);
  assert.equal(packOf(w, h)[0].left, left, "paused while not selected");
  assert.equal(packOf(w, h)[0].on, true, "it stays on");
  w.stepTick([NEXT]);
  run(w, 5);
  assert.ok(packOf(w, h)[0].left < left, "it runs again");
});

test("the next piece of a stack is fresh and off", () => {
  const w = world();
  const h = w.heroes[0];
  setPack(w, h, [slot("speed", 2)]);
  packOf(w, h)[0].left = 1;
  run(w, 1);
  assert.deepEqual(packOf(w, h)[0], { type: "speed", count: 1, left: T.speed.durTicks, hp: null, on: false });
  run(w, 5);
  assert.equal(packOf(w, h)[0].left, T.speed.durTicks, "the new piece waits for the use button");
  setPack(w, h, [slot("shield", 2)]);
  packOf(w, h)[0].hp = 1;
  w.hurtHero(h, 1, "bomb", null);
  assert.equal(packOf(w, h)[0].count, 1, "the broken piece is gone");
  assert.equal(packOf(w, h)[0].on, false, "the next shield is off");
});

test("a used-up shield does not start the speed behind it", () => {
  const w = world();
  const h = w.heroes[0];
  setPack(w, h, [slot("shield"), slot("speed", 1, false)]);
  packOf(w, h)[0].left = 1;
  run(w, 1);
  assert.equal(selOf(w, h).type, "speed", "the selection moved on");
  run(w, 5);
  assert.equal(selOf(w, h).left, T.speed.durTicks, "the speed did not start by itself");
  assert.equal(kOf(w, h), 1000);
});

test("on enters the checksum and round-trips", () => {
  const w = world();
  const h = w.heroes[0];
  setPack(w, h, [slot("speed", 1, false)]);
  const before = w.wireHash();
  w.stepTick([USE]);
  assert.notEqual(w.wireHash(), before);
  const v = world();
  v.restore(w.serialize());
  assert.equal(packOf(v, h)[0].on, true);
  assert.equal(v.wireHash(), w.wireHash());
});
