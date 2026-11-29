// world.test.mjs — B0 Task 8 seams that stay: the terrain cell kind PORTAL
// is reserved, and the portal row (enterCell hero portal, rel "own") is
// guarded by heroConqueredOwn and its action enterMaze is not built in B0.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const Core = await import("./fixtures/core.mjs");
const { loadPlugins } = await import("../src/core/plugins.js");
const { createMachine } = await import("../src/core/machine/machine.js");
const { DEFAULTS } = await import("../src/config/numbers.js");
const terrain = await import("../src/core/layers/terrain.js");
const { scenarios } = require(path.join(ROOT, "tools/golden/scenarios.cjs"));

test("terrain reserves the cell kind PORTAL; no layout carries one", () => {
  assert.deepEqual(terrain.CELL, { OPEN: 0, WALL: 1, PORTAL: 2 });
  assert.ok(Object.isFrozen(terrain.CELL));
  for (const sc of scenarios){
    const w = Core.createWorld(sc.opts);
    assert.equal(w.maze.indexOf(terrain.CELL.PORTAL), -1, sc.id);
  }
});

// state machine Task 6: the guard heroConqueredOwn is the state conqueredOwn
// (check conquered). World map, Task 1: the base portal row (enterCell hero
// portal -> enterMaze) is gone; the portals plugin owns that row. The state
// still holds; the base layers call nothing for a portal, conquered or not.
// Task 2: the portals plugin (STD) owns the one row: portalPark, whatever
// the keys; STD without portals has no row.
test("portal row: state conqueredOwn is off unconquered, on conquered; no base portal row", () => {
  const b = loadPlugins(Core.STD_PLUGINS);
  const M = createMachine(b.machine, DEFAULTS);
  const w = Core.createWorld({ seed: 4, mode: "conquest" });
  const h = w.heroes[0];
  const aState = () => (M.states(w, h).includes("conqueredOwn") ? "conqueredOwn" : "plain");
  const calls = (rel) => M.calls("enterCell", "hero", "portal", { mode: w.mode, rel, aState: aState() });
  assert.equal(w.conquered, false);
  assert.equal(M.states(w, h).includes("conqueredOwn"), false);
  const PARK = [["portalPark"]];
  assert.deepEqual(calls("own"), PARK);
  w.conquered = true;
  assert.equal(M.states(w, h).includes("conqueredOwn"), true);
  assert.deepEqual(calls("own"), PARK);
  assert.deepEqual(calls("other"), PARK);
  const B0 = createMachine(loadPlugins(NO_PORTALS).machine, DEFAULTS);
  assert.deepEqual(B0.calls("enterCell", "hero", "portal", { mode: w.mode, rel: "own", aState: "conqueredOwn" }), [],
    "no base row");
});

// world map Task 2: on STD minus portals (the base rows alone); with STD
// the portals plugin's row would park the hero (portals.test.mjs)
const NO_PORTALS = Core.STD_PLUGINS.filter(p => p.id !== "portals");
test("no base row calls enterMaze (the seam is not reached)", () => {
  const w = Core.createWorld({ seed: 4, mode: "conquest", plugins: NO_PORTALS });
  w.conquered = true;
  assert.deepEqual(w.fire("enterCell", "hero", "portal", { mode: w.mode, rel: "own",
    aState: "conqueredOwn", subj: { a: w.heroes[0] }, key: 0 }), []);
});
