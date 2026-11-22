// follow.js — which hero a watcher's screen follows (owner 2026-11-23: a
// watcher picks any player). A tab without a hero of its own (a WATCH, the
// commander after its hero fell, the admin's watch) follows one hero: the
// camera, the HUD's score / hearts / backpack are that hero's. The turn
// buttons (← → / A D, the touch sides) and E step to the previous / next
// player. Local to this tab: never sent, never in the world or a hash.
// Pure: no DOM, no time.
"use strict";

// the heroes a step may land on: the live ones, or every one when none lives
function pickable(heroes){
  const live = heroes.map((h, i) => (h && h.alive ? i : -1)).filter((i) => i >= 0);
  return live.length ? live : heroes.map((_, i) => i);
}

/**
 * The hero after (s = 1) or before (s = -1) `cur` among the pickable ones,
 * wrapping around; `cur` itself when there is nobody else.
 * @param {Array<{alive:boolean}>} heroes
 * @param {number} cur
 * @param {number} s   -1 | 1
 * @returns {number}
 */
export function stepFollow(heroes, cur, s){
  const ids = pickable(heroes || []);
  if (ids.length === 0) return 0;
  const n = ids.length;
  const at = ids.indexOf(cur);
  if (at < 0) return s < 0 ? ids[n - 1] : ids.find((i) => i > cur) ?? ids[0];
  return ids[(at + (s < 0 ? -1 : 1) + n) % n];
}

/** a hero index that exists in `heroes` (cur, else 0) */
export const clampFollow = (heroes, cur) => ((heroes && heroes[cur]) ? cur : 0);
