// world.test.mjs — B0 Task 8: world of mazes, seams only (nothing playable).
// createGameWorld holds several maze worlds; maze 0 runs on the session seed
// as-is (bit-identical to createWorld), maze k>0 on fnv1a(seed + ":" + mazeId).
// step ticks only mazes with at least one player. The portal row
// (enterCell hero portal, rel "own") is guarded by heroConqueredOwn and its
// action enterMaze is not built in B0.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const Core = await import("./fixtures/core.mjs");
const { createGameWorld } = await import("../src/core/world/world.js");
const { loadPlugins } = await import("../src/core/plugins.js");
const { createMachine } = await import("../src/core/machine/machine.js");
const { DEFAULTS } = await import("../src/config/numbers.js");
const terrain = await import("../src/core/layers/terrain.js");
const { scenarios } = require(path.join(ROOT, "tools/golden/scenarios.cjs"));
const { runScenario } = require(path.join(ROOT, "tools/golden/run.cjs"));

const N = 500;

test("one maze through createGameWorld = createWorld on cl-pac-1 for 500 ticks", () => {
  const sc0 = scenarios.find(s => s.id === "cl-pac-1");
  const sc = { ...sc0, ticks: N };
  // the same scenario, but the world is maze 0 of a game world and every
  // tick goes through gw.step (the one placed player drives seat 0)
  let gw = null;
  const viaWorld = {
    ...Core,
    createWorld(opts){
      const { seed, ...rest } = opts;
      gw = createGameWorld({ seed, mazes: [{ mazeId: "home", opts: rest }] });
      gw.place("p0", "home", 0);
      const w = gw.mazes.get("home");
      return new Proxy(w, {
        get(t, k){ return k === "stepTick" ? () => gw.step({}) : t[k]; },
      });
    },
  };
  const a = runScenario(Core, sc), b = runScenario(viaWorld, sc);
  assert.equal(b.hashes.length, N);
  assert.deepEqual(b.hashes, a.hashes);
  assert.deepEqual(b.sums, a.sums);
  // golden/cl-pac-1.json is the new core's recording (state machine Task 18)
  const gold = JSON.parse(fs.readFileSync(path.join(ROOT, "golden", "cl-pac-1.json"), "utf8"));
  assert.deepEqual(b.hashes, gold.hashes.slice(0, N));
  assert.equal(gw.mazes.get("home").tick > 0, true);
});

test("maze k>0 runs on fnv1a(seed + ':' + mazeId)", () => {
  const gw = createGameWorld({ seed: 7, mazes: [
    { mazeId: "a", opts: Core.withMap({}) }, { mazeId: "b", opts: Core.withMap({ mode: "conquest" }) }] });
  const ref0 = Core.createWorld({ seed: 7 });
  const ref1 = Core.createWorld({ seed: Core.fnv1a("7:b"), mode: "conquest" });
  assert.equal(gw.mazes.get("a").tickHash(), ref0.tickHash());
  assert.equal(gw.mazes.get("b").tickHash(), ref1.tickHash());
  assert.equal(gw.mazes.get("b").serialize(), ref1.serialize());
  assert.deepEqual([...gw.mazes.keys()], ["a", "b"]);
});

test("an empty maze does not advance tick; inputs reach the right seat", () => {
  const gw = createGameWorld({ seed: 3, mazes: [
    { mazeId: "m0", opts: Core.withMap({ nHeroes: 2 }) }, { mazeId: "m1", opts: Core.withMap({}) }] });
  const m0 = gw.mazes.get("m0"), m1 = gw.mazes.get("m1");
  m0.start(); m1.start();
  gw.place("p1", "m0", 1);
  assert.deepEqual(gw.players.get("p1"), { mazeId: "m0", seat: 1 });
  assert.equal(gw.mazeOf("p1"), m0);
  assert.equal(gw.mazeOf("nobody"), null);
  // same frames on a plain world: [0, code of p1]
  const ref = Core.createWorld({ seed: 3, nHeroes: 2 });
  ref.start();
  for (let t = 0; t < 30; t++){
    const code = t % 7 === 0 ? 2 : 0;
    gw.step({ p1: code });
    ref.stepTick([0, code]);
    assert.equal(m0.tickHash(), ref.tickHash(), "tick " + t);
  }
  assert.equal(m0.tick, 30);
  assert.equal(m1.tick, 0);
  // moving the player: m0 empties and stops, m1 starts ticking
  gw.place("p1", "m1", 0);
  gw.step({});
  assert.equal(m0.tick, 30);
  assert.equal(m1.tick, 1);
});

test("createGameWorld refuses bad input", () => {
  assert.throws(() => createGameWorld({ mazes: [{ mazeId: "a", opts: Core.withMap({}) }] }), /seed required/);
  assert.throws(() => createGameWorld({ seed: 1, mazes: [] }), /at least one maze/);
  assert.throws(() => createGameWorld({ seed: 1, mazes: [
    { mazeId: "a", opts: Core.withMap({}) }, { mazeId: "a", opts: Core.withMap({}) }] }), /maze twice: a/);
  const gw = createGameWorld({ seed: 1, mazes: [{ mazeId: "a", opts: Core.withMap({}) }] });
  assert.throws(() => gw.place("p", "zz", 0), /unknown maze zz/);
  assert.throws(() => gw.place("p", "a", 1), /bad seat 1/);
  assert.throws(() => gw.place("p", "a", -1), /bad seat -1/);
  gw.place("p", "a", 0);
  gw.place("p", "a", 0);                         // same player again: fine
  assert.throws(() => gw.place("q", "a", 0), /seat 0 in a taken by p/);
});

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
