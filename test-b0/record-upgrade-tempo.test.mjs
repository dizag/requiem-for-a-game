// record-upgrade-tempo.test.mjs — maze tempo (spec 2026-12-06, plan Task 3):
// a maze conquered before the tempo plugin still opens. Its record has the
// standard ids of that day (no "tempo"); upgradeRecord gives it today's
// standard ids and rules hex (no "different rules" at its portal), and
// upgradeSnap gives its stored snap an empty tempo layer (100 %, nothing
// pending) so it restores in today's set.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as Core from "../src/core/index.js";

const require = createRequire(import.meta.url);
const { upgradeRecord, PRE_TEMPO_IDS, PRE_POSITION_IDS, PRE_SPREAD_IDS, PRE_GATES_IDS } = require("../server/world/record-upgrade.cjs");
const { upgradeSnap } = require("../server/world/snap-upgrade.cjs");
const { readPlugins } = require("../server/config/plugins.cjs");
const Maps = require("../tools/maps.cjs");

const std = readPlugins({}, new URL("..", import.meta.url).pathname);
const NO_TEMPO = Core.STD_PLUGINS.filter(p => p.id !== "tempo");
const freshWorld = (plugins = Core.STD_PLUGINS) => Core.createWorld({
  mode: "conquest", ghosts: 4, owned: true, layout: Maps.loadMap(Maps.MAPS.default),
  plugins, seed: 9, nHeroes: 1 });
// a std conquest world's snap as the code before the tempo plugin wrote it
function snapWithoutTempo() {
  const w = freshWorld(NO_TEMPO);
  for (let t = 0; t < 50; t++) w.stepTick();
  const data = JSON.parse(w.serialize());
  assert.equal("tempo" in data.layers, false);
  return data;
}

test("PRE_TEMPO_IDS is today's standard list without tempo", () => {
  assert.deepEqual(PRE_TEMPO_IDS, std.stdIds.filter(id => id !== "tempo" && id !== "ghost-position" && id !== "ghost-spread" && id !== "gates"));   // owner 2026-12-08: POSITION, ghost-spread
  assert.equal(PRE_TEMPO_IDS.length, 13);
  assert.equal(Object.isFrozen(PRE_TEMPO_IDS), true);
});
test("review focus 1: a record of the pre-tempo standard set takes today's ids and hex", () => {
  const rec = { code: "c", cid: "o", rules: "00000000", plugins: PRE_TEMPO_IDS.slice() };
  const up = upgradeRecord(rec, std);
  assert.deepEqual(up.plugins, std.stdIds); assert.equal(up.rules, std.stdRulesHex);
  assert.ok(up.plugins.includes("tempo"));
  assert.equal(upgradeRecord(up, std), up, "already today's: the same object");
});
test("a custom set without tempo keeps its ids", () => {
  const rec = { code: "c", cid: "o", plugins: ["core-cmds", "towers"], rules: std.rulesOf(["core-cmds", "towers"]) };
  assert.equal(upgradeRecord(rec, std), rec);
});
test("an old snap gets an empty tempo layer and restores in today's set", () => {
  const old = snapWithoutTempo();
  const up = upgradeSnap(old, Core.STD_PLUGINS);
  assert.deepEqual(up.layers.tempo, { pct: 100, next: null });
  assert.equal("tempo" in old.layers, false, "the input is not changed");
  assert.doesNotThrow(() => freshWorld().restore(up));
  assert.throws(() => freshWorld().restore(old), "without the upgrade today's set refuses it");
  assert.deepEqual(upgradeSnap(up, Core.STD_PLUGINS), up, "a current snap comes back with the same content");
});
test("a set without the tempo plugin gets no tempo layer", () => {
  assert.equal("tempo" in upgradeSnap(snapWithoutTempo(), NO_TEMPO).layers, false);
});

// owner 2026-12-08: POSITION: a record of the standard set before ghost-position
test("a record of the pre-position standard set takes today's ids and hex", () => {
  assert.deepEqual(PRE_POSITION_IDS, std.stdIds.filter(id => id !== "ghost-position" && id !== "ghost-spread" && id !== "gates"));
  assert.equal(Object.isFrozen(PRE_POSITION_IDS), true);
  const rec = { code: "c", cid: "o", rules: "00000000", plugins: PRE_POSITION_IDS.slice() };
  const up = upgradeRecord(rec, std);
  assert.deepEqual(up.plugins, std.stdIds); assert.equal(up.rules, std.stdRulesHex);
  assert.ok(up.plugins.includes("ghost-position"));
});
// owner 2026-12-08: the ghosts keep apart: a record of the standard set before ghost-spread
test("a record of the pre-spread standard set takes today's ids and hex", () => {
  assert.deepEqual(PRE_SPREAD_IDS, std.stdIds.filter(id => id !== "ghost-spread" && id !== "gates"));
  assert.equal(Object.isFrozen(PRE_SPREAD_IDS), true);
  const rec = { code: "c", cid: "o", rules: "00000000", plugins: PRE_SPREAD_IDS.slice() };
  const up = upgradeRecord(rec, std);
  assert.deepEqual(up.plugins, std.stdIds); assert.equal(up.rules, std.stdRulesHex);
  assert.ok(up.plugins.includes("ghost-spread"));
});
// owner 2026-12-08: round patrol: a square patrol entry becomes null, others stay
test("upgradeSnap turns a square ghost.patrol tpl entry into null and leaves the others", () => {
  const w = freshWorld();
  const data = JSON.parse(w.serialize());
  const square = { kind: "ghost.patrol", region: [0, 0, 3, 3], onDetect: "passive", range: 3 };
  const round = { kind: "ghost.patrol", center: [1, 1], onDetect: "passive", range: 3, tgt: null };
  const other = { kind: "ghost.route", route: [[1, 1]] };
  data.layers.ownership.tpl = [square, round, other, null];
  const up = upgradeSnap(data, Core.STD_PLUGINS);
  assert.deepEqual(up.layers.ownership.tpl, [null, round, other, null]);
  assert.equal(data.layers.ownership.tpl[0], square, "the input is not changed");
});
// owner 2027-01-01: the portals: a record of the standard set before gates
test("a record of the pre-gates standard set takes today's ids; its snap gets an empty gates layer", () => {
  assert.deepEqual(PRE_GATES_IDS, std.stdIds.filter(id => id !== "gates"));
  const rec = { code: "c", cid: "o", rules: "00000000", plugins: PRE_GATES_IDS.slice() };
  const up = upgradeRecord(rec, std);
  assert.deepEqual(up.plugins, std.stdIds); assert.equal(up.rules, std.stdRulesHex);
  const data = JSON.parse(freshWorld().serialize());
  delete data.layers.gates;
  assert.deepEqual(upgradeSnap(data, Core.STD_PLUGINS).layers.gates, { ships: [], guards: [], line: [], at: {} });
});
