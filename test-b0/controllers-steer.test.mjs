// controllers-steer.test.mjs — state machine Task 4: the ghost's steering
// controller (src/core/controllers/ghost-steer.js). It turns a target cell
// into a heading; which target (chase, flee, wander) stays the caller's.
// Plus: classic cl-pac-1 draws rnd exactly as before the move (fixture
// test-b0/fixtures/rnd-trace-cl-pac-1.json, recorded from a2e94cb; state
// machine Task 8 re-recorded it, after the own-pace wander rest, and checks
// it in layer-ghost-behavior), and the
// search depth is a config number.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { steerToward, stepToward, steerAway, wander } from "../src/core/controllers/ghost-steer.js";
import { DEFAULTS, NUMBERS } from "../src/config/numbers.js";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// a plus-shaped grid: junction (3,3) has exits N E S W
const GRID = [
  "#######",
  "#.....#",
  "#.#.#.#",
  "#.....#",
  "#.#.#.#",
  "#.....#",
  "#######",
];
const maze = { open: (x, y) => GRID[y] !== undefined && GRID[y][x] === "." };
const N = 0, E = 1, S = 2, W = 3;
// a ghost at the center of (3,3), heading north: S is its way back
const ghost = (h = N, x = 3, y = 3) => ({ x: x * 1000, y: y * 1000, h, rest: 0 });
const noRnd = () => { throw new Error("rnd drawn"); };
const fixedRnd = (v) => { const r = () => { r.n++; return v; }; r.n = 0; return r; };

test("steer: toward picks first BFS step", () => {
  // (5,5): E is 3 steps from it, N and W 5
  assert.equal(steerToward(ghost(), { x: 5, y: 5 }, maze, 49), E);
  assert.equal(stepToward(ghost(), { x: 5, y: 5 }, maze, 24), E);
  // ties go to the first exit in N E S W order
  assert.equal(steerToward(ghost(), { x: 3, y: 5 }, maze, 49), N);
  // an adjacent target is taken straight, even the way back; stepToward
  // never turns back
  assert.equal(steerToward(ghost(), { x: 3, y: 4 }, maze, 49), S);
  assert.equal(stepToward(ghost(), { x: 3, y: 4 }, maze, 24), N);
  // the search stops at depth: E is 3 steps from (5,5)
  assert.equal(stepToward(ghost(), { x: 5, y: 5 }, maze, 2), -1);
  assert.equal(stepToward(ghost(), { x: 5, y: 5 }, maze, 3), E);
  // unreachable (a wall cell with no open side) = -1, no rnd drawn
  assert.equal(steerToward(ghost(), { x: 0, y: 0 }, maze, 49), -1);
  assert.equal(stepToward(ghost(), { x: 0, y: 0 }, maze, 24), -1);
  // no target throws (final review: no hidden random walk) and draws nothing
  const r = fixedRnd(0.5);
  assert.throws(() => steerToward(ghost(), null, maze, r, 49), /steerToward: no target/);
  assert.equal(r.n, 0);
  // a ghost with no open side (outside the grid) has nowhere to go
  assert.equal(steerToward(ghost(N, 10, 10), { x: 5, y: 5 }, maze, 49), -1);
});

test("steer: away picks max-distance, 99 for unreachable", () => {
  // from (3,1): N is 1 step, E and W 3 — E is first of the farthest
  assert.equal(steerAway(ghost(), { x: 3, y: 1 }, maze, 24), E);
  // depth 1: E and W are out of reach (99), N is 1 — unreachable wins
  assert.equal(steerAway(ghost(), { x: 3, y: 1 }, maze, 1), E);
  // heading E (W is the way back): N 1, E out of reach, S out of reach
  assert.equal(steerAway(ghost(E), { x: 3, y: 1 }, maze, 1), E);
  // never the way back: (1,1) heading W — E (the way back) is 3 steps from
  // (1,3), S only 1, yet S it is
  assert.equal(steerAway(ghost(W, 1, 1), { x: 1, y: 3 }, maze, 24), S);
  // outside the grid: no open side
  assert.equal(steerAway(ghost(N, 10, 10), { x: 3, y: 1 }, maze, 24), -1);
});

test("steer: wander takes one rnd draw over the exits without the way back", () => {
  const r = fixedRnd(0.99);
  assert.equal(wander(ghost(), maze, r), W);                   // cand N E W
  assert.equal(r.n, 1);
  // (1,1) heading N: S is the way back, E the only other exit
  assert.equal(wander(ghost(N, 1, 1), maze, fixedRnd(0)), E);
  assert.equal(wander(ghost(N, 10, 10), maze, noRnd), -1);
});

// the fixture is the new core's own trace: re-recorded at ec6a70c (Task 8,
// wander rest by the ghost's own pace) and re-recorded again in Task 18 with no
// change; re-record with `node tools/golden/record.cjs --core new --probe
// rnd-trace` (no git diff while the sim is unchanged); the pre-migration trace (before Task 5's own ghost pace and no
// freeze) is in git history. Maps are data (2026-11-18): generated mazes
// are gone, so the trace was re-recorded on cl-pac-1 (pacman-28x31, seed 1;
// it was cl-gen-1, rnd-trace-cl-gen-1.json, in git history)
test("rnd order: classic ghost wander draws same sequence as the recorded trace", async () => {
  const fix = JSON.parse(fs.readFileSync(
    path.join(ROOT, "test-b0", "fixtures", "rnd-trace-cl-pac-1.json"), "utf8"));
  const Core = await import("./fixtures/core.mjs");
  const { scenarios } = require(path.join(ROOT, "tools/golden/scenarios.cjs"));
  const { runScenario } = require(path.join(ROOT, "tools/golden/run.cjs"));
  const sc = { ...scenarios.find((s) => s.id === fix.id), ticks: fix.ticks };
  // the world's rnd position (draws so far) after every tick
  const rn = [];
  const spy = { ...Core, createWorld(o) {
    const w = Core.createWorld(o), step = w.stepTick;
    w.stepTick = (...a) => { const r = step(...a); rn.push(JSON.parse(w.serialize()).rn); return r; };
    return w;
  } };
  runScenario(spy, sc);
  assert.ok(new Set(fix.rn).size > 10, "the fixture has ghost decisions");
  assert.deepEqual(rn, fix.rn);
});

// owner 2026-12-06: 40 (was 24), with the farther sight (seeDistance 20)
test("numbers: SEARCH_DEPTH default 40", () => {
  assert.equal(DEFAULTS.SEARCH_DEPTH, 40);
  assert.equal(NUMBERS.SEARCH_DEPTH.at, "ghosts.default.searchDepth");
  assert.equal(NUMBERS.SEARCH_DEPTH.unit, "cells");
});
