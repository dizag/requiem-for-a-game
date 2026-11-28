// seat-events.test.mjs — net protocol §6.1 (plan Task 5): a seat joining,
// leaving, going away or coming back is a core event. w.applySys(seat,
// {k: "in"|"out"|"away"|"back"}) is the machine's seats layer (state
// machine Task 12, was the hooks onSeatIn/onSeatOut/onSeatAway/onSeatBack,
// the first that returned true handling it): a plugin's state that takes
// the event (its hero[kind] row) does what its row says;
// none = the core's row seatFree, exactly the old stage effect: in/back set
// alive=true, moving=false; out/away set alive=false, moving=false. Two
// plugin states taking one event is an error, never first-match.
// In memory every stage list is [seat, kind]; the relay's bundle line (tl)
// stays [seat, tick, 1|0] on the wire until Task 10 (spec §6.7).
// The {k:"exit"} command (core-cmds) takes a living seat out through the
// same event; a later relay "out" for that seat changes nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Core = await import("./fixtures/core.mjs");
const { buildBundle, replayBundle } = await import("../src/adapters/net-relay/catchup.js");
const RelayCatchup = require("../net-catchup.js");     // the relay's buildBundle

const plug = (id, more) => ({ id, version: 1, layers: [], kinds: [], templates: [], hooks: {}, cmds: {}, ...more });

function codesOf(seed, n, N){
  let s = seed >>> 0; const out = [];
  for (let i = 0; i < n; i++){
    const f = [];
    for (let k = 0; k < N; k++){
      s = (Math.imul(s, 1103515245) + 12345) >>> 0;
      f.push((s >>> 16) % 7 === 0 ? 1 + ((s >>> 8) % 3) : 0);
    }
    out.push(f);
  }
  return out;
}

test("default in/out equals legacy", () => {
  const N = 3, T = 400, seed = 777;
  const codes = codesOf(91, T, N);
  // stage events: [tick, seat, kind]; each kind on several seats and ticks
  const evs = [[20, 1, "out"], [60, 1, "in"], [90, 2, "away"], [130, 2, "back"],
               [150, 0, "out"], [151, 0, "out"], [200, 0, "in"], [250, 1, "away"],
               [251, 2, "out"], [300, 1, "back"], [300, 2, "in"]];
  const legacy = Core.createWorld({ seed, nHeroes: N });
  const sys = Core.createWorld({ seed, nHeroes: N });
  legacy.start(); sys.start();
  const alive = { in: true, back: true, out: false, away: false };
  for (let t = 0; t < T; t++){
    for (const [tk, s, k] of evs) if (tk === t){
      const h = legacy.heroes[s];
      h.alive = alive[k]; h.moving = false;          // the old stage write
      sys.applySys(s, { k });
    }
    legacy.stepTick(codes[t]); sys.stepTick(codes[t]);
    assert.equal(sys.tickHash(), legacy.tickHash(), "tick " + t);
  }
  assert.equal(sys.serialize(), legacy.serialize());
  // a seat with no hero is ignored, an unknown kind is refused
  sys.applySys(9, { k: "in" });
  assert.throws(() => sys.applySys(0, { k: "gone" }), /applySys: unknown kind gone/);
});

// state machine Task 12 (replaces "hook handles in": the hooks are gone,
// a plugin takes a seat event with seats rows under a state of its own)
test("a plugin's seats row handles in", () => {
  const seen = [];
  const mover = plug("mover", {
    tables: {
      states: { moverIn: [], moverOut: ["moverWants"] },
      seats: {
        moverIn:  { hero: { in:  [["moverIn"]] } },
        moverOut: { hero: { out: [["moverOut"]] } },
      },
    },
    checks: { moverWants: () => false },
    methods: {
      moverIn(acc, { subject }){
        seen.push(["mover", subject.seat, subject.kind]);
        const h = subject.hero;
        h.x = 1 * Core.SCALE; h.y = 1 * Core.SCALE; h.alive = true; h.moving = false;
        return acc;
      },
      moverOut(acc){ seen.push(["mover-out"]); return acc; },
    },
  });
  const w = Core.createWorld({ seed: 5, nHeroes: 2, plugins: [...Core.STD_PLUGINS, mover] });
  w.start();
  w.applySys(1, { k: "out" });                       // its state does not hold: the default
  assert.equal(w.heroes[1].alive, false);
  w.applySys(1, { k: "in" });
  assert.deepEqual(seen, [["mover", 1, "in"]], "the out state did not hold; in ran once");
  const h = w.heroes[1];
  assert.equal(h.x, Core.SCALE); assert.equal(h.y, Core.SCALE);
  assert.equal(h.alive, true);
  // the same event with no plugin row leaves the hero where it was
  const d = Core.createWorld({ seed: 5, nHeroes: 2 });
  d.start();
  const x0 = d.heroes[1].x, y0 = d.heroes[1].y;
  d.applySys(1, { k: "out" }); d.applySys(1, { k: "in" });
  assert.deepEqual([d.heroes[1].x, d.heroes[1].y, d.heroes[1].alive], [x0, y0, true]);
  assert.notDeepEqual([x0, y0], [Core.SCALE, Core.SCALE], "the row did move it");
  // a second plugin taking the same event: an error, not first-match
  const late = plug("late", {
    tables: { states: { lateIn: [] }, seats: { lateIn: { hero: { in: [["setAlive", true]] } } } },
  });
  const two = Core.createWorld({ seed: 5, nHeroes: 2, plugins: [...Core.STD_PLUGINS, mover, late] });
  two.start();
  assert.throws(() => two.applySys(1, { k: "in" }), /seats: a seat event taken twice/);
});

