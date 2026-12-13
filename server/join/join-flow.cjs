// join-flow.cjs — JoinFlow: a socket's {t:"join"} and {t:"create"} as an
// ordered chain of steps (chain of responsibility, steps.cjs): each step is
// a check (refuses or lets go on, changes nothing) or an act (changes
// something and goes on). The first refusal is sent, as before, and ends
// the request; so does a step that answers it (a seat, a watch, full).
/* SOLID split Task 13. The whole join is one synchronous turn; a transit
   paid in it (ws.paid, the fee step) is settled on every way out — seated,
   or the fee goes back (Transits.settleTransit). Built after RoomWake and
   SeatHandover (giveSeat); nothing lower calls it. */
"use strict";
const { NEEDS_OF } = require("./steps.cjs");

// each step's own deps: only the names its module's NEEDS lists for it, picked
// once from what the composition root hands in; a missing one fails here
function depsOf(step, needsOf, pool) {
  const names = needsOf[step.name];
  if (!names) throw new Error("JoinFlow: step " + step.name + " declares no NEEDS");
  const deps = {};
  for (const n of names) {
    if (!Object.hasOwn(pool, n)) throw new Error("JoinFlow: step " + step.name + " needs " + n);
    deps[n] = pool[n];
  }
  return Object.freeze(deps);
}

class JoinFlow {
  /* The root hands in every collaborator of the join; JoinFlow keeps none of
     them as a bag. Each step gets its own frozen object of just the deps its
     NEEDS names (steps-*.cjs headers list them); JoinFlow itself keeps the
     chain, the two refusal senders and Transits for settleTransit.
     The pool: registry, records, homes, portal, cooldowns, wallets, transits,
     roomSleep, roomWake, vacancy, conquests, seats, queries, handover,
     ownerCommands, outcomes, lockstep, timeline, clock, viaHows,
     notAttack, proto, stdIds, pluginsOf, rulesHexOf, createWorld, roomMaps,
     maps, worldOptsMax, siegeSeats, maxN, hotDefault, randomSeed, gameNums. */
  constructor({ steps, needsOf = NEEDS_OF, refuse, refuseC, ...pool }) {
    if (!pool.transits) throw new Error("JoinFlow needs transits");
    if (typeof refuse !== "function" || typeof refuseC !== "function")
      throw new Error("JoinFlow needs refuse and refuseC");
    this.steps = steps;             // the ordered chain (steps.cjs STEPS)
    this.stepDeps = steps.map((step) => depsOf(step, needsOf, pool));   // same order
    const needed = new Set(Object.values(needsOf).flat());
    for (const n of Object.keys(pool))
      if (!needed.has(n)) throw new Error("JoinFlow: no step needs " + n);
    this.transits = pool.transits;  // Transits (settleTransit on every way out)
    this.refuse = refuse;           // (ws, key, args) -> {t:"refused"}
    this.refuseC = refuseC;         // (ws, key, args) -> {t:"C", refused}
  }

  onJoin(ws, m) { this.run(ws, m); }
  onCreate(ws, m) { this.run(ws, m); }

  // the steps in order, up to the first that refuses or answers
  run(ws, m) {
    try {
      const ctx = { ws: ws, m: m, r: null };
      for (let i = 0; i < this.steps.length; i++) {
        const out = this.steps[i].run(ctx, this.stepDeps[i]);
        if (out === null) continue;
        if (out.refuse !== undefined) this.sendRefusal(ws, out);
        return;
      }
    } finally { this.transits.settleTransit(ws); }
  }

  // {t:"refused"} or, with c, {t:"C", refused:true}; then its log line
  sendRefusal(ws, out) {
    (out.c ? this.refuseC : this.refuse)(ws, out.refuse, out.args);
    if (out.log !== undefined) console.log(out.log);
  }
}

module.exports = { JoinFlow };
