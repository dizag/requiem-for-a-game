// machine-states.test.mjs — state machine Task 2: the states layer. A state
// is a row of condition names (all must hold, "!x" negates); a name is a
// derived state of the same layer or a registered check. States are derived
// on every read from today's fields, never stored: no new fields anywhere.
import { test } from "node:test";
import assert from "node:assert/strict";

const { createChecks, deriveStates, registerBaseChecks } = await import("../src/core/machine/states.js");
const { createMachine } = await import("../src/core/machine/machine.js");
const { createMethods } = await import("../src/core/machine/methods.js");
const BASE_STATES = (await import("../src/config/layers/states.json", { with: { type: "json" } })).default;
const Core = await import("./fixtures/core.mjs");
const { loadPlugins } = await import("../src/core/plugins.js");
const GHOST_HUNT = (await import("../src/plugins/ghost-hunt/index.js")).default;
const GHOST_MODS = (await import("../src/plugins/ghost-mods/index.js")).default;
// state machine Task 5: the hunt and rush rows moved to their plugins'
// `tables` (ghost-hunt, ghost-mods); the full state table is the base rows
// plus theirs, in the STD plugin order
const STATES = { ...BASE_STATES, ...GHOST_HUNT.tables.states, ...GHOST_MODS.tables.states };
// state machine Task 8 added the ghost's behavior states (the ghostBehavior
// layer's keys and what they need, layer-ghost-behavior.test.mjs) and
// ghost-hunt's "hunter" (the ghostTemplate layer); these tests read the
// others, the speed and hero states, in the same key order
const T8 = new Set(["owned", "classic", "orderable", "obeying", "templated", "roaming",
  "panicking", "scatter", "fleeing", "straying", "chasing", "wandering", "wanderDot",
  "wanderOpen", "hunter"]);
// state machine Task 9 added the timers layer's states (layer-timers.test.mjs)
const T9 = new Set(["charged", "resting", "reviving", "panicOn", "panicOff", "coolOver"]);
// state machine Task 10 added the spawn layer's states (layer-spawn.test.mjs);
// maps are data removed the generated maze's (nestMap, openMap, openBirth,
// energStart)
const T10 = new Set(["nestOpen", "nestShut", "nestBirth", "energRoom"]);
// state machine Task 11 added the goals layer's states (layer-goals.test.mjs)
const T11 = new Set(["classicCleared", "conquestCleared", "attemptLost", "exitWon", "allCaught"]);
// state machine Task 12 added the seats layer's state (layer-seats.test.mjs)
const T12 = new Set(["seatFree"]);
// state machine Task 13 added the lifecycle layer's states and the spawn
// queue's (layer-lifecycle.test.mjs)
const T13 = new Set(["queueDue", "turning", "walled", "idle", "resumeTurn", "resumeHead",
  "resumeAhead", "attemptStart", "ownedStart", "cmdAllowed"]);
// state machine Task 14 added the visibility layer's states (a View ctx
// subject, never a hero or a ghost; visibility.test.mjs)
const T14 = new Set(["visOwner", "visStealth", "visPlain"]);
// state machine Task 15 added the lobby layer's states (a lobby subject
// {S, r}, never a hero or a ghost; lobby-model.test.mjs)
const T15 = new Set(["myRoomNone", "myRoomDone", "myRoomLive"]);
// the final review added the interaction keys' states (power, sides, the
// ghost's calm; tested below)
const TFR = new Set(["graced", "drained", "calm", "sideNone", "sideOwn", "sideForeign"]);
// the follow-up added the key shield's states (sim.js shieldOf; tested below)
const TFU = new Set(["shielded", "unshielded"]);
const NAMES = Object.keys(STATES).filter((n) => !T8.has(n) && !T9.has(n) && !T10.has(n) &&
  !T11.has(n) && !T12.has(n) && !T13.has(n) && !T14.has(n) && !T15.has(n) && !TFR.has(n) &&
  !TFU.has(n));
