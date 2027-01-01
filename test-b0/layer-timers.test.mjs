// layer-timers.test.mjs — state machine Task 9: the per-tick timers are the
// machine's `timers` layer, timers[state][world|hero|ghost][tick|schedule|
// substep|cool] (src/config/layers/timers.json): the energizer schedule
// (every energizers.recharge ticks of attempt time), the hero's power
// countdown (SUB_MS per substep), the scatter window (w.sct) and the panic
// flag (w.frt), the eaten ghost's rest and revival, the cool reset; the
// plugins' old onTick hooks are rows of their own states under world.tick.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { loadPlugins } = await import("../src/core/plugins.js");
const { SUB_MS, TICK_MS } = await import("../src/core/units.js");
const { BASE_TABLES } = await import("../src/config/layers/index.js");
const { createMachine } = await import("../src/core/machine/machine.js");

const timers = (w, obj, prop, subject) => w.machine.value("timers", obj, prop, w, subject);

test("timers: energizer every RECHARGE_TICKS of attempt time", () => {
  assert.deepEqual(BASE_TABLES.timers.default.world.schedule,
    // Task 10: where it goes is the spawn layer's (placePickup since maps are data)
    [["every", "energizers.recharge", "spawnEnergizer"]]);
  const w = Core.createWorld({ seed: 3, mode: "conquest" });
  const R = w.numbers.RECHARGE_TICKS;
  const fresh = () => { w.energ.clear(); w.dots.clear(); };
  w.cq.t0 = 7;
  fresh(); w.tick = 7 + R + 1; timers(w, "world", "schedule", w);
  assert.equal(w.energ.size, 0, "off the schedule: nothing");
  fresh(); w.tick = 7 + 2 * R; timers(w, "world", "schedule", w);
  assert.equal(w.energ.size, 1, "attempt tick 2R: one energizer");
  fresh(); w.tick = 2 * R; timers(w, "world", "schedule", w);
  assert.equal(w.energ.size, 0, "absolute tick 2R is not attempt time");
  const c = Core.createWorld({ seed: 3 });
  c.energ.clear(); c.dots.clear(); c.tick = R;
  timers(c, "world", "schedule", c);
  assert.equal(c.energ.size, 1, "classic: attempt time is w.tick");
});

test("timers: pow decreases SUB_MS per substep", () => {
  const w = Core.createWorld({ seed: 3 });
  const [h] = w.heroes;
  h.pow = 1000;
  timers(w, "hero", "substep", h);
  assert.equal(h.pow, 1000 - SUB_MS);
  h.alive = false;
  timers(w, "hero", "substep", h);
  assert.equal(h.pow, 1000 - 2 * SUB_MS, "a dead hero's power runs out too");
  h.pow = 0;
  timers(w, "hero", "substep", h);
  assert.equal(h.pow, 0, "no power: nothing");
  const s = Core.createWorld({ seed: 3 });
  s.start();
  s.heroes[0].pow = 1000;
  s.stepTick();
  assert.equal(s.heroes[0].pow, 1000 - TICK_MS, "one tick = TICK_MS / SUB_MS substeps");
});

test("timers: scatter window from SCT_PERIOD/SCT_WINDOW", () => {
  const w = Core.createWorld({ seed: 3 });
  const P = w.numbers.SCT_PERIOD, W = w.numbers.SCT_WINDOW;
  w.tick = P - W - 1; timers(w, "world", "substep", w);
  assert.equal(w.sct, false);
  w.tick = P - W; timers(w, "world", "substep", w);
  assert.equal(w.sct, true);
  w.tick = P; timers(w, "world", "substep", w);
  assert.equal(w.sct, false, "a new cycle hunts first");
  // the old opts knobs keep winning over the numbers
  const o = Core.createWorld({ seed: 3, sctPeriod: 100, sctWindow: 10 });
  o.tick = 89; timers(o, "world", "substep", o);
  assert.equal(o.sct, false);
  o.tick = 90; timers(o, "world", "substep", o);
  assert.equal(o.sct, true);
});

