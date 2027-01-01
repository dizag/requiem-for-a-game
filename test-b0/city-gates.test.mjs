// The portals' picture: who is near, how they move, which way they look.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createGateSight, walkTo } from "../src/app/gates/near.js";
import { shipInGate, guardInGate } from "../src/adapters/render-canvas2d/in-gate.js";
import { gateState } from "../src/adapters/render-canvas2d/gates.js";
import { createMotion, surgeAt } from "../src/adapters/render-three-city/gates/motion.js";
import { facing } from "../src/adapters/render-three-city/gates/facing.js";
import { CITY_GATES } from "../src/config/city-gates.js";

const N = { GATE_NEAR: 4, GATE_FAR: 5 };
const MAP = [
  "###########",
  "..........#",
  "#########.#",
  "#.........#",
  "###########",
];
const view = (ships, { gates = [{ x: 0, y: 1, centre: false }], waiting = [] } = {}) => ({
  cols: 11, rows: 5, maze: MAP.join("").split("").map((c) => +(c === "#")),
  heroes: ships.map(([x, y, over], id) => ({ id, x, y, alive: true, done: false, ...over })),
  plugins: { gates: { gates, ships: waiting, guards: [1] } },
});

test("near: on within near, off only beyond far", () => {
  const s = createGateSight();
  const at = (x) => s.step(view([[x, 1]]), N)[0];
  assert.deepEqual([6, 5, 4, 5, 6, 5].map(at), [false, false, true, true, false, false]);
});
test("near: counts the walk, not the straight line", () => {
  assert.equal(walkTo(view([]), { x: 1, y: 1 }, [{ x: 1, y: 3 }], 5), Infinity);
  assert.equal(createGateSight().step(view([[1, 3]]), N)[0], false);
});
test("near: dead, done and waiting ships do not count; no portals, no list", () => {
  const on = (v) => createGateSight().step(v, N);
  assert.deepEqual(on(view([[1, 1, { alive: false }]])), [false]);
  assert.deepEqual(on(view([[1, 1, { done: true }]])), [false]);
  assert.deepEqual(on(view([[1, 1]], { waiting: [0] })), [false]);
  assert.deepEqual(on({ ...view([[1, 1]]), plugins: { gates: null } }), []);
});
test("near: another maze starts afresh", () => {
  const s = createGateSight();
  s.step(view([[4, 1]]), N);
  s.step(view([[4, 1]], { gates: [{ x: 9, y: 3 }] }), N);
  assert.equal(s.step(view([[5, 1]]), N)[0], false);
});
test("inside a portal: ships and guards of the list; none without portals", () => {
  const v = view([], { waiting: [2] });
  assert.deepEqual([shipInGate(v, 2), shipInGate(v, 1), guardInGate(v, 1), guardInGate(v, 2)], [true, false, true, false]);
  assert.equal(shipInGate({ plugins: { gates: null } }, 2), false);
  assert.equal(guardInGate({}, 1), false);
});

const play = (m, seconds, state, dt = 1 / 60) => {
  const out = [];
  for (let t = 0; t < seconds; t += dt) out.push({ t, ...m.step(dt, state(t)) });
  return out;
};
test("motion: the rings turn first, the plasma opens before 1.5 s with one burst", () => {
  const all = play(createMotion(CITY_GATES), 1.5, (t) => ({ active: true, burst: t >= 1 }));
  assert.equal(all.find((f) => f.t > 0.4).open, 0);
  assert.ok(all.find((f) => f.t > 0.4).drive > 0.3);
  assert.ok(all.at(-1).open > 0.9);
  const tops = all.filter((f, i) => i && all[i + 1] && f.surge > all[i - 1].surge && f.surge >= all[i + 1].surge);
  assert.equal(tops.length, 1);
});
test("motion: an open portal bursts again for the next one out", () => {
  const m = createMotion(CITY_GATES);
  play(m, 4, () => ({ active: true }));
  const next = play(m, 0.5, () => ({ active: true, burst: true }));
  assert.ok(Math.max(...next.map((f) => f.surge)) > 0.95);
});
test("motion: at rest the plasma closes and a sign settles at the top", () => {
  const m = createMotion(CITY_GATES);
  play(m, 3, () => ({ active: true }));
  const last = play(m, 12, () => ({ active: false })).at(-1);
  assert.equal(last.open, 0);
  const { step } = CITY_GATES.rings.maya;
  assert.ok(Math.abs(last.angles.maya / step - Math.round(last.angles.maya / step)) < 0.01);
  assert.equal(surgeAt(Infinity, 0.28), 0);
});

test("facing: an edge portal looks into the maze, the centre along the longer street", () => {
  const v = view([]);
  assert.equal(facing(v, { x: 0, y: 1, centre: false }), 0);
  assert.equal(facing(v, { x: 9, y: 1, centre: false }), Math.PI);   // the long street runs to -x
  assert.equal(facing(v, { x: 5, y: 3, centre: true }), 0);
  const tall = { cols: 3, rows: 5, maze: "###" .concat("#.#", "#.#", "#.#", "###").split("").map((c) => +(c === "#")) };
  assert.equal(facing(tall, { x: 1, y: 1, centre: false }), -Math.PI / 2);
  assert.equal(facing(tall, { x: 1, y: 2, centre: true }), -Math.PI / 2);
});

test("the flat look: burst over active over rest", () => {
  const s = (g, near) => gateState({ on: false, burst: false, ...g }, near);
  assert.deepEqual([s({}), s({}, true), s({ on: true }), s({ on: true, burst: true })], ["rest", "active", "active", "burst"]);
});
