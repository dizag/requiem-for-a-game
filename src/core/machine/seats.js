// seats.js — the seats layer's methods and checks (state machine Task 12).
//
// seats[state][hero|claim][in|out|away|back] (src/config/layers/seats.json):
// a seat came in, went out, went away or came back (net protocol §6.1,
// sim.js applySys). The subject is {hero, seat, kind}: the seat's hero, its
// number and the event's kind.
//   hero[kind]   what the event does to the hero;
//   claim[kind]  a plugin's state takes the event (its row calls `claim`).
// The core's row is under the state seatFree (states.json: !seatClaimed):
// no plugin takes this event, so in/back put the hero on the scene, out/away
// take it off, moving false either way (the old default). A plugin's state
// with a hero[kind] row has a claim[kind] row too, so exactly one of the
// core's row and the plugin's rows applies: no first-match, no list order.
// Two plugin states taking one event is an error (claim, the same on every
// machine). Each method follows the machine's contract
// fn(acc, env, ...args) -> acc, env = {world, subject}:
//   setAlive(on)   hero.alive = on;
//   setMoving(on)  hero.moving = on;
//   claim()        the event is taken (true; taken twice: an error).
// A kind argument is one of SEAT_KINDS, a flag argument a JSON boolean (the
// loader vets both, loader.js).
"use strict";

// the seat event kinds (sim.js applySys refuses any other)
export const SEAT_KINDS = Object.freeze(["in", "out", "away", "back"]);

// by "the event is not taken yet"
const CLAIM = {
  true:  () => true,
  false: () => { throw new Error("seats: a seat event taken twice"); },
};

const METHODS = {
  setAlive:  (acc, { subject }, on) => { subject.hero.alive = on; return acc; },
  setMoving: (acc, { subject }, on) => { subject.hero.moving = on; return acc; },
  claim:     (acc) => CLAIM[acc === undefined](),
};

// The check the seats state seatFree names:
//   seatClaimed  some plugin state takes this event (its claim[kind] row).
const CHECKS = {
  seatClaimed: (w, s) => w.machine.value("seats", "claim", s.kind, w, s) === true,
};

// registered with the base ones (methods.js registerBaseMethods,
// states.js registerBaseChecks)
export { METHODS as SEAT_METHODS, CHECKS as SEAT_CHECKS };
