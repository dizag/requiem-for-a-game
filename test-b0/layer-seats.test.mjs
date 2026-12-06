// layer-seats.test.mjs — state machine Task 12: a seat event (w.applySys,
// net protocol §6.1) is the machine's `seats` layer,
// seats[state][hero][in|out|away|back] (src/config/layers/seats.json,
// methods and checks in src/core/machine/seats.js; subject {hero, seat,
// kind}). The core's row is under seatFree (no plugin takes the event):
// in/back alive, out/away not, moving false either way. The siege's old
// hooks onSeatIn/Out/Away/Back are its rows under the exclusive states
// siegeIn / siegeOut / siegeAway / siegeBack (while one holds the core's
// row is off), the method siegeSeat(kind) doing what the hook did.
// The fixture seat-wirehash.json was recorded from c440fd0 (before the
// layer) with the sequence of fixtures/seat-sequence.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const Core = await import("./fixtures/core.mjs");
const { BASE_TABLES } = await import("../src/config/layers/index.js");
const { HOOKS, loadPlugins } = await import("../src/core/plugins.js");
const { SEAT_KINDS } = await import("../src/core/machine/seats.js");
const Siege = await import("../src/plugins/siege/index.js");
const { seatSequence } = await import("./fixtures/seat-sequence.mjs");
const FIXTURE = JSON.parse(fs.readFileSync(new URL("./fixtures/seat-wirehash.json", import.meta.url), "utf8"));

const siege = Siege.default;
const ON = { in: true, out: false, away: false, back: true };
const play = (opts) => { const w = Core.createWorld(opts); w.start(); return w; };
// an owned siege world, only the owner in
function ownedWorld(){
  const G = Core.createWorld({ seed: 9, mode: "conquest" }).cq.start.n0;
  const w = play({ seed: 9, mode: "conquest", owned: true, nHeroes: Siege.SIEGE_SEATS, ghosts: G });
  for (const h of w.heroes) h.alive = h.id === w.ownerSeat;
  return w;
}
const foe = (w) => w.heroes.findIndex((h) => h.id !== w.ownerSeat);

test("seats: in/back alive, out/away not", () => {
  const { "//": note, ...rows } = BASE_TABLES.seats;
  assert.equal(typeof note, "string");
  assert.deepEqual(rows, { seatFree: { hero: {
    in:   [["setAlive", true],  ["setMoving", false], ["setStartAlive", true]],
    out:  [["setAlive", false], ["setMoving", false], ["setStartAlive", false]],
    away: [["setAlive", false], ["setMoving", false], ["setStartAlive", false]],
    back: [["setAlive", true],  ["setMoving", false], ["setStartAlive", true]],
  } } });
  assert.deepEqual(BASE_TABLES.states.seatFree, ["!seatClaimed"]);
  assert.deepEqual(SEAT_KINDS, Object.keys(ON));
  // the core's default: classic, conquest and an owned world without siege
  const nosiege = Core.STD_PLUGINS.filter((p) => p.id !== "siege");
  for (const opts of [{ seed: 7, nHeroes: 2 }, { seed: 4, mode: "conquest", nHeroes: 2 },
    { seed: 9, mode: "conquest", owned: true, nHeroes: 2, plugins: nosiege }]){
    const w = play(opts);
    for (const k of SEAT_KINDS){
      w.applySys(1, { k });
      assert.equal(w.heroes[1].alive, ON[k], opts.mode + " " + k);
    }
  }
  // the siege takes in/out of an attacker: in alive, out not
  const w = ownedWorld(), s = foe(w);
  w.applySys(s, { k: "in" });
  assert.equal(w.heroes[s].alive, true);
  assert.equal(w.layerState.siege.on, 1, "the siege's in, not the core's");
  w.applySys(s, { k: "out" });
  assert.equal(w.heroes[s].alive, false);
  // a seat with no hero is a no-op, an unknown kind throws
  w.applySys(w.heroes.length, { k: "in" });
  assert.throws(() => w.applySys(0, { k: "gone" }), /applySys: unknown kind gone/);
});

test("seats: moving false after any seat event", () => {
  const w = play({ seed: 7, nHeroes: 2 });
  for (const k of SEAT_KINDS){
    w.heroes[1].moving = true;
    w.applySys(1, { k });
    assert.equal(w.heroes[1].moving, false, k);
  }
  // the siege's in and out stop the hero too (its away/back leave it as is)
  const o = ownedWorld(), s = foe(o);
  for (const k of ["in", "out"]){
    o.heroes[s].moving = true;
    o.applySys(s, { k });
    assert.equal(o.heroes[s].moving, false, "siege " + k);
  }
});

