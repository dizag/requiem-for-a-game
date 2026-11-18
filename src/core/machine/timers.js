// timers.js — the timers layer's methods and checks (state machine Task 9).
//
// timers[state][world|hero|ghost][tick|schedule|substep|cool] (src/config/
// layers/timers.json; the order of the phases inside a tick is the core's,
// written in that file's "//" note). Each method follows the machine's
// contract fn(acc, env, ...args) -> acc, env = {world, subject}:
//   countdown(field)          subject[field] -= SUB_MS (one substep of time:
//                             the unit, units.js, not a balance number);
//   wait                      the answer TIMER.wait: the ghost does not move
//                             this substep (sim.js reads it);
//   reviveAfter               the eaten ghost is back (its rest, set when it
//                             was eaten, ran out: the state reviving);
//   raise(field) / lower(field)  subject[field] = true / false (w.frt);
//   scatter(period, window)   w.sct: the last `window` ticks of every
//                             `period` of attempt time;
//   every(ticks, method, ...args)  the method, once every `ticks` of attempt
//                             time (else acc unchanged);
//   spawnEnergizer            one random energizer (the core's spawnEnerg:
//                             the spawn layer's world.energizer, Task 10);
//   startOver                 conquest: the attempt starts over (the
//                             lifecycle layer's world.reset, Task 13);
//   holdFright                the answer of a world.hold row: a plugin
//                             holds the world-wide fright off (Task 16, was
//                             the hook noFright; siege: siegeCalm, owned).
// A `field` argument is one of FIELDS, a `method` argument a registered
// method name (the loader vets both, loader.js).
"use strict";

import { SUB_MS } from "../units.js";

// The subject fields a timer may count down or raise.
export const FIELDS = Object.freeze(["pow", "rest", "frt"]);

// The ghost substep's answer: wait = skip the move this substep.
export const TIMER = Object.freeze({ wait: "wait" });

// A world.hold row's answer; no row holds: not held.
const HELD = true;
const NOT_HELD = false;

// The tick from the start of the attempt (conquest: cq.t0); classic: w.tick.
export const attemptTick = (w) => (w.cq ? w.tick - w.cq.t0 : w.tick);

const TIMER_BASE = {
  countdown:   (acc, { subject }, field) => { subject[field] -= SUB_MS; return acc; },
  wait:        () => TIMER.wait,
  reviveAfter: (acc, { subject }) => { subject.eaten = false; return acc; },
  raise:       (acc, { subject }, field) => { subject[field] = true; return acc; },
  lower:       (acc, { subject }, field) => { subject[field] = false; return acc; },
  scatter:     (acc, { world }, period, window) => {
    world.sct = attemptTick(world) % period >= period - window;
    return acc;
  },
  spawnEnergizer: (acc, { world }) => { world.spawnEnerg(); return acc; },
  startOver:      (acc, { world }) => { world.machine.value("lifecycle", "world", "reset", world, world); return acc; },
  holdFright:     () => HELD,
};

// every needs the registry: it runs another method by name.
const DUE = {
  true:  (methods, acc, env, method, args) => methods.get(method)(acc, env, ...args),
  false: (methods, acc) => acc,
};
export const timerMethods = (methods) => ({
  ...TIMER_BASE,
  every: (acc, env, ticks, method, ...args) =>
    DUE[attemptTick(env.world) % ticks === 0](methods, acc, env, method, args),
});

// The checks the timers states (states.json) name:
//   restLeft    the subject still rests (a ghost's g.rest: eaten or waiting);
//   frightHeld  a plugin holds the world-wide fright off: some row of the
//               timers layer at world.hold holds (state machine Task 16, was
//               the hook noFright; pure, it reads the machine);
//   anyPowered  some alive hero has power;
//   coolDue     conquest cool: the reset tick has come.
export const TIMER_CHECKS = {
  restLeft:   (w, o) => o.rest > 0,
  frightHeld: (w) => (w.machine.value("timers", "world", "hold", w, w) ?? NOT_HELD) === HELD,
  anyPowered: (w) => w.heroes.some((h) => h.alive && h.pow > 0),
  coolDue:    (w) => !!w.cq && w.tick >= w.cq.coolUntil,
};
