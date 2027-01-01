// The portals' picture: who is near, how they move, which way they look.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createGateSight, walkTo } from "../src/app/gates/near.js";
import { myGates } from "../src/app/gates/mine.js";
import { shipInGate, guardInGate } from "../src/adapters/render-canvas2d/in-gate.js";
import { gateState } from "../src/adapters/render-canvas2d/gates.js";
import { createMotion, surgeAt } from "../src/adapters/render-three-city/gates/motion.js";
import { readFileSync } from "node:fs";
import { houseMiddle } from "../src/adapters/render-canvas2d/house-middle.js";
import { gatePlaces, placing } from "../src/adapters/render-three-city/gates/placing.js";
import { gateClearing } from "../src/adapters/render-three-city/gates/clearing.js";
import { wallRects, kindOf, rectInMetres } from "../src/adapters/render-three-city/wall-rects.js";
import { lineSpots } from "../src/adapters/render-three-city/scatter-spots.js";
import { facing } from "../src/adapters/render-three-city/gates/facing.js";
import { cityLook } from "../src/app/city-look.js";
import { CITY_LOOKS } from "../src/config/city-looks.js";
import { CITY_3D } from "../src/config/city-3d.js";
import { CITY_GATES } from "../src/config/city-gates.js";
import { DEFAULTS } from "../src/config/numbers.js";

