// city-landmark-places.test.mjs — a landmark beside every flag, all of them in the city (owner 2027-01-02)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { flagCells, landmarkPlaces, shareIn } from "../src/adapters/render-three-city/landmark-places.js";
import { houseScale, landmarkFit } from "../src/adapters/render-three-city/house-layout.js";
import { kindOf, wallRects } from "../src/adapters/render-three-city/wall-rects.js";
import { cityLook } from "../src/app/city-look.js";
import { CITY_3D } from "../src/config/city-3d.js";
import { CITY_LOOKS } from "../src/config/city-looks.js";
import en from "../src/lang/en/loading.js";

const o = { cols: 20, rows: 20, flags: [], reachCells: 1.5, minShare: 0.7, roomOf: (r) => ({ w: r.w * 10, d: r.h * 10 }) };
const house = (sizeM, x = 1, z = 1) => ({ size: { x, z }, sizeM });

test("a flag's block takes the first landmark that fits; the tightest block chooses first", () => {
  const rects = [{ x: 2, y: 2, w: 4, h: 4 }, { x: 10, y: 10, w: 2, h: 2 }];
  const got = landmarkPlaces(rects, { ...o, flags: [{ x: 1, y: 3 }, { x: 9, y: 10 }], landmarks: [house(40), house(20), house(15)] });
  assert.deepEqual([...got].sort(), [[0, 0], [1, 1]]);
});

test("a wall on the map's edge, a thin wall and a far block are not for a flag", () => {
  const rects = [{ x: 0, y: 0, w: 3, h: 3 }, { x: 4, y: 1, w: 1, h: 4 }, { x: 9, y: 9, w: 3, h: 3 }];
  const got = landmarkPlaces(rects, { ...o, flags: [{ x: 3, y: 2 }], landmarks: [house(20)] });
  assert.deepEqual([...got], [[2, 0]]);   // placed as one of the others
});

test("the others spread out; one that fits nowhere is left out", () => {
  const rects = [1, 4, 7, 16].map((x) => ({ x, y: 2, w: 2, h: 2 }));
  const got = landmarkPlaces(rects, { ...o, flags: [{ x: 1, y: 1 }], landmarks: [house(20), house(20), house(90)] });
  assert.deepEqual([...got], [[0, 0], [3, 1]]);
});

test("one that keeps its front to the camera is never turned: a narrow block is not for it", () => {
  const gate = { size: { x: 3, z: 1 }, sizeM: 30 }, rects = [{ x: 2, y: 2, w: 2, h: 5 }, { x: 8, y: 8, w: 3, h: 2 }];
  assert.equal(shareIn(gate, { w: 20, d: 50 }), 1);
  assert.ok(shareIn({ ...gate, turns: 0 }, { w: 20, d: 50 }) < 0.7);
  assert.deepEqual([...landmarkPlaces(rects, { ...o, landmarks: [{ ...gate, turns: 0 }] })], [[1, 0]]);
});

test("one of the others takes the block that gives it the most of its size, before the farthest", () => {
  const rects = [{ x: 2, y: 2, w: 2, h: 2 }, { x: 6, y: 2, w: 4, h: 4 }, { x: 15, y: 15, w: 3, h: 3 }];
  const got = landmarkPlaces(rects, { ...o, flags: [{ x: 1, y: 2 }], landmarks: [house(20), { ...house(40), minShare: 0.5 }] });
  assert.deepEqual([...got], [[0, 0], [1, 1]]);
});

test("one for a park takes the northmost park as good as any, never a flag's block; with no park, a block", () => {
  const south = { x: 0, y: 17, w: 9, h: 3 }, north = { x: 0, y: 0, w: 9, h: 3 }, block = { x: 5, y: 8, w: 4, h: 4 };
  const statue = { ...house(28), ground: "park" }, flags = [{ x: 4, y: 9 }];
  assert.deepEqual([...landmarkPlaces([south, north, block], { ...o, flags, landmarks: [statue, house(20)] })], [[1, 0], [2, 1]]);
  assert.deepEqual([...landmarkPlaces([block], { ...o, flags, landmarks: [statue] })], [[0, 0]]);
});

test("turns: a building keeps its own quarter turns, its sides swapped on an odd one", () => {
  const long = { x: 4, z: 1 };
  assert.deepEqual(landmarkFit(long, { w: 20, d: 80 }, 80, 3), { scale: 20, turns: 3 });
  assert.deepEqual(landmarkFit(long, { w: 80, d: 20 }, 80, 3), { scale: 5, turns: 3 });
  assert.deepEqual(landmarkFit(long, { w: 20, d: 80 }, 80), { scale: 20, turns: 1 });
});

