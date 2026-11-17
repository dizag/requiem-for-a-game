// seat-sequence.mjs — a fixed run of seat events (state machine Task 12),
// shared by test-b0/layer-seats.test.mjs and the recorder of
// seat-wirehash.json. It takes the Core module (and siege's SIEGE_SEATS)
// of the tree under test, so the same sequence runs on the code from before
// the seats layer (the fixture was recorded from c440fd0) and after it.
// Three worlds: classic (no plugin), conquest (siege loaded, not owned:
// the core's default) and owned with the siege (every seat event the siege
// takes or leaves to the core: the owner's tick-0 out+in, an attacker's
// entry, away with and without an attack, back after the core's away and
// after the siege's, an eaten-like out, a seat with no hero).
// Between events the world steps with fixed codes; after each event and
// each step the line records w.wireHash() and the heroes' stage fields.

const STEP = 7;                          // ticks between two events
const LCG_A = 1103515245, LCG_C = 12345, CODES = 5;

function codes(seed, n){
  let s = seed >>> 0;
  return () => Array.from({ length: n }, () => {
    s = (Math.imul(s, LCG_A) + LCG_C) >>> 0;
    return (s >>> 16) % CODES;
  });
}

const stage = (w) => w.heroes.map((h) => [h.alive, h.moving, h.x, h.y, h.pow].join(",")).join(";");

function run(w, events, seed){
  const next = codes(seed, w.heroes.length);
  const out = [];
  for (const [seat, k] of events){
    w.applySys(seat, { k });
    out.push([seat, k, w.wireHash(), stage(w)].join("|"));
    for (let t = 0; t < STEP; t++) w.stepTick(next());
    out.push(["step", w.wireHash(), stage(w)].join("|"));
  }
  return out;
}

const KINDS = ["in", "out", "away", "back"];
const NO_HERO = 99;

export function seatSequence(Core, siegeSeats){
  const classic = Core.createWorld({ seed: 31, nHeroes: 3 });
  classic.start();
  const cq = Core.createWorld({ seed: 4, mode: "conquest", nHeroes: 2 });
  cq.start();
  const G = Core.createWorld({ seed: 9, mode: "conquest" }).cq.start.n0;
  const owned = Core.createWorld({ seed: 9, mode: "conquest", owned: true, nHeroes: siegeSeats, ghosts: G });
  owned.start();
  const OWNER = owned.ownerSeat;
  for (const h of owned.heroes) h.alive = h.id === OWNER;   // only the owner in
  const allKinds = (seats) => seats.flatMap((s) => KINDS.map((k) => [s, k]));
  return {
    classic: run(classic, [...allKinds([1, 2, 0]), [1, "in"], [NO_HERO, "in"]], 91),
    conquest: run(cq, [...allKinds([1, 0]), [0, "in"], [1, "in"]], 17),
    owned: run(owned, [
      [0, "out"], [0, "in"],                 // the relay's tick-0 pair: the core's default
      [0, "away"], [0, "back"],              // no attack: the core's away, the owner's back
      [3, "in"], [1, "in"],                  // attackers enter (the siege's in)
      [0, "away"], [0, "back"],              // attack on: the siege's away and back
      [3, "away"], [3, "back"], [3, "away"], // an attacker away and back
      [2, "away"], [2, "back"],              // a seat off the scene away and back
      [1, "out"], [3, "out"],                // attackers fall (the siege's out)
      [0, "away"], [0, "back"], [0, "out"], [0, "in"],
      [5, "in"], [5, "back"], [5, "out"], [NO_HERO, "away"],
    ], 53),
  };
}