test("exit then out is idempotent", () => {
  const w = Core.createWorld({ seed: 11, nHeroes: 2 });
  w.start();
  w.stepTick([1, 2]);
  assert.equal(w.applyCmd(1, { k: "exit" }), true);
  assert.equal(w.heroes[1].alive, false);
  assert.equal(w.heroes[1].moving, false);
  const h1 = w.tickHash(), s1 = w.serialize();
  w.applySys(1, { k: "out" });                       // the relay's later out
  assert.equal(w.tickHash(), h1);
  assert.equal(w.serialize(), s1);
  assert.equal(w.applyCmd(1, { k: "exit" }), false, "a seat already out cannot exit");
  assert.equal(w.serialize(), s1);
  assert.equal(w.heroes[0].alive, true, "the other seat is untouched");
});

test("the bundle's scene line carries the kinds on the wire; its replay = the live seat events", () => {
  const N = 2, T = 120, seed = 4321;
  const codes = codesOf(17, T, N);
  for (let t = 30; t < 60; t++) codes[t][1] = 0;    // seat 1 is off the scene
  const arch = new Map([[0, new Map()], [1, new Map()]]);
  for (let t = 0; t < T; t++) for (let s = 0; s < N; s++) arch.get(s).set(t, codes[t][s]);
  const room = { seed, N, arch, free: new Set(), vac: new Map([[1, [[30, 60]]]]) };
  // the live client: stage events through the core
  const live = Core.createWorld({ seed, nHeroes: N });
  live.start();
  const hs = new Map();
  for (let t = 0; t < T; t++){
    if (t === 30) live.applySys(1, { k: "out" });
    if (t === 60) live.applySys(1, { k: "in" });
    live.stepTick(codes[t]);
    // bombs spec Ruling 1: STD carries the bombs layer; the bundle's hs is
    // the wireHash (net-catchup.js / catchup.js: rw.wireHash()), no longer
    // equal to tickHash in classic
    hs.set(t, live.wireHash());
  }
  for (const [name, bb] of [["src", buildBundle], ["relay", RelayCatchup.buildBundle]]){
    const b = bb(room, Core, { window: 100 });
    assert.ok(b.ok, name + ": " + b.why);
    assert.equal(b.C, T);
    assert.deepEqual(b.msg.tl, [[1, 30, "out"], [1, 60, "in"]], name + " tl (wire kinds, Task 10)");
    for (const [t, h] of b.msg.hs) assert.equal(h, hs.get(t), name + " hs at " + t);
    const w = Core.createWorld({ seed, nHeroes: N });
    const r = replayBundle(w, { ...b.msg, cmds: [] });
    assert.ok(r.ok, name + ": " + r.why);
    assert.equal(w.tickHash(), live.tickHash(), name + " replay = live");
  }
});

// owner 2026-11-28 ("7 players in my maze"): a conquest attempt goes back to
// its start copy (world.created, before the relay's holes came out). A seat
// that went out or away stays off the scene after the reset; one that came
// back (or in) is on it again.
test("a reset keeps the empty seats off the scene", () => {
  const w = Core.createWorld({ seed: 4, nHeroes: 4, mode: "conquest" });
  w.start();
  w.applySys(1, { k: "out" });
  w.applySys(2, { k: "away" });
  w.applySys(3, { k: "out" });
  w.applySys(3, { k: "in" });
  w.machine.value("lifecycle", "world", "reset", w, w);
  assert.deepEqual(w.heroes.map((h) => h.alive), [true, false, false, true]);
  w.applySys(2, { k: "back" });
  w.machine.value("lifecycle", "world", "reset", w, w);
  assert.deepEqual(w.heroes.map((h) => h.alive), [true, false, true, true]);
});
