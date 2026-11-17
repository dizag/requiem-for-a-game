// layer-seats.test.mjs — state machine Task 12: a seat event (w.applySys,
// net protocol §6.1) is the machine's `seats` layer,
// seats[state][hero|claim][in|out|away|back] (src/config/layers/seats.json,
// methods and checks in src/core/machine/seats.js; subject {hero, seat,
// kind}). The core's row is under seatFree (no plugin takes the event):
// in/back alive, out/away not, moving false either way. The siege's old
// hooks onSeatIn/Out/Away/Back are its rows under the exclusive states
// siegeIn / siegeOut / siegeAway / siegeBack (their claim rows switch the
// core's row off), the method siegeSeat(kind) doing what the hook did.
// The fixture seat-wirehash.json was recorded from c440fd0 (before the
// layer) with the sequence of fixtures/seat-sequence.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const Core = await import("../src/core/index.js");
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
    in:   [["setAlive", true],  ["setMoving", false]],
    out:  [["setAlive", false], ["setMoving", false]],
    away: [["setAlive", false], ["setMoving", false]],
    back: [["setAlive", true],  ["setMoving", false]],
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
  // the siege's rows: one state per event, each with its claim row
  const SIEGE_STATE = { in: "siegeIn", out: "siegeOut", away: "siegeAway", back: "siegeBack" };
  for (const k of SEAT_KINDS){
    const row = siege.tables.seats[SIEGE_STATE[k]];
    assert.deepEqual(row, { hero: { [k]: [["siegeSeat", k]] }, claim: { [k]: [["claim"]] } }, k);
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

test("seats: wireHash unchanged for a seat sequence vs pre-migration fixture", () => {
  const now = seatSequence(Core, Siege.SIEGE_SEATS);
  for (const world of ["classic", "conquest", "owned"])
    assert.deepEqual(now[world], FIXTURE[world], world);
});
