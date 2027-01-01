// guard-lights.test.mjs — the police lights on a guard that is after a ship
// (owner 2027-01-01): the page's decision (src/app/guards/alarm.js) and the
// rhythm (render-three-city/guard-beat.js). The core's side: hunts.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { alarms } from "../src/app/guards/alarm.js";
import { flashesAt, startPower, stepPower } from "../src/adapters/render-three-city/guard-beat.js";
import { CITY_GUARD_LIGHTS as CFG } from "../src/config/city-guard-lights.js";
import { CITY_3D } from "../src/config/city-3d.js";
import { CITY_LOOKS } from "../src/config/city-looks.js";
import { cityLook } from "../src/app/city-look.js";

const ship = (id, o = {}) => ({ id, x: 1, y: 1, alive: true, pow: 0, ...o });
const guard = (o = {}) => ({ x: 3, y: 1, ci: 0, eaten: false, hunts: true, see: { maze: true, minimap: true }, ...o });
const V = (o = {}) => ({ mode: "conquest", state: "play", me: 0, heroes: [ship(0), ship(1)], ghosts: [guard()],
  conquest: { conquered: false, ownerSeat: 0 }, plugins: {}, siege: null, ...o });
const owned = (o = {}) => V({ mode: "owned", siege: { towers: [{ holder: 0 }, { holder: 0 }] }, ...o });

test("a guard after a ship is lit, a roaming one is not, each in its place", () => {
  assert.deepEqual(alarms(V({ ghosts: [guard(), guard({ hunts: false }), guard()] })), [true, false, true]);
  assert.deepEqual(alarms(V({ mode: "classic", conquest: null })), [true]);
});

test("eaten, inside the portal or hidden from me: not lit", () => {
  assert.deepEqual(alarms(V({ ghosts: [guard({ eaten: true })] })), [false]);
  assert.deepEqual(alarms(V({ ghosts: [guard(), guard()], plugins: { gates: { guards: [0] } } })), [false, true]);
  assert.deepEqual(alarms(V({ ghosts: [guard({ see: { maze: false, minimap: false } })] })), [false]);
});

test("frightened: not lit; in an owned maze only my own power frightens them for me", () => {
  const heroes = [ship(0), ship(1, { pow: 500 })];
  assert.deepEqual(alarms(V({ heroes })), [false]);
  assert.deepEqual(alarms(owned({ me: 1, heroes })), [false]);
  assert.deepEqual(alarms(owned({ me: 2, heroes: [...heroes, ship(2)] })), [true]);
});

test("the maze is taken, or the round does not run: not lit", () => {
  assert.deepEqual(alarms(V({ conquest: { conquered: true, ownerSeat: 0 } })), [false]);
  for (const state of ["ready", "cool", "win", "over"]) assert.deepEqual(alarms(V({ state })), [false], state);
});

test("an owned maze: the attacker sees them lit, the owner only once a flag is lost", () => {
  assert.deepEqual(alarms(owned({ me: 1 })), [true]);
  assert.deepEqual(alarms(owned({ me: 0 })), [false]);
  const won = { conquered: true, ownerSeat: 0 };   // taken live, then owned: the flag of the win stays up
  assert.deepEqual([1, 0].map((me) => alarms(owned({ me, conquest: won }))), [[true], [false]]);
  const lost = { towers: [{ holder: 0 }, { holder: 1 }] };
  assert.deepEqual(alarms(owned({ me: 0, siege: lost })), [true]);
});

test("the owner's commander tab sees what the owner sees", () => {
  const v = owned({ me: 1 }), lost = { towers: [{ holder: 1 }] };
  assert.deepEqual(alarms(v, { commander: true }), [false]);
  assert.deepEqual(alarms({ ...v, siege: lost }, { commander: true }), [true]);
});

// how many times any lamp comes on in `seconds`
function flashes(beat, seconds, step = 0.005) {
  let n = 0, was = [0, 0];
  for (let t = 0; t < seconds; t += step) {
    const now = flashesAt(t, 2, beat);
    now.forEach((v, i) => { if (v > 0 && was[i] === 0) n++; });
    was = now;
  }
  return n;
}

test("the rhythm: red and blue in turn, never both, at most 3 flashes a second", () => {
  let red = 0, blue = 0;
  for (let t = 0; t < CFG.beat.periodS; t += 0.01) {
    const [r, b] = flashesAt(t, 2, CFG.beat);
    assert.ok(r === 0 || b === 0);
    red = Math.max(red, r); blue = Math.max(blue, b);
  }
  assert.ok(red > 0.99 && blue > 0.99);
  assert.ok(flashes(CFG.beat, 10) <= 30);
  assert.ok(flashes({ ...CFG.beat, periodS: 0.2 }, 10) <= 31, "a wrong number in the config does not pass the limit");
});

test("the lights come on softly, hold through a gap, then go out", () => {
  const { inS, outS, holdS } = CFG.power, dt = 0.02;
  const run = (p, lit, s) => { for (let t = 0; t < s; t += dt) p = stepPower(p, lit, dt, CFG.power); return p; };
  const first = stepPower(startPower(), true, dt, CFG.power);
  assert.ok(first.v > 0 && first.v < 1);
  const on = run(startPower(), true, inS + dt);
  assert.equal(on.v, 1);
  assert.equal(run(on, false, holdS - 3 * dt).v, 1);
  assert.equal(run(on, false, holdS + outS + 3 * dt).v, 0);
  assert.equal(stepPower(startPower(), false, dt, CFG.power).v, 0);
});

test("every look has the lights; by day their glow is laid over, and the night's stays as it was", () => {
  for (const name of Object.keys(CITY_LOOKS.list)) for (const phone of [false, true])
    assert.equal(cityLook(CITY_3D, CITY_LOOKS, name, { phone }).config.ghost.lights.lamps.length, 2, name);
  assert.equal(cityLook(CITY_3D, CITY_LOOKS, "buildings").config.ghost.lights.glow.add, false);
  assert.equal(cityLook(CITY_3D, CITY_LOOKS, "neon").config.ghost.lights.glow.add, true);
});