test("timers: onTick hook gone (HOOKS has no onTick)", () => {
  const p = { id: "tick-probe", version: 1, hooks: { onTick(){} } };
  assert.throws(() => loadPlugins([p]), /unknown hook onTick/);
  for (const q of Core.STD_PLUGINS)
    assert.equal(Object.hasOwn(q.hooks ?? {}, "onTick"), false, q.id);
  // the old hooks are rows under world.tick, in plugin order
  const rows = Core.STD_PLUGINS.filter(q => q.tables && q.tables.timers)
    .map(q => [q.id, Object.keys(q.tables.timers)]);
  // state machine Task 16: siegeCalm is the old noFright hook (world.hold)
  // bombs spec Ruling 1: STD carries the bombs layer; its timers row
  // (bombsOn: the box schedule) comes last (Ruling 2); world map Task 2
  // (fix round 1): portals' row (portalsClock: unpark a seat back in) after it;
  // artifacts T6: the artifacts row (artsOn: artTick) after ghost-ambush;
  // artifacts T7: the bombs row is gone (artsOn runs the fuse and flames)
  // artifacts T8: artRoom (the floor spawn schedule) after artsOn
  // owner 2026-11-28: towers first (towersClock: a flag energizer comes back)
  assert.deepEqual(rows, [["towers", ["towersClock"]], ["siege", ["siegeClock", "siegeCalm"]], ["ghost-orders", ["ordersClock"]],
                          ["ghost-ambush", ["ambushClock"]], ["ghost-position", ["positionClock"]], ["artifacts", ["artsOn", "artRoom"]],
                          ["portals", ["portalsClock"]], ["mission", ["goalClock"]],
                          ["spawn-shield", ["spawnClock"]], ["gates", ["gatesClock"]]]);
  // owner 2026-12-08: POSITION: ghost-position's positionClock after ghost-ambush
  // owner 2026-11-29: spawn-shield last (spawnClock: the spawn shield marks)
  // owner 2026-12-06: mission's goalClock (a carrier on its goal cell) before it
});

test("timers: panic (w.frt) while an alive hero has power, never in owned", () => {
  const w = Core.createWorld({ seed: 3 });
  const [h] = w.heroes;
  h.pow = 0; timers(w, "world", "substep", w);
  assert.equal(w.frt, false);
  h.pow = 500; timers(w, "world", "substep", w);
  assert.equal(w.frt, true);
  h.alive = false; timers(w, "world", "substep", w);
  assert.equal(w.frt, false, "a dead hero's power frightens nobody");
  const o = Core.createWorld({ seed: 3, mode: "conquest", owned: true });
  o.heroes[0].pow = 500; timers(o, "world", "substep", o);
  assert.equal(o.frt, false, "siege: no fright in owned");
});

test("timers: an eaten ghost rests, then revives; a resting ghost waits", () => {
  const w = Core.createWorld({ seed: 3 });
  const [g] = w.ghosts;
  g.eaten = true; g.rest = 2 * SUB_MS;
  assert.equal(timers(w, "ghost", "substep", g), "wait");
  assert.equal(g.rest, SUB_MS);
  assert.equal(timers(w, "ghost", "substep", g), "wait");
  assert.equal(g.rest, 0);
  assert.equal(g.eaten, true, "revives on the next substep");
  assert.notEqual(timers(w, "ghost", "substep", g), "wait");
  assert.equal(g.eaten, false);
  assert.notEqual(timers(w, "ghost", "substep", g), "wait", "awake: it moves");
});

test("timers: cool ends at coolUntil with the attempt reset", () => {
  const w = Core.createWorld({ seed: 3, mode: "conquest" });
  w.state = "cool"; w.cq.coolUntil = 50; w.tick = 49;
  timers(w, "world", "cool", w);
  assert.equal(w.cq.coolUntil, 50, "not yet");
  w.tick = 50;
  timers(w, "world", "cool", w);
  assert.equal(w.cq.coolUntil, -1, "reset");
  assert.equal(w.cq.attempt, 2);
});

test("timers: the loader keeps field and method names, vets them, skips the note", () => {
  const bundle = loadPlugins([]).machine;
  // a layer of its own: the base timers layer has its note already (a
  // second "//" in one layer is a duplicate leaf)
  const make = (timers) =>
    createMachine({ ...bundle, sources: [...bundle.sources, { id: "probe", layers: { probe: timers } }] });
  const m = make({ "//": "a note", charged: { hero: { probe: [["countdown", "pow"]] } } });
  const w = Core.createWorld({ seed: 3 }), h = { pow: 100 };
  m.value("probe", "hero", "probe", w, h);
  assert.equal(h.pow, 100 - SUB_MS);
  assert.throws(() => make({ charged: { hero: { probe: [["countdown", "lives"]] } } }), /unknown argument lives/);
  assert.throws(() => make({ default: { world: { probe: [["every", "energizers.recharge", "nope"]] } } }),
    /unknown argument nope/);
});