const N = { GATE_NEAR: 2, GATE_FAR: 3, GATE_EDGE_NEAR: 4, GATE_EDGE_FAR: 5 };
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
test("near: the centre portal has its own, shorter reach", () => {
  const s = createGateSight();
  const at = (x) => s.step(view([[x, 1]], { gates: [{ x: 0, y: 1, centre: true }] }), N)[0];
  assert.deepEqual([4, 3, 2, 3, 4].map(at), [false, false, true, true, false]);
});
test("an edge portal is fully open before the fastest ship gets there", () => {
  const FASTEST = 5.2, FPS = 60;                         // cells/s (spec 2027-01-01-gates-design.md)
  const m = createMotion(CITY_GATES);
  let open = 0;
  for (let i = 0; i < DEFAULTS.GATE_EDGE_NEAR / FASTEST * FPS; i++) open = m.step(1 / FPS, { active: true }).open;
  assert.ok(open > 0.95, `open: ${open}`);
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
test("my portal: only the one my own living ship waits in", () => {
  const gates = [{ x: 5, y: 1, centre: true }, { x: 0, y: 1, centre: false }];
  const mine = (me, ships, waiting) => myGates({ ...view(ships, { gates, waiting }), me });
  assert.deepEqual(mine(0, [[0, 1]], [0]), [false, true]);
  assert.deepEqual(mine(0, [[5, 1]], [0]), [true, false]);
  assert.deepEqual(mine(0, [[0, 1]], []), [false, false]);                       // already out
  assert.deepEqual(mine(1, [[0, 1], [3, 1]], [0]), [false, false]);              // another's ship
  assert.deepEqual(mine(0, [[0, 1, { alive: false }]], [0]), [false, false]);
  assert.deepEqual(mine(null, [[0, 1]], [0]), [false, false]);                   // a watcher
  assert.deepEqual(myGates({ heroes: [], plugins: { gates: null } }), []);
});
test("a ready portal is fully open on its first frame and stays so", () => {
  const m = createMotion(CITY_GATES);
  const first = m.step(1 / 60, { active: true, ready: true });
  assert.deepEqual([first.drive, first.open], [1, 1]);
  assert.equal(m.step(1 / 60, { active: true }).open, 1);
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
test("motion: an active portal's rings do turn, the two stone ones opposite ways", () => {
  const { angles } = play(createMotion(CITY_GATES), 3, () => ({ active: true })).at(-1);
  assert.ok(angles.maya > 1, `maya ${angles.maya}`);
  assert.ok(angles.zodiac < -1, `zodiac ${angles.zodiac}`);
  assert.ok(angles.plasma > 1, `plasma ${angles.plasma}`);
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

test("facing: an edge portal looks into the maze", () => {
  const v = view([]);
  assert.equal(facing(v, { x: 0, y: 1 }), 0);
  assert.equal(facing(v, { x: 9, y: 1 }), Math.PI);   // the long street runs to -x
  const tall = { cols: 3, rows: 5, maze: "###" .concat("#.#", "#.#", "#.#", "###").split("").map((c) => +(c === "#")) };
  assert.equal(facing(tall, { x: 1, y: 1 }), -Math.PI / 2);
});

const mapOf = (name) => {
  const rows = readFileSync(new URL(`../mazes/${name}.txt`, import.meta.url), "utf8").split("\n").filter((r) => r && !r.startsWith(";"));
  const y = rows.findIndex((r) => r.includes("C"));
  return { cols: rows[0].length, rows: rows.length, maze: rows.join("").split("").map((c) => +(c === "#")), gate: { x: rows[y].indexOf("C"), y, centre: true } };
};
test("the centre portal stands across the middle of the guards' house, in both mazes", () => {
  const classic = mapOf("maze-28x31-portals"), weave = mapOf("weave-50x70-portals");
  assert.deepEqual(houseMiddle(classic, classic.gate), { x: 13, y: 15 });
  assert.deepEqual(houseMiddle(weave, weave.gate), { x: 24, y: 34.5 });
  assert.deepEqual(placing(classic, classic.gate), { kind: "centre", x: 13, y: 15, turn: -Math.PI / 2 });
  assert.equal(placing(classic, { x: 0, y: 15, centre: false }).turn, 0);
});

test("no tree or rock stands in an edge portal, on either side", () => {
  const { gates: cfg, cellM, rocks } = cityLook(CITY_3D, CITY_LOOKS, "buildings").config;
  const m = mapOf("maze-28x31-portals"), open = (x, y) => m.maze[y * m.cols + x] === 0;
  const y = [...Array(m.rows).keys()].find((r) => open(0, r) && open(m.cols - 1, r));
  const gates = [0, m.cols - 1].map((x) => ({ x, y, centre: false }));
  const taken = gateClearing({ ...m, plugins: { gates: { gates } } }, cellM, cfg);
  const spots = wallRects(m.maze, m.cols, m.rows).filter((r) => kindOf(r, m.cols, m.rows) === "fence")
    .flatMap((r) => lineSpots(rectInMetres(r, cellM), rocks.stepM, rocks.endM));
  const inGate = (p, g) => Math.abs(p.x - g.x * cellM) < 41 && Math.abs(p.z - g.y * cellM) < 67;
  for (const g of gates){
    assert.ok(spots.some((p) => inGate(p, g)), "the map has a fence there");
    assert.ok(!spots.filter((p) => !taken(p)).some((p) => inGate(p, g)));
    assert.ok(taken({ x: g.x * cellM, z: g.y * cellM }));
  }
  assert.ok(spots.filter((p) => !taken(p)).length > spots.length / 2, "the rest stay");
});
test("the ground kept free turns with the portal; none without portals", () => {
  const cfg = { ...CITY_GATES, clear: { along: 1, across: 3, marginM: 0 }, kinds: { centre: { scale: 10 }, edge: { scale: 10 } } };
  const v = view([]), at = gateClearing(v, 40, cfg);                    // at cell (0, 1), looking along +x
  assert.ok(at({ x: 9, z: 69 }) && !at({ x: 11, z: 40 }) && !at({ x: 0, z: 71 }));
  const tall = gateClearing({ cols: 3, rows: 5, maze: "####.##.##.####".split("").map((c) => +(c === "#")), plugins: { gates: { gates: [{ x: 1, y: 1 }] } } }, 40, cfg);
  assert.ok(tall({ x: 69, z: 40 }) && !tall({ x: 40, z: 51 }));
  assert.equal(gateClearing({ plugins: {} }, 40, cfg)({ x: 0, z: 0 }), false);
});

test("the flat look: burst over active over rest", () => {
  const s = (g, near) => gateState({ on: false, burst: false, ...g }, near);
  assert.deepEqual([s({}), s({}, true), s({ on: true }), s({ on: true, burst: true })], ["rest", "active", "active", "burst"]);
});

const gatesOf = (look) => cityLook(CITY_3D, CITY_LOOKS, look).config.gates;
const partsOf = (url) => {
  const b = readFileSync(new URL(`../${url}`, import.meta.url));
  const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
  return { nodes: json.nodes.map((n) => n.name).sort(), materials: json.materials };
};
test("by day the portals are of light grey stone, not brown", () => {
  const { paint, url, signs, rings } = gatesOf("buildings");
  for (const part of ["stone_base", "stone_maya", "stone_zodiac"]) assert.ok((paint[part] >> 16) - (paint[part] & 255) <= 4, `${part} is brown`);
  assert.equal(url, "media/city/models/portal.glb");
  assert.equal(signs.glow, 0x35b6ff);
  assert.ok(rings.maya.dark < 1 && rings.zodiac.dark < 1);
});
test("by night the neon portal, in its model's own colours", () => {
  for (const look of ["neon", "neon-city"]) {
    const { paint, url, signs } = gatesOf(look);
    assert.deepEqual([paint, url, signs.glow], [null, "media/city/models/portal-night.glb", null]);
    for (const m of partsOf(url).materials.filter((x) => x.name.startsWith("signs_"))) assert.ok(Math.max(...m.emissiveFactor) > 0.9, `${m.name} has no light of its own`);
  }
});
test("both portal models have the same parts and materials", () => {
  const names = (look) => { const { nodes, materials } = partsOf(gatesOf(look).url); return [nodes, materials.map((m) => m.name).sort()]; };
  assert.deepEqual(names("neon"), names("buildings"));
});

test("the places of the portals change when they become known, not when one runs", () => {
  const at = (gates) => gatePlaces({ plugins: { gates: { gates } } });
  assert.equal(gatePlaces({}), "");
  assert.notEqual(at([{ x: 1, y: 2 }]), "");
  assert.equal(at([{ x: 1, y: 2, on: true }]), at([{ x: 1, y: 2 }]));
  assert.notEqual(at([{ x: 1, y: 2 }]), at([{ x: 1, y: 2, centre: true }]));
});