test("seats: onSeat* hooks gone", () => {
  const gone = ["onSeatIn", "onSeatOut", "onSeatAway", "onSeatBack"];
  for (const h of gone){
    assert.ok(!HOOKS.includes(h), h + " in HOOKS");
    assert.equal(siege.hooks[h], undefined, "siege." + h);
  }
  const plug = { id: "old", version: 1, hooks: { onSeatIn: () => true } };
  assert.throws(() => loadPlugins([plug]), /unknown hook onSeatIn/);
  // the siege's rows: one state per event, a hero row alone
  const SIEGE_STATE = { in: "siegeIn", out: "siegeOut", away: "siegeAway", back: "siegeBack" };
  for (const k of SEAT_KINDS){
    const row = siege.tables.seats[SIEGE_STATE[k]];
    assert.deepEqual(row, { hero: { [k]: [["siegeSeat", k]] } }, k);
  }
  // exclusive: per event either the siege's state or seatFree, never both
  const w = ownedWorld(), o = w.ownerSeat;
  const states = (seat, k) => w.machine.states(w, { hero: w.heroes[seat], seat, kind: k },
    ["seatFree", SIEGE_STATE[k]]);
  assert.deepEqual(states(o, "in"), ["seatFree"], "a never-eaten owner's in is the core's");
  assert.deepEqual(states(foe(w), "in"), ["siegeIn"]);
  assert.deepEqual(states(o, "away"), ["seatFree"], "no attack: the core's away");
  assert.deepEqual(states(o, "back"), ["seatFree"], "the owner back from the core's away");
  assert.deepEqual(states(foe(w), "back"), ["siegeBack"]);
  assert.deepEqual(states(o, "out"), ["siegeOut"]);
});

// bombs spec Ruling 1: STD carries the bombs layer (its box draws w.rnd and
// its sum is in wireHash); the fixture pins the seats migration, not bombs,
// so the sequence runs on STD minus bombs. World map Task 2: the portals
// layer (every mode, in wireHash) is not the seats migration either: minus it.
// Artifacts Task 5: nor the artifacts layer (every mode, in wireHash);
// nor the spawn shield's layer (owner 2026-11-29)
const NO_BOMBS = Core.STD_PLUGINS.filter(p => !["artifacts", "bombs", "portals", "mission", "spawn-shield", "tempo"].includes(p.id));
const noBombsCore = { ...Core, createWorld: (o) => Core.createWorld({ plugins: NO_BOMBS, ...o }) };
test("seats: wireHash unchanged for a seat sequence vs pre-migration fixture", () => {
  const now = seatSequence(noBombsCore, Siege.SIEGE_SEATS);
  for (const world of ["classic", "conquest", "owned"])
    assert.deepEqual(now[world], FIXTURE[world], world);
});

// Task 12 fix round 1 (review: "exactly one leaf" only by convention). A
// plugin takes a seat event with its hero[kind] row alone: the core's
// seatFree does not hold while a state with a hero[kind] row holds, so the
// two never both run (shape a), and deriving seatFree runs no row: the
// check only asks which states hold (shape b). The seats layer has only
// hero rows by a seat kind; anything else is a load error.
const bare = (id, tables, methods = {}) => ({ id, version: 1, layers: [], kinds: [],
  templates: [], hooks: {}, cmds: {}, tables, methods });

test("seats: a plugin's hero row alone takes the event, the core's row off", () => {
  const seen = [];
  const solo = bare("solo", { states: { soloIn: [] }, seats: { soloIn: { hero: { in: [["soloIn"]] } } } },
    { soloIn(acc, { subject }){ seen.push(subject.seat); return acc; } });
  const w = play({ seed: 7, nHeroes: 2, plugins: [...Core.STD_PLUGINS, solo] });
  w.heroes[1].alive = false; w.heroes[1].moving = true;
  w.applySys(1, { k: "in" });
  assert.deepEqual(seen, [1], "the plugin's row ran once");
  assert.equal(w.heroes[1].alive, false, "the core's in did not run");
  assert.equal(w.heroes[1].moving, true, "the core's in did not run");
  // an event the plugin has no row for: the core's
  w.applySys(1, { k: "out" });
  assert.equal(w.heroes[1].moving, false);
  assert.deepEqual(seen, [1]);
});

test("seats: deriving seatFree runs no row", () => {
  const seen = [];
  const solo = bare("solo", { states: { soloIn: [] }, seats: { soloIn: { hero: { in: [["soloIn"]] } } } },
    { soloIn(acc){ seen.push("ran"); return acc; } });
  const w = play({ seed: 7, nHeroes: 2, plugins: [...Core.STD_PLUGINS, solo] });
  const subj = (kind) => ({ hero: w.heroes[1], seat: 1, kind });
  assert.deepEqual(w.machine.states(w, subj("in"), ["seatFree", "soloIn"]), ["soloIn"]);
  assert.deepEqual(w.machine.states(w, subj("out"), ["seatFree"]), ["seatFree"]);
  assert.deepEqual(seen, [], "a check ran a row");
});

test("seats: only hero rows by a seat kind load", () => {
  const load = (seats) => () => play({ seed: 7, nHeroes: 2,
    plugins: [...Core.STD_PLUGINS, bare("odd", { states: { oddIn: [] }, seats })] });
  assert.throws(load({ oddIn: { hero: { in: [["setAlive", true]] }, claim: { in: [["setAlive", false]] } } }),
    /layer seats: oddIn has claim, not hero/);
  assert.throws(load({ oddIn: { hero: { In: [["setAlive", true]] } } }),
    /layer seats: oddIn has In, not a seat kind/);
  assert.doesNotThrow(load({ oddIn: { hero: { in: [["setAlive", true]] } } }));
});