test("a house fills its side of the lot; a tall one shrinks whole to the highest allowed", () => {
  assert.equal(houseScale({ x: 2, y: 1, z: 1 }, 30, 42), 15);
  assert.equal(houseScale({ x: 1, y: 3, z: 1 }, 30, 42), 14);
});

test("the flags of a View: the siege's towers, else the plugin's, else none", () => {
  assert.deepEqual(flagCells({ siege: { towers: [{ x: 1, y: 2, holder: 0 }] }, plugins: {} }), [{ x: 1, y: 2 }]);
  assert.deepEqual(flagCells({ siege: null, plugins: { towers: { towers: [{ x: 3, y: 4, taken: true }] } } }), [{ x: 3, y: 4 }]);
  assert.deepEqual(flagCells({}), []);
});

// the true size on the ground of each model, from the file itself (glTF keeps every shape's box)
function groundSize(url) {
  const b = fs.readFileSync(new URL("../" + url, import.meta.url)), g = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
  const boxes = g.nodes.filter((n) => n.mesh !== undefined).flatMap((n) => g.meshes[n.mesh].primitives.map((p) => {
    const a = g.accessors[p.attributes.POSITION], t = n.translation ?? [0, 0, 0], s = n.scale ?? [1, 1, 1];
    const [, qy, , qw] = n.rotation ?? [0, 0, 0, 1], sin = 2 * qy * qw, cos = 1 - 2 * qy * qy; // turned only about the height
    const corners = [a.min[0], a.max[0]].flatMap((x) => [a.min[2], a.max[2]].map((z) => [x * s[0], z * s[2]]))
      .map(([x, z]) => [x * cos + z * sin + t[0], z * cos - x * sin + t[2]]);
    return [0, 1].map((k) => [Math.min(...corners.map((c) => c[k])), Math.max(...corners.map((c) => c[k]))]);
  }));
  const side = (k) => Math.max(...boxes.map((q) => q[k][1])) - Math.min(...boxes.map((q) => q[k][0]));
  return { x: side(0), z: side(1) };
}

const cfg = cityLook(CITY_3D, CITY_LOOKS, "buildings").config, lm = cfg.landmarks;
const landmarks = lm.list.map((l) => ({ ...l, size: groundSize(l.url) }));

for (const name of ["maze-28x31-portals", "weave-50x70-portals"]) test(`${name}: one beside every flag, and every landmark has a block`, () => {
  const lines = fs.readFileSync(new URL(`../mazes/${name}.txt`, import.meta.url), "utf8").split("\n").filter((l) => /^[#.@]/.test(l));
  const cols = Math.max(...lines.map((l) => l.length)), rows = lines.length;
  const maze = lines.flatMap((l) => [...l.padEnd(cols)].map((c) => (c === "#" ? 1 : 0)));
  const flags = lines.flatMap((l, y) => [...l].flatMap((c, x) => (c === "T" ? [{ x, y }] : [])));
  const rects = wallRects(maze, cols, rows), lost = 2 * (cfg.plinths.block.insetM + cfg.quarter.marginM + lm.plazaM);
  const roomOf = (r) => { const m = kindOf(r, cols, rows) === "park" ? 2 * cfg.plinths.park.insetM : lost; return { w: r.w * cfg.cellM - m, d: r.h * cfg.cellM - m }; };
  const got = landmarkPlaces(rects, { cols, rows, flags, landmarks, roomOf, reachCells: lm.reachCells, minShare: lm.minShare });
  assert.equal(flags.length, 4);
  for (const f of flags) assert.ok([...got].some(([i, n]) => {
    const r = rects[i];
    return f.x >= r.x - 1 && f.x <= r.x + r.w && f.y >= r.y - 1 && f.y <= r.y + r.h && lm.list[n].url.includes("/landmarks/");
  }), `flag ${f.x},${f.y}`);
  assert.equal(got.size, lm.list.length);
  const hasPark = rects.some((r) => kindOf(r, cols, rows) === "park");
  for (const [i, n] of got) assert.equal(kindOf(rects[i], cols, rows), hasPark && lm.list[n].ground === "park" ? "park" : "block");
  for (const [i, n] of got) assert.ok(shareIn(landmarks[n], roomOf(rects[i])) >= (lm.list[n].minShare ?? lm.minShare));
});

test("every landmark has its name for the loading screen", () => {
  for (const l of lm.list) assert.ok(en[l.name], l.name);
});
