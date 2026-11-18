// seats.js — the seats layer's methods and checks (state machine Task 12).
//
// seats[state][hero][in|out|away|back] (src/config/layers/seats.json): a
// seat came in, went out, went away or came back (net protocol §6.1,
// sim.js applySys). The subject is {hero, seat, kind}: the seat's hero, its
// number and the event's kind. hero[kind] is what the event does to the
// hero. The core's row is under the state seatFree (states.json:
// !seatClaimed): no other state with a hero[kind] row holds, so in/back put
// the hero on the scene, out/away take it off, moving false either way (the
// old default). A plugin takes an event with its hero[kind] row alone: while
// its state holds, seatFree does not, so exactly one leaf runs by
// construction, no first-match, no list order. Two such states holding for
// one event is an error (the same on every machine). Deriving seatFree runs
// no row: seatClaimed only asks the machine which states hold. The loader
// refuses a seats row other than hero by a seat kind (loader.js).
// Each method follows the machine's contract fn(acc, env, ...args) -> acc,
// env = {world, subject}:
//   setAlive(on)   hero.alive = on;
//   setMoving(on)  hero.moving = on.
// A kind argument is one of SEAT_KINDS, a flag argument a JSON boolean (the
// loader vets both, loader.js).
"use strict";

// the seat event kinds (sim.js applySys refuses any other)
export const SEAT_KINDS = Object.freeze(["in", "out", "away", "back"]);
// the one object a seats row has (loader.js vets it)
export const SEAT_OBJ = "hero";
// the core's state (its row is the default)
const CORE = "seatFree";

const METHODS = {
  setAlive:  (acc, { subject }, on) => { subject.hero.alive = on; return acc; },
  setMoving: (acc, { subject }, on) => { subject.hero.moving = on; return acc; },
};

// by how many other states with a hero[kind] row hold (two or more: the last)
const TAKEN = [
  () => false,
  () => true,
  () => { throw new Error("seats: a seat event taken twice"); },
];
const others = (w, kind) => w.machine.rowStates("seats", SEAT_OBJ, kind).filter((n) => n !== CORE);

// The check the seats state seatFree names (pure: it runs no row):
//   seatClaimed  some state other than seatFree with a hero[kind] row holds.
const CHECKS = {
  seatClaimed: (w, s) => TAKEN[Math.min(w.machine.states(w, s, others(w, s.kind)).length, TAKEN.length - 1)](),
};

// registered with the base ones (methods.js registerBaseMethods,
// states.js registerBaseChecks)
export { METHODS as SEAT_METHODS, CHECKS as SEAT_CHECKS };
