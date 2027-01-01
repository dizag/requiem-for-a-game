// record-upgrade-terrain.test.mjs — a maze saved before its map file moved a
// guard's start cell still opens (owner 2027-01-01: the centre portal took
// that cell). The last test pins each map's checksum: a map edit that would
// shut the saved mazes fails here, before it is shipped.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as Core from "../src/core/index.js";
import { checksum } from "../src/core/layers/terrain.js";

const require = createRequire(import.meta.url);
const { upgradeSnap, upgradeRecSnap } = require("../server/world/snap-upgrade.cjs");
const Maps = require("../tools/maps.cjs");

const SET = Core.pluginsFor(Core.STD_PLUGINS.map((p) => p.id), Core.REGISTRY);
const OLD_SUM = 3975092650;                       // maze-28x31-portals before the centre portal
const layoutOf = (name) => Maps.loadMap(name);
const worldOf = (name) => Core.createWorld({ mode: "conquest", ghosts: 4, layout: layoutOf(name),
                                             plugins: SET, seed: 9, nHeroes: 1 });
const savedWith = (w, sum) => {
  const d = JSON.parse(w.serialize());
  d.layers.terrain.sum = sum;
  return d;
};

test("a maze saved on the map of before the centre portal opens", () => {
  const w = worldOf("maze-28x31-portals"), old = savedWith(w, OLD_SUM);
  assert.throws(() => worldOf("maze-28x31-portals").restore(old), /terrain/);
  const up = upgradeRecSnap({ tick: 4, hash: 1, data: old }, SET, () => worldOf("maze-28x31-portals"));
  assert.doesNotThrow(() => worldOf("maze-28x31-portals").restore(up.data));
  assert.equal(up.hash, w.wireHash() >>> 0);
  assert.equal(old.layers.terrain.sum, OLD_SUM, "the input is not changed");
});

test("a snap of any other maze is still refused", () => {
  const w = worldOf("maze-28x31-portals");
  for (const d of [savedWith(w, 12345), { ...savedWith(w, OLD_SUM), layers: { ...savedWith(w, OLD_SUM).layers,
                   terrain: { cols: 50, rows: 70, sum: OLD_SUM } } }])
    assert.throws(() => worldOf("maze-28x31-portals").restore(upgradeSnap(d, SET)), /terrain/);
});

// A new sum here means every maze saved on that map stops opening: give the
// old sum a row in server/world/terrain-upgrade.cjs, then change it here.
const SHIPPED = { "maze-28x31-portals": 1901868995, "weave-50x70-portals": 1076121887 };
for (const [name, sum] of Object.entries(SHIPPED))
  test("the saved mazes of " + name + " still fit its map", () => assert.equal(checksum(worldOf(name)), sum));
