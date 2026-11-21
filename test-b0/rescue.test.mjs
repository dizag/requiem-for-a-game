// rescue.test.mjs — economy plan (2026-11-21) Task 4: a rescue spares a
// hero's death (lifecycle hero.spare, the mission plugin's state rescued:
// useRescue), and the shield works outside owned mode (the mission layer's
// safe end, read by shieldOn and the shield key).
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const Owned = Core.onMap("test:gen9-50x70");      // the siege setups need room
const { carryOf, setCarry, rescueOf } = await import("../src/plugins/mission/index.js");
const { shieldOn } = await import("../src/core/machine/util.js");
const { SIEGE_SEATS } = await import("../src/plugins/siege/index.js");

const cellOfHero = (w, h) => [Math.round(h.x / w.SCALE), Math.round(h.y / w.SCALE)];
const heroFields = (w) => w.heroes.map(({ x, y, alive, lives, moving }) => ({ x, y, alive, lives, moving }));

// a started classic world, ghosts kept away, the reports array (Task 5's)
function world(opts = {}){
  const w = Core.createWorld({ seed: 3, ...opts });
  w.start(); w.stepTick();
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
  w.reports = [];
  return w;
}
const kit = (w, seat, rescue) =>
  assert.equal(w.applyCmd(0, { k: "kit", seat, bombs: 0, rescue }), true);
// ghost 0 standing on hero h
const ghostOn = (w, h) => { const [x, y] = cellOfHero(w, h); w.ghostSet(0, x, y, 0, 1e9); };

test("no rescue: dies as today", () => {
  const a = world();
  const b = world({ plugins: Core.STD_PLUGINS.filter(p => p.id !== "mission") });
  assert.deepEqual(heroFields(a), heroFields(b));
  const died = a.killHeroes([{ h: a.heroes[0], by: null }], false);
  b.killHeroes([{ h: b.heroes[0], by: null }], false);
  assert.equal(a.heroes[0].alive, false);
  assert.deepEqual(died.map(q => q.h), [a.heroes[0]]);
  assert.deepEqual(heroFields(a), heroFields(b));
  assert.deepEqual(a.reports, []);
});

test("rescue 1: alive, same cell, rescue 0, spent reported", () => {
  const w = world();
  const h = w.heroes[0];
  kit(w, 0, 1);
  assert.equal(rescueOf(w, h), 1);
  const at = cellOfHero(w, h);
  const died = w.killHeroes([{ h, by: null }], false);
  assert.deepEqual(died, []);
  assert.equal(h.alive, true);
  assert.equal(h.moving, false);
  assert.deepEqual(cellOfHero(w, h), at);
  assert.equal(rescueOf(w, h), 0);
  assert.equal(w.layerState.mission.safe[h.id], w.tick + w.numbers.SHIELD_TICKS);
  assert.deepEqual(w.reports, [{ k: "spent", seat: 0, item: "rescue", ref: "rescue" }]);
  // the next death is a real one
  w.reports = [];
  assert.equal(w.killHeroes([{ h, by: null }], false).length, 1);
  assert.equal(h.alive, false);
  assert.deepEqual(w.reports, []);
});

test("rescued carrier keeps the package", () => {
  const w = world();
  const h = w.heroes[0];
  setCarry(w, h, 1);
  kit(w, 0, 1);
  w.killHeroes([{ h, by: null }], false);
  assert.equal(h.alive, true);
  assert.equal(carryOf(w, h), 1);
  assert.equal(w.parcels.size, 0);
  assert.equal(w.reports.some(r => r.k === "pkgDropped"), false);
});

// an owned world (siege), nobody in until a test says so, ghosts standing
function ownedWorld(seed = 9){
  const G = Owned.createWorld({ seed, mode: "conquest" }).cq.start.n0;
  const w = Owned.createWorld({ seed, mode: "conquest", owned: true, nHeroes: SIEGE_SEATS, ghosts: G });
  for (const h of w.heroes) h.alive = false;
  for (const g of w.ghosts) g.rest = 1e9;
  w.reports = [];
  return w;
}
const FOE = 3;

