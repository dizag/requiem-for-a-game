import { test } from "node:test";
import assert from "node:assert/strict";
import { gridSpots, lineSpots, treeHere, rockHere } from "../src/adapters/render-three-city/scatter-spots.js";
import { CITY_3D } from "../src/config/city-3d.js";
import { CITY_LOOKS } from "../src/config/city-looks.js";
import { cityLook } from "../src/app/city-look.js";

test("scatter: grid spots stay near their cells and repeat for the same area", () => {
  const area = { minX: 0, maxX: 100, minZ: 0, maxZ: 70 }, a = gridSpots(area, 34), b = gridSpots(area, 34);
  assert.equal(a.length, 2 * 2);
  assert.deepEqual(a, b);
  for (const p of a) {
    assert.ok(p.x > -7 && p.x < 107 && p.z > -7 && p.z < 77);
    assert.ok(p.h >= 0 && p.h < 1 && p.k >= 0 && p.k < 1);
  }
});

test("scatter: line spots run down the middle of the long side, stepM apart", () => {
  const along = lineSpots({ minX: 0, maxX: 108, minZ: 0, maxZ: 40 }, 10, 4);
  assert.ok(along.every((p) => p.z === 20));
  assert.equal(along[0].x, 4); assert.equal(along.at(-1).x, 104);
  assert.equal(along.length, 11);
  const down = lineSpots({ minX: 0, maxX: 40, minZ: 0, maxZ: 120 }, 10, 4);
  assert.ok(down.every((p) => p.x === 20));
  assert.equal(lineSpots({ minX: 0, maxX: 10, minZ: 0, maxZ: 10 }, 10, 4).length, 1);
});

test("look buildings: model trees, rocks on a low fence plinth; neon keeps neither", () => {
  const day = cityLook(CITY_3D, CITY_LOOKS, "buildings").config, night = cityLook(CITY_3D, CITY_LOOKS, "neon").config;
  assert.ok(day.trees.models.names.length >= 2 && day.rocks.names.length >= 2);
  assert.ok(day.plinths.fence.heightM < 1);
  assert.equal(night.rocks, undefined);
});

test("look buildings: the rocks are painted in the plinths' colours, every rock material named", () => {
  const day = cityLook(CITY_3D, CITY_LOOKS, "buildings").config;
  for (const name of ["dirt", "grass", "_defaultMat"]) assert.equal(typeof day.rocks.paint[name], "number");
  assert.equal(day.rocks.paint.dirt, day.plinths.block.color);
});

test("treeHere: a fixed share of a row's spots, the same each time", () => {
  const spots = lineSpots({ minX: 0, maxX: 4000, minZ: 0, maxZ: 40 }, 20, 4);
  const n = spots.filter((p) => treeHere(p, 0.4)).length;
  assert.ok(n > spots.length * 0.25 && n < spots.length * 0.55, `${n}/${spots.length}`);
  assert.equal(spots.filter((p) => treeHere(p, 0)).length, 0);
  assert.deepEqual(spots.map((p) => treeHere(p, 0.4)), spots.map((p) => treeHere(p, 0.4)));
});

test("rockHere: a fixed share of a park's spots, not the same spots as treeHere", () => {
  const spots = gridSpots({ minX: 0, maxX: 2000, minZ: 0, maxZ: 2000 }, 22);
  const n = spots.filter((p) => rockHere(p, 0.15)).length;
  assert.ok(n > spots.length * 0.08 && n < spots.length * 0.25, `${n}/${spots.length}`);
  assert.notDeepEqual(spots.map((p) => rockHere(p, 0.4)), spots.map((p) => treeHere(p, 0.4)));
});