const derive = (checks, w, o) => deriveStates(STATES, checks, w, o, NAMES);
// the STD machine: the check hasOrder reads the plugins' layer ghostOrder
// through w.machine (ghost-orders' rows: an order slot in the layer state)
const MACH = createMachine(loadPlugins(Core.STD_PLUGINS).machine);

// the base checks plus the plugins' (tplHunt, rushNear); `stubs` replace any
const registry = (stubs = {}) => {
  const all = {};
  const into = { register: (name, fn) => { all[name] = fn; } };
  registerBaseChecks(into);
  Object.assign(all, GHOST_HUNT.checks, GHOST_MODS.checks, stubs);
  const checks = createChecks();
  Object.entries(all).forEach(([name, fn]) => checks.register(name, fn));
  return checks;
};

// a plain world: no mode, no templates, no orders, no dots unless given
const fakeWorld = (over = {}) => ({
  SCALE: 1000, mode: "conquest", frt: false, dots: new Set(), tpl: [null],
  machine: MACH, heroes: [], ...over,
});
// ghost 0 ordered to chase hero 0 (alive)
const ORDERED = { layerState: { orders: { s: [{ ev: 1, act: "chase", cell: null, hero: 0 }] } },
                  heroes: [{ id: 0, x: 3000, y: 1000, alive: true, pow: 0 }] };
const ghostAt = (x, y, over = {}) => ({ ci: 0, x: x * 1000, y: y * 1000, eaten: false, ...over });

test("states: onDot inactive while frightened", () => {
  const checks = registry();
  const g = ghostAt(3, 4);
  const dots = new Set([3 * 1000 + 4]);
  assert.ok(derive(checks, fakeWorld({ dots }), g).includes("onDot"));
  const scared = derive(checks, fakeWorld({ dots, frt: true }), g);
  assert.ok(scared.includes("frightened"));
  assert.ok(!scared.includes("onDot"));

  // the machine walks the derived states: default, then the active ones
  const methods = createMethods();
  methods.register("log", (acc, env, n) => [...(acc ?? []), n]);
  const n = "hero.powerSpeed";
  const speed = { default: { ghost: { pace: [["log", n]] } },
    frightened: { ghost: { pace: [["log", n], ["log", n]] } },
    onDot: { ghost: { pace: [["log", n], ["log", n], ["log", n]] } } };
  const m = createMachine({ layers: { states: STATES, speed }, methods, checks });
  assert.equal(m.value("speed", "ghost", "pace", fakeWorld({ dots }), g).length, 4);
  assert.equal(m.value("speed", "ghost", "pace", fakeWorld({ dots, frt: true }), g).length, 3);
  assert.equal(m.value("speed", "ghost", "pace", fakeWorld(), g).length, 1);
});

test("states: hunt inactive when ordered", () => {
  const checks = registry();
  const g = ghostAt(1, 1);
  const hunter = { mode: "owned", tpl: [{ kind: "ghost.hunt" }] };
  assert.deepEqual(derive(checks, fakeWorld(hunter), g), ["hunt"]);
  const ordered = derive(checks, fakeWorld({ ...hunter, ...ORDERED }), g);
  assert.deepEqual(ordered, ["ordered"]);
  // a HUNT template counts in owned mode only (today's ghostSpeed gate)
  assert.deepEqual(derive(checks, fakeWorld({ tpl: hunter.tpl }), g), []);
});

test("states: rush inactive when ordered", () => {
  const checks = registry({ rushNear: () => true });
  const g = ghostAt(1, 1);
  const hunter = { mode: "owned", tpl: [{ kind: "ghost.hunt", mod: "rush" }] };
  // rush beats hunt (today RUSH answers ghostSpeed before the type)
  assert.deepEqual(derive(checks, fakeWorld(hunter), g), ["rush"]);
  const ordered = derive(checks, fakeWorld({ ...hunter, ...ORDERED }), g);
  assert.deepEqual(ordered, ["ordered"]);
});

