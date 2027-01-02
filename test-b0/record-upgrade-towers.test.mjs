// record-upgrade-towers.test.mjs — a maze saved before its map's flags moved to the very corners (owner
// 2027-01-02) opens with its flags there, held and eaten as they were.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as Core from "../src/core/index.js";

const require = createRequire(import.meta.url);
const { upgradeSnap } = require("../server/world/snap-upgrade.cjs");
const { upgradeTowers, MOVED } = require("../server/world/towers-upgrade.cjs");
const Maps = require("../tools/maps.cjs");

const SET = Core.pluginsFor(Core.STD_PLUGINS.map((p) => p.id), Core.REGISTRY);
const NAMES = { "28x31": "maze-28x31-portals", "50x70": "weave-50x70-portals" };
const worldOf = (name) => Core.createWorld({ mode: "conquest", ghosts: 4, layout: Maps.loadMap(name), plugins: SET, seed: 9, nHeroes: 1 });

for (const [size, name] of Object.entries(NAMES)) test(`${name}: a saved maze's flags come to the corners`, () => {
  const w = worldOf(name), now = JSON.parse(w.serialize()), pairs = MOVED[size];
  assert.deepEqual([...w.towerCells], pairs.map(([, to]) => to), "the map's own flags, in the same order");
  // the maze as it was saved: each flag on its old cell, a dot on the new one; flag 0 eaten, dot 1 eaten
  const back = new Map(pairs.flatMap(([a, b]) => [[a, b], [b, a]])), was = (k) => back.get(k) ?? k;
  const old = structuredClone(now), L = old.layers;
  L.towers.list = L.towers.list.map((t, i) => ({ ...t, key: was(t.key), taken: i === 0, holder: i === 0 ? 0 : -1 }));
  L.pickups.dots = L.pickups.dots.map(was).filter((k) => k !== pairs[1][1]);
  L.pickups.en = L.pickups.en.map(was).filter((k) => k !== pairs[0][0]);
  const copy = structuredClone(old), up = upgradeSnap(old, SET), fresh = worldOf(name);
  fresh.restore(up);
  assert.deepEqual(up.layers.towers.list.map((t) => [t.key, t.taken, t.holder]), pairs.map(([, to], i) => [to, i === 0, i === 0 ? 0 : -1]));
  assert.ok(!fresh.energ.has(pairs[0][1]) && fresh.energ.has(pairs[1][1]), "the eaten one stays eaten");
  assert.ok(fresh.dots.has(pairs[0][0]) && !fresh.dots.has(pairs[1][0]), "the dot went to the flag's old cell");
  assert.deepEqual(old, copy, "the input is not changed");
  assert.equal(upgradeTowers(up.layers), up.layers, "once only");
});

test("the cells of the siege, the floor and the attempt's start move too; another map's stay", () => {
  const layers = { terrain: { cols: 28, rows: 31 }, towers: { list: MOVED["28x31"].map(([key]) => ({ key })) },
    siege: { dotBack: [[1003, 1005], [7, 9]] }, artifacts: { floor: [{ key: 1003, count: 2 }] },
    ownership: { cq: { start: { dots: [1003, 5], en: [1005] } } } };
  const up = upgradeTowers(layers);
  assert.deepEqual(up.siege.dotBack, [[1005, 1005], [7, 9]]);
  assert.deepEqual(up.artifacts.floor, [{ key: 1005, count: 2 }]);
  assert.deepEqual(up.ownership.cq.start, { dots: [1005, 5], en: [1003] });
  const other = { ...layers, terrain: { cols: 20, rows: 20 } };
  assert.equal(upgradeTowers(other), other);
  assert.deepEqual(upgradeTowers({ ...layers, ownership: { cq: null } }).ownership, { cq: null });
});
