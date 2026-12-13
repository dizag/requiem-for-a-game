// scenarios.cjs — the golden scenario lists.
// Pure data: opts go verbatim to createWorld; script ops run before
// stepTick() on tick t (see run.cjs).
//   oldScenarios — the OLD core's list (legacy-core.js, golden/old/), frozen:
//     most of it runs generated mazes, which only the old core still has.
//     Never change it; golden/old/ is never re-recorded.
//   scenarios — the NEW core's list (golden/). Maps are data: generated
//     mazes are gone from the new core, so every scenario names a map
//     (mazes/*.txt). Never change one without re-recording golden/ with
//     node tools/golden/record.cjs --core new.
"use strict";
const fs = require("fs");
const path = require("path");

const BASE_MAZE = fs.readFileSync(path.join(__dirname, "../../mazes/maze-28x31.txt"), "utf8");
const WEAVE = fs.readFileSync(path.join(__dirname, "../../mazes/weave-50x70.txt"), "utf8");
// the old core knows no T (legacy-core.js parseLayout: T = wall) and
// golden/old/ was recorded on the map with its 4 corner energizers as o:
// the frozen list gets the map with T -> o, so golden/old/ stays unchanged
const { oldCoreText } = require("../maps.cjs");
const OLD_BASE = oldCoreText(BASE_MAZE);
const START = [{ t: 0, op: "start" }];
const T = 3000;
// cq-cool's ghostSet cell (see cq-cool below) and cq-win's towers on weave
// (the map's T cells, row by row, as w.towerCells lists them)
const COOL_X = 21, COOL_Y = 46; // recomputed 2026-12-05 for the faster speed
const TOWERS = [[1, 1], [48, 1], [1, 68], [48, 68]];

const oldScenarios = [
  { id: "cl-gen-1", opts: { seed: 1 }, ticks: T, script: START },
  { id: "cl-gen-2", opts: { seed: 2 }, ticks: T, script: START },
  { id: "cl-gen-3", opts: { seed: 3 }, ticks: T, script: START },
  { id: "cl-gen-7-n2", opts: { seed: 7, nHeroes: 2 }, ticks: T, script: START },
  { id: "cl-gen-11-n4", opts: { seed: 11, nHeroes: 4 }, ticks: T, script: START },
  { id: "cl-lay-5", opts: { seed: 5, layout: OLD_BASE }, ticks: T, script: START },
  { id: "cl-restore", opts: { seed: 2 }, ticks: T,
    script: [...START, { t: 600, op: "snapRestore" }] },
  { id: "cq-gen-9", opts: { seed: 9, mode: "conquest" }, ticks: T, script: START },
  { id: "cq-lay-4", opts: { seed: 4, mode: "conquest", layout: OLD_BASE }, ticks: T, script: START },
  // ghost 0 dropped onto hero 0's tick-50 position -> death -> cool (20 ticks)
  // -> reset (attempt 2, state ready) -> start again at t 100.
  // (21, 62.5) is hero 0's position at t 50, taken from a pre-run of this
  // scenario without the ghostSet. It depends on the driver in run.cjs and
  // on the core: RECOMPUTE it whenever either changes, or the forced death
  // is lost (node tools/golden/record.cjs --core new --probe cq-cool-pos).
  // State machine Task 18: recomputed with the new core, same (21, 62.5) as
  // the old core (hero 0's path up to t 50 did not change).
  { id: "cq-cool", opts: { seed: 9, mode: "conquest", coolTicks: 20 }, ticks: T,
    script: [...START,
      { t: 50, op: "ghostSet", i: 0, x: 21, y: 62.5, h: 2, rest: 0 },
      { t: 100, op: "start" }] },
  // test-conquest.js W4 on seed 9: all dots but one gone, hero 0 placed on
  // the 4 towers one tick each, then on the last dot -> win.
  { id: "cq-win", opts: { seed: 9, mode: "conquest" }, ticks: T,
    script: [...START,
      { t: 1, op: "eatAllBut", keep: [15001] },
      { t: 1, op: "setPos", i: 0, x: 1, y: 1, h: 1 },     // tower 0 (1001)
      { t: 2, op: "setPos", i: 0, x: 47, y: 1, h: 2 },    // tower 1 (47001)
      { t: 3, op: "setPos", i: 0, x: 47, y: 67, h: 0 },   // tower 2 (47067)
      { t: 4, op: "setPos", i: 0, x: 1, y: 67, h: 0 },    // tower 3 (1067)
      { t: 5, op: "setPos", i: 0, x: 15, y: 1, h: 1 }] }, // last dot (15001)
];