test("states: negation !x", () => {
  const checks = createChecks();
  let on = true;
  checks.register("c", () => on);
  const layer = { a: ["c"], b: ["!c"], both: ["a", "!b"], none: ["!a", "!both"] };
  assert.deepEqual(deriveStates(layer, checks, {}, {}), ["a", "both"]);
  on = false;
  assert.deepEqual(deriveStates(layer, checks, {}, {}), ["b", "none"]);
});

test("states: no new fields: Object.keys(world snapshot) unchanged after derive", () => {
  const w = Core.createWorld({ seed: 5, mode: "conquest", owned: true, nHeroes: 2 });
  assert.equal(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: 0, kind: "ghost.hunt" }), true);
  assert.equal(w.applyCmd(w.ownerSeat, { k: "mod", ghost: 0, mod: "rush" }), true);
  for (let i = 0; i < 40; i++) w.stepTick();
  const checks = registry();
  const shape = () => ({
    world: Object.keys(w), heroes: w.heroes.map((h) => Object.keys(h)),
    ghosts: w.ghosts.map((g) => Object.keys(g)), snapshot: w.snapshot(), serialize: w.serialize(),
  });
  const before = shape();
  [...w.heroes, ...w.ghosts].forEach((o) => deriveStates(STATES, checks, w, o));
  assert.deepEqual(shape(), before);
});

test("states: unknown check in states.json throws at load", () => {
  const methods = createMethods(), checks = registry();
  const load = (states) => () => createMachine({ layers: { states }, methods, checks });
  load(STATES)();
  assert.throws(load({ ...STATES, odd: ["nope"] }), /layer states: unknown check nope/);
  assert.throws(load({ ...STATES, odd: ["!nope"] }), /layer states: unknown check nope/);
  assert.throws(load({ ...STATES, eaten: ["alive"] }), /layer states: eaten is both a state and a check/);
  assert.throws(load({ x: ["!y"], y: ["x"] }), /layer states: cycle x -> y -> x/);
  assert.throws(load({ x: "alive" }), /layer states: x must be a list of condition names/);
});

// final review: the interaction keys come from these states; for every
// subject exactly one state of each dim holds
test("states: the interaction keys' dims are exclusive and cover every case", () => {
  const checks = registry();
  const one = (w, o, names) => deriveStates(STATES, checks, w, o, names);
  const POW = ["charged", "graced", "drained"], GHOST = ["eyes", "frightened", "calm"];
  const SIDE = ["sideNone", "sideOwn", "sideForeign"];
  for (const mode of ["classic", "conquest", "owned"])
    for (const pow of [0, 5])
      for (const held of [false, true]) {
        const w = fakeWorld({ mode, ownerSeat: 0, powHeld: () => held });
        const on = one(w, { id: 1, pow, alive: true }, POW);
        assert.equal(on.length, 1, JSON.stringify({ mode, pow, held }));
        const want = pow > 0 ? "charged" : (mode === "owned" && held ? "graced" : "drained");
        assert.deepEqual(on, [want]);
      }
  for (const frt of [false, true])
    for (const eaten of [false, true])
      assert.equal(one(fakeWorld({ frt }), { eaten }, GHOST).length, 1);
  for (const mode of ["classic", "conquest", "owned"])
    for (const id of [0, 1]) {
      const w = fakeWorld({ mode, ownerSeat: 0 });
      assert.equal(one(w, { id }, SIDE).length, 1);
    }
});

// the follow-up: the key shield ("on" / "off") comes from the states
// shielded / unshielded (the check shieldOn: owned, w.tick < shield[seat])
test("shielded / unshielded: exactly one holds, from the siege shield's end tick", () => {
  const checks = registry();
  const SH = ["shielded", "unshielded"];
  const owned = (end) => fakeWorld({ mode: "owned", tick: 10, layerState: { siege: { shield: [end] } } });
  const h = { id: 0, alive: true, pow: 0 };
  assert.deepEqual(deriveStates(STATES, checks, owned(11), h, SH), ["shielded"]);
  assert.deepEqual(deriveStates(STATES, checks, owned(10), h, SH), ["unshielded"]);
  assert.deepEqual(deriveStates(STATES, checks, fakeWorld(), h, SH), ["unshielded"], "no siege: off");
});
