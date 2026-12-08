// ghost-mods / rush — RUSH (ghost modifiers Task 2): a ghost that speeds up
// near an attacker. While an intruder (alive hero, id !== w.ownerSeat, not on
// power) is within w.numbers.RUSH_RANGE BFS steps of the ghost's cell, the
// ghost runs at RUSH_GSPD ‰ of its own speed — instead of its type's speed.
// The speed itself is a machine row (ghost-mods tables.json, state "rush",
// state machine Task 5); an ordered ghost is not in "rush" and keeps the
// normal speed.
// Owner's ruling (17 Nov): live ghosts only. No rush for an eaten ghost, in a
// world-wide fright (w.frt), or for an intruder on power: the ghost is
// frightened of it (the render's frightFor), not chasing it.
// near(w, g): the trigger as a bool: the check rushNear (index.js) reads it.
// No state, no w.rnd() draw. Pure: no DOM, no Math.random, no time.
import { bfs } from "../ghost-patrol/index.js";
import { cellOf, cellKey, ghostIgnores } from "../../core/machine/util.js";

// the ghost itself may rush (each a reason it may not)
const LIVE = [
  (w, g) => !g.eaten,
  (w, g) => !w.frt,
];

// h counts as a rush trigger (dist: BFS steps from the ghost's cell)
const TRIGGER = [
  (w, h) => h.alive,
  (w, h) => !ghostIgnores(w, h),
  (w, h) => !(h.pow > 0),
];

function near(w, g){
  if (!LIVE.every(f => f(w, g))) return false;
  const c = cellOf(g), dist = bfs(w, c.x, c.y, null, w.numbers.RUSH_RANGE);
  const inRange = h => dist.has(cellKey(h));
  return w.heroes.some(h => TRIGGER.every(f => f(w, h)) && inRange(h));
}

export default Object.freeze({ near });