test("rescue in a siege attempt does not fail it", () => {
  const w = ownedWorld();
  const h = w.heroes[FOE];
  h.alive = true; h.deadTo = null;
  kit(w, FOE, 1);
  const siege0 = JSON.stringify(w.layerState.siege);
  const out0 = w.out.length;
  const died = w.killHeroes([{ h, by: { key: "by.ghost" } }], false);
  assert.deepEqual(died, []);
  assert.equal(h.alive, true);
  assert.equal(w.out.length, out0, "no w.out");
  assert.equal(JSON.stringify(w.layerState.siege), siege0, "the siege keeps its attempt");
  // a real ghost: the spared attacker is shielded and stays in
  ghostOn(w, h);
  for (let t = 0; t < 10; t++){ w.stepTick(); assert.equal(h.alive, true, "tick " + t); }
  assert.equal(w.layerState.siege.reenter[FOE] ?? 0, 0);
});

test("shield is on in classic after a rescue", () => {
  const w = world();
  const h = w.heroes[0];
  assert.equal(shieldOn(w, h), false);
  kit(w, 0, 1);
  w.killHeroes([{ h, by: null }], false);
  const end = w.tick + w.numbers.SHIELD_TICKS;
  assert.equal(shieldOn(w, h), true);
  const t0 = w.tick;
  w.tick = end - 1; assert.equal(shieldOn(w, h), true);
  w.tick = end;     assert.equal(shieldOn(w, h), false);
  w.tick = t0;
  // a ghost touch in the window does not kill
  ghostOn(w, h);
  for (let t = 0; t < 10; t++){ w.stepTick(); assert.equal(h.alive, true, "tick " + t); }
  // the window over, the same touch kills (rescue 0)
  w.layerState.mission.safe[h.id] = w.tick;
  ghostOn(w, h);
  let t = 0;
  while (h.alive && t++ < 10) w.stepTick();
  assert.equal(h.alive, false);
});

test("shielded and powered: a frightened ghost is still eaten in classic", () => {
  const w = world();
  const h = w.heroes[0];
  w.layerState.mission.safe[h.id] = w.tick + 1000;
  const M = w.machine;
  const calls = (mode, aState, bState) => M.calls("collide", "hero", "ghost",
    { mode, rel: "none", shield: "on", aState, bState, tpl: "none" });
  assert.equal(calls("classic", "powered", "fright")[0][0], "eatGhost");
  assert.deepEqual(calls("classic", "plain", "normal"), [["pass"]]);
  assert.deepEqual(calls("classic", "powered", "normal"), [["pass"]]);
  assert.deepEqual(calls("conquest", "plain", "normal"), [["pass"]]);
  assert.deepEqual(calls("conquest", "powered", "normal"), [["pass"]]);
  assert.equal(calls("conquest", "powered", "fright")[0][0], "eatGhost");
  // no shield key: as today
  const none = (mode, aState, bState) => M.calls("collide", "hero", "ghost",
    { mode, rel: "none", aState, bState, tpl: "none" });
  assert.deepEqual(none("classic", "plain", "normal"), [["killHero", "a"]]);
  assert.deepEqual(none("conquest", "plain", "normal"), [["killHero", "a"], ["startCool"]]);
});

test("siege shield keys unchanged in owned mode", () => {
  const w = ownedWorld();
  const s = w.layerState.siege;
  const old = (h) => w.tick < s.shield[h.id];
  const shield = (h) => w.machine.states(w, h, ["shielded", "unshielded"]);
  for (const h of w.heroes){
    assert.equal(shieldOn(w, h), old(h));
    assert.deepEqual(shield(h), [old(h) ? "shielded" : "unshielded"]);
  }
  s.shield[FOE] = w.tick + 50;
  assert.equal(shieldOn(w, w.heroes[FOE]), true);
  assert.deepEqual(shield(w.heroes[FOE]), ["shielded"]);
  assert.deepEqual(shield(w.heroes[0]), [old(w.heroes[0]) ? "shielded" : "unshielded"]);
});

test("the rescue shield does not outlive a rebase: the join's kit clears it", () => {
  const w = ownedWorld();
  const h = w.heroes[FOE];
  h.alive = true; h.deadTo = null;
  w.tick = 5000;                                   // a room that ran a while
  kit(w, FOE, 1);
  w.killHeroes([{ h, by: null }], false);
  assert.equal(shieldOn(w, h), true);
  w.rebase();                                      // the room wakes: tick 0
  assert.equal(w.tick, 0);
  kit(w, FOE, 0);                                  // every join stamps kit
  assert.equal(shieldOn(w, h), false);
  assert.equal(w.layerState.mission.safe[h.id], undefined);
  // the shield after a fresh rescue starts from the new clock
  kit(w, FOE, 1);
  w.killHeroes([{ h, by: null }], false);
  assert.equal(w.layerState.mission.safe[h.id], w.numbers.SHIELD_TICKS);
});