// the new core: the old list on maps. cl-gen-* -> cl-pac-* (maze-28x31,
// same seeds), the 4-hero run and the conquest runs on weave-50x70 (the
// size the generated conquest maze had); cl-lay-5 / cq-lay-4 unchanged.
const scenarios = [
  { id: "cl-pac-1", opts: { seed: 1, layout: BASE_MAZE }, ticks: T, script: START },
  { id: "cl-pac-2", opts: { seed: 2, layout: BASE_MAZE }, ticks: T, script: START },
  { id: "cl-pac-3", opts: { seed: 3, layout: BASE_MAZE }, ticks: T, script: START },
  { id: "cl-pac-7-n2", opts: { seed: 7, nHeroes: 2, layout: BASE_MAZE }, ticks: T, script: START },
  { id: "cl-weave-11-n4", opts: { seed: 11, nHeroes: 4, layout: WEAVE }, ticks: T, script: START },
  { id: "cl-lay-5", opts: { seed: 5, layout: BASE_MAZE }, ticks: T, script: START },
  { id: "cl-restore", opts: { seed: 2, layout: BASE_MAZE }, ticks: T,
    script: [...START, { t: 600, op: "snapRestore" }] },
  { id: "cq-weave-9", opts: { seed: 9, mode: "conquest", layout: WEAVE }, ticks: T, script: START },
  { id: "cq-lay-4", opts: { seed: 4, mode: "conquest", layout: BASE_MAZE }, ticks: T, script: START },
  // ghost 0 dropped onto hero 0's tick-50 position -> death -> cool (20 ticks)
  // -> reset (attempt 2, state ready) -> start again at t 100.
  // (X, Y) is hero 0's position at t 50, taken from a pre-run of this
  // scenario without the ghostSet. RECOMPUTE it whenever the driver or the
  // core changes, or the forced death is lost
  // (node tools/golden/record.cjs --core new --probe cq-cool-pos).
  { id: "cq-cool", opts: { seed: 9, mode: "conquest", coolTicks: 20, layout: WEAVE }, ticks: T,
    script: [...START,
      { t: 50, op: "ghostSet", i: 0, x: COOL_X, y: COOL_Y, h: 2, rest: 0 },
      { t: 100, op: "start" }] },
  // all dots but one gone, hero 0 placed on the 4 towers one tick each,
  // then on the last dot -> win.
  { id: "cq-win", opts: { seed: 9, mode: "conquest", layout: WEAVE }, ticks: T,
    script: [...START,
      { t: 1, op: "eatAllBut", keep: [15000] },
      { t: 1, op: "setPos", i: 0, x: TOWERS[0][0], y: TOWERS[0][1], h: 1 },
      { t: 2, op: "setPos", i: 0, x: TOWERS[1][0], y: TOWERS[1][1], h: 2 },
      { t: 3, op: "setPos", i: 0, x: TOWERS[2][0], y: TOWERS[2][1], h: 0 },
      { t: 4, op: "setPos", i: 0, x: TOWERS[3][0], y: TOWERS[3][1], h: 0 },
      { t: 5, op: "setPos", i: 0, x: 15, y: 0, h: 1 }] }, // last dot (15000)
];

module.exports = { scenarios, oldScenarios };
