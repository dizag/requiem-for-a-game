// ghost-mods / rush — RUSH (ghost modifiers Task 2): a ghost that speeds up
// near an attacker. While an intruder (alive hero, id !== w.ownerSeat, not on
// power) is within w.numbers.RUSH_RANGE BFS steps of the ghost's cell, the
// ghost runs at w.numbers.RUSH_GSPD ‰ of its normal speed — instead of its
// type's speed (ghost-mods answers the ghostSpeed hook before the type
// plugins). Otherwise null: the type's own speed applies. An ordered ghost is
// never asked (the core's ghostSpeed returns null for it), so it keeps the
// normal speed.
// Owner's ruling (17 Nov): live ghosts only. No rush for an eaten ghost, in a
// world-wide fright (w.frt), or for an intruder on power: the ghost is
// frightened of it (the render's frightFor), not chasing it.
// near(w, g): the same trigger as a bool (the RUSH conditions above, without
// the speed): the states layer's check rushNear (index.js) reads it.
// No state, no w.rnd() draw. Pure: no DOM, no Math.random, no time.
import { bfs, key } from "../ghost-patrol/index.js";

// the ghost itself may rush (each a reason it may not)
const LIVE = [
  (w, g) => !g.eaten,
  (w, g) => !w.frt,
];

// h counts as a rush trigger (dist: BFS steps from the ghost's cell)
const TRIGGER = [
  (w, h) => h.alive,
  (w, h) => h.id !== w.ownerSeat,
  (w, h) => !(h.pow > 0),
];

function near(w, g){
  if (!LIVE.every(f => f(w, g))) return false;
  const dist = bfs(w, Math.round(g.x / 1000), Math.round(g.y / 1000), null, w.numbers.RUSH_RANGE);
  const inRange = h => dist.has(key(Math.round(h.x / 1000), Math.round(h.y / 1000)));
  return w.heroes.some(h => TRIGGER.every(f => f(w, h)) && inRange(h));
}

function speed(w, g){
  return near(w, g) ? w.numbers.RUSH_GSPD : null;
}

export default Object.freeze({ speed, near });
