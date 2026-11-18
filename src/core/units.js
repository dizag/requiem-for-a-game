// units.js — the fixed units of the core: the grid scale, the tick and its
// substeps, the four headings. They shape the wire and saved state, not the
// balance, so they are not in config.json / numbers.js (see its header).
// sim.js and the movement controllers read them from here.
"use strict";

export const SCALE = 1000;                     // 1000 mc = 1 cell
export const TICK_MS = 50, SUB_MS = 5;         // 20 Hz, 10 substeps of 5 ms
export const DIRS = [[0,-1],[1,0],[0,1],[-1,0]]; // N E S W
export const HALF_TURN = DIRS.length / 2;      // heading + HALF_TURN = the reverse
export const PERMILLE = 1000;                  // a ‰ coefficient's whole
export const PERCENT = 100;                    // a % chance's whole (a draw: (rnd() * PERCENT) | 0)
export const MOVE_GUARD = 64;                  // segments one move may take, at most
export const CELL_KEY = 1000;                  // a cell's key: x * CELL_KEY + y
export const UNREACHED = 99;                   // a flee search's distance for a cell out of reach
// an input code's intent name (index = the code on the wire; sim.js tick()
// reads the intent layer by it, src/config/layers/intent.json)
export const INTENT = Object.freeze(["none", "left", "right", "back"]);
