// ghost-mods / rush — RUSH (ghost modifiers Task 2): a ghost that speeds up
// near an attacker. While an intruder (alive hero, id !== w.ownerSeat) is
// within w.numbers.RUSH_RANGE BFS steps of the ghost's cell, the ghost runs at
// w.numbers.RUSH_GSPD ‰ of its normal speed — instead of its type's speed
// (ghost-mods answers the ghostSpeed hook before the type plugins). Otherwise
// null: the type's own speed applies. An ordered ghost is never asked (the
// core's ghostSpeed returns null for it), so it keeps the normal speed.
// No state, no w.rnd() draw. Pure: no DOM, no Math.random, no time.
import { nearestIntruder } from "../ghost-patrol/index.js";

function speed(w, g){
  const n = nearestIntruder(w, Math.round(g.x / 1000), Math.round(g.y / 1000), w.numbers.RUSH_RANGE);
  return n ? w.numbers.RUSH_GSPD : null;
}

export default Object.freeze({ speed });
