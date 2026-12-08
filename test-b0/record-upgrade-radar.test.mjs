// record-upgrade-radar.test.mjs — ghost-command Task 3 fix round 2 (C1): an
// owned maze saved before the bait radar has no `radar` layer; upgradeSnap
// gives it {restUntil:-1} so it still restores in today's set.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as Core from "../src/core/index.js";

const require = createRequire(import.meta.url);
const { upgradeSnap } = require("../server/world/snap-upgrade.cjs");
const Maps = require("../tools/maps.cjs");

const freshWorld = () => Core.createWorld({
  mode: "conquest", ghosts: 4, owned: true, layout: Maps.loadMap(Maps.MAPS.default),
  plugins: Core.STD_PLUGINS, seed: 9, nHeroes: 1 });

test("an old snap without radar gets restUntil -1 and restores", () => {
  const w = freshWorld();
  for (let t = 0; t < 20; t++) w.stepTick();
  const old = JSON.parse(w.serialize());
  assert.deepEqual(old.layers.radar, { restUntil: -1 });
  delete old.layers.radar;
  assert.doesNotThrow(() => freshWorld().restore(old), "the page upgrades it itself (hook)");
  const up = upgradeSnap(old, Core.STD_PLUGINS);
  assert.deepEqual(up.layers.radar, { restUntil: -1 });
  assert.equal("radar" in old.layers, false, "the input is not changed");
  const w2 = freshWorld();
  assert.doesNotThrow(() => w2.restore(up));
  assert.equal(w2.layerState.radar.restUntil, -1);
  assert.deepEqual(upgradeSnap(up, Core.STD_PLUGINS), up);
});
