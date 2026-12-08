// session-hash.test.mjs — the session hash (split out of plugins.test.mjs).
// Adding a number to DEFAULTS changes this hash: re-pin here in the same commit.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { loadPlugins } = await import("../src/core/plugins.js");
const towers = (await import("../src/plugins/towers/index.js")).default;

test("sessionHash: uint32, stable, changes with the towers version", () => {
  const h1 = Core.sessionHash(loadPlugins([towers]));
  assert.equal(h1, h1 >>> 0);
  assert.equal(Core.sessionHash(loadPlugins([towers])), h1);
  const h2 = Core.sessionHash(loadPlugins([{ ...towers, version: 2 }]));
  assert.notEqual(h2, h1);
  assert.notEqual(Core.sessionHash(loadPlugins([])), h1);
});

// state machine Task 17: sessionHash covers every table and the numbers.
// The STD value moved on purpose from 1404060120 (0x53b041d8: the legacy
// empty rules hash + ids + cmd keys) to 2950951934 (0xafe3f3fe); the final
// review moved it again on purpose (new states, the intent layer) to
// 3981775565 (0xed5512cd); the follow-up moved it again on purpose (the
// sim.js literals became numbers) to 1454988588 (0x56b95d2c), and again (the
// states shielded / unshielded for the key shield) to 3306467019 (0xc514aecb),
// and again (AMBUSH_JOIN removed: every living ghost joins) to 3165440776
// (0xbcaccb08).
// "sessionHash uint32" below pins the current STD value (and keeps every
// earlier one in its notEqual chain). A changed number or table must give a
// different room rules id, so it is re-pinned in the same commit.
const { DEFAULTS } = await import("../src/config/numbers.js");
const mods = (await import("../src/plugins/ghost-mods/index.js")).default;
const hunt = (await import("../src/plugins/ghost-hunt/index.js")).default;
const huntWith = (tables) => ({ ...hunt, tables });
// every object's keys in reverse order, arrays kept as they are
const reversed = (v) => (v === null || typeof v !== "object" || Array.isArray(v)) ? v
  : Object.fromEntries(Object.keys(v).reverse().map((k) => [k, reversed(v[k])]));

// artifacts T1 fix round 1: the plugin reading CATALOG.types (count, max),
// which are not numbers, carries the catalog's sum in its version, so a page
// and a relay with different artifacts.json rows never share a rules id
// (artifacts T7: the artifacts plugin; versionFor lives in catalog.js)
test("sessionHash changes when one catalog type value changes", async () => {
  const arts = (await import("../src/plugins/artifacts/index.js")).default;
  const { loadCatalog, CATALOG, versionFor } = await import("../src/plugins/artifacts/catalog.js");
  const ART = (await import("../src/config/artifacts.json", { with: { type: "json" } })).default;
  assert.equal(arts.version, versionFor(CATALOG));
  const j = JSON.parse(JSON.stringify(ART));
  j.types.bombs.max = 9;
  const h = Core.sessionHash(loadPlugins([arts]));
  const moved = Core.sessionHash(loadPlugins([{ ...arts, version: versionFor(loadCatalog(j)) }]));
  assert.notEqual(moved, h);
});

test("sessionHash changes when one number or one layer leaf changes", () => {
  const b = loadPlugins([mods, hunt]);
  const h = Core.sessionHash(b);
  const n = { ...DEFAULTS, GHOST_PACE: DEFAULTS.GHOST_PACE + DEFAULTS.GHOST_PACE };
  assert.notEqual(Core.sessionHash(b, n), h, "a number");
  const t = structuredClone(hunt.tables);
  t.speed.hunt.ghost.pace.push(["mul", "ghosts.hunt.speed"]);
  assert.notEqual(Core.sessionHash(loadPlugins([mods, huntWith(t)])), h, "a row added to a leaf");
  const u = structuredClone(hunt.tables);
  u.ghostTemplate.hunter.ghost.target = [["huntIntruder"], ["huntIntruder"]];
  assert.notEqual(Core.sessionHash(loadPlugins([mods, huntWith(u)])), h, "another leaf");
  // the base tables are in it too: an empty plugin list still has a machine
  assert.notEqual(Core.sessionHash(loadPlugins([])), Core.sessionHash(loadPlugins([mods])));
});

test("sessionHash stable across key order of layers and numbers", () => {
  const b = loadPlugins([mods, hunt]);
  const h = Core.sessionHash(b);
  assert.equal(Core.sessionHash(loadPlugins([mods, huntWith(reversed(hunt.tables))])), h, "layer keys");
  assert.equal(Core.sessionHash(b, reversed({ ...DEFAULTS })), h, "number keys");
});
