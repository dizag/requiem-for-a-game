// scenarios.cjs — the golden scenario list, shared by the old and new core.
// Pure data: opts go verbatim to createWorld; script ops run before
// stepTick() on tick t (see run.cjs). Both cores run this same list: never
// change a scenario without re-recording golden/old/ (old core) and golden/
// (new core) with tools/golden/record.cjs.
"use strict";
const fs = require("fs");
const path = require("path");

const PACMAN = fs.readFileSync(path.join(__dirname, "../../mazes/pacman-28x31.txt"), "utf8");
const START = [{ t: 0, op: "start" }];
const T = 3000;

const scenarios = [
  { id: "cl-gen-1", opts: { seed: 1 }, ticks: T, script: START },
  { id: "cl-gen-2", opts: { seed: 2 }, ticks: T, script: START },
  { id: "cl-gen-3", opts: { seed: 3 }, ticks: T, script: START },
  { id: "cl-gen-7-n2", opts: { seed: 7, nHeroes: 2 }, ticks: T, script: START },
  { id: "cl-gen-11-n4", opts: { seed: 11, nHeroes: 4 }, ticks: T, script: START },
  { id: "cl-lay-5", opts: { seed: 5, layout: PACMAN }, ticks: T, script: START },
  { id: "cl-restore", opts: { seed: 2 }, ticks: T,
    script: [...START, { t: 600, op: "snapRestore" }] },
  { id: "cq-gen-9", opts: { seed: 9, mode: "conquest" }, ticks: T, script: START },
  { id: "cq-lay-4", opts: { seed: 4, mode: "conquest", layout: PACMAN }, ticks: T, script: START },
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

module.exports = { scenarios };
