// src/core/cam-turn.js — how far the camera behind a hero turns when the hero's heading goes
// from h to newH (the old sim.js rotateCamTo's table): a quarter turn left or right, a half
// turn round the side of the last turn (lastTurnDir), nothing for the same heading. Pure: one
// rule for the world (machine/lifecycle.js rotateCamTo adds it to the hero's camTarget) and
// for the drawing, which asks the camera for a pressed turn before the world takes it
// (src/app/own-cam.js) — so the two can never disagree about the way round.
"use strict";

import { DIRS, HALF_TURN } from "./units.js";

const QUARTER = Math.PI / HALF_TURN;     // one heading step
const TURN = [
  () => 0,
  () => -QUARTER,
  (last) => (last < 0 ? Math.PI : -Math.PI),
  () => QUARTER,
];
/** radians to add to a hero's camTarget for the heading change h -> newH */
export function camTurn(h, newH, lastTurnDir) {
  return TURN[(newH - h + DIRS.length) % DIRS.length](lastTurnDir);
}
