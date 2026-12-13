// numbers-scope.js — which game numbers the admin page may change from the
// relay (owner 2026-12-13). Such an edit goes into every NEW maze's
// worldOpts.numbers, so every player in the room computes with the same
// numbers, and they reach only what the maze's own rules read (w.numbers).
// The paths below are read elsewhere too: by the relay (its own section,
// the market, missions, the shop, the hero's hp it stores), or by the page's
// screen (event log, world map, plan, waits); a change there would split
// the relay and the page, so they stay read-only until they get their own
// way. A prefix ends with "."; any other entry is one exact path.
// Pure: no DOM, no fs.
"use strict";

export const OUTSIDE_MAZE = Object.freeze([
  "relay.", "world.", "wallet.", "transit.", "mission.", "shop.", "market.", "wait.",
  "worldMap.", "eventLog.", "tempo.", "commands.", "artifacts.hero.",
  "conquest.wonNotice", "siege.attackCool",
]);

const hits = (at) => (p) => (p.endsWith(".") ? at.startsWith(p) : at === p);

// true when the number at config path `at` may be changed for new mazes
export const inMaze = (at) => !OUTSIDE_MAZE.some(hits(at));
