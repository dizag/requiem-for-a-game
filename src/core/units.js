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
export const MS_PER_S = 1000;                  // milliseconds in a second
// The world's shape and saved form (structural, not balance; numbers.js header):
export const GHOSTS_MAX = 16;                  // the most ghosts opts.ghosts may ask for
export const DEF_COLS = 50, DEF_ROWS = 70;     // a generated arena's size without opts.cols/rows
export const MIN_COLS = 9, MIN_ROWS = 5;       // the smallest map (a layout or generated)
export const MIN_GEN_ROWS = 30;                // the fewest rows of a generated arena
export const MIN_LAYOUT_DOTS = 20;             // a layout with fewer dots is refused
export const SNAP_V = 2;                       // serialize()'s format version
export const PHASE_STEPS = 3;                  // substeps in a wall in a row = a phase error (loopErr)
export const REST_FOREVER = 1e9;               // a trapped ghost's rest (ms): it stays for good
// an input code's intent name (index = the code on the wire; sim.js tick()
// reads the intent layer by it, src/config/layers/intent.json)
export const INTENT = Object.freeze(["none", "left", "right", "back"]);
