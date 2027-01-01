// gates-press.test.mjs — owner 2027-01-02: "and I went left again as I
// appeared". A turn pressed while the centre portal still sends the ship
// straight ahead is dropped where it is pressed: on the wire it would land
// D + 1 ticks later, at the first crossing outside, and turn the ship there.
import test from "node:test";
import assert from "node:assert/strict";
import { onMapLive } from "./fixtures/core.mjs";
import { installInput } from "../src/app/loop-input.js";

const LEFT = 3, TICKS = 90;
// a page against a lockstep-like net: a press at tick t runs at t + delay
function rig(map, delay){
  const world = onMapLive(map).createWorld({ seed: 2, mode: "conquest", nHeroes: 1 });
  world.start();
  const wire = new Map();
  let exec = 0;
  const net = { sendCode: (c) => { wire.set(exec + delay, c); return true; }, status: () => ({ exec, sent: exec + delay - 1 }) };
  const S = { world, seat: 0, tapT: -9e9, tapDir: 0, netQ: [], netWant: null, netUntil: -1, pending: [], wantQ: [] };
  const L = { S, net, inputs: [], hooks: {}, now: () => 0, playing: () => true };
  installInput(L);
  const step = () => { world.stepTick([wire.get(exec) || 0]); L.steerTick(exec); exec++; };
  return { world, hero: world.heroes[0], L, S, wire, step };
}
const PRESSES = {
  "a compass key": (L) => L.dir(LEFT),
  "a touch turn": (L) => L.turn(-1),
  "a double tap": (L) => { L.turn(-1); L.turn(-1); },
};

for (const map of ["maze-28x31-portals", "weave-50x70-portals"]) for (const [name, press] of Object.entries(PRESSES))
  test(`${map}: ${name} in the portal or on the way out never turns the ship, whatever the delay`, () => {
    for (const delay of [3, 6, 10]) for (let at = 0; at < 50; at++){
      const r = rig(map, delay);
      for (let t = 0; t < at; t++) r.step();
      if (!r.world.keepsAhead(r.hero, null)) continue;
      press(r.L);
      for (let t = at; t < TICKS; t++) r.step();
      assert.equal(r.hero.h, 0, `pressed at ${at}, delay ${delay}`);
      assert.equal(r.hero.want, 0);
    }
  });

test("past the way out the same key turns the ship", () => {
  const r = rig("maze-28x31-portals", 6);
  while (r.world.keepsAhead(r.hero, null)) r.step();
  r.L.dir(LEFT);
  for (let t = 0; t < 20; t++) r.step();
  assert.equal(r.hero.h, LEFT);
});

test("other keys still go out from the portal", () => {
  const r = rig("maze-28x31-portals", 6);
  r.L.next();
  assert.equal(r.wire.size, 1);
});
