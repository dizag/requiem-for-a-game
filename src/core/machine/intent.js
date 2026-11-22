// intent.js — the intent layer's methods (final review, spec line 90:
// "intent | the player's move: turn, back, stop, go").
//
// intent[state][hero][code name] (src/config/layers/intent.json): what a
// seat's input code does to its hero at the start of a play tick (sim.js
// tick()). The code is a name through units.js INTENT (index = the code on
// the wire: none, left, right, back, use, next); "none" has no row, so nothing
// runs; "use" has rows only in the artifacts plugin (artifacts/tables.json).
// Each method follows the machine's contract fn(acc, env, ...args) -> acc,
// the subject the hero:
//   turnLeft / turnRight  want one heading that way, and remember the
//             side (lastTurnDir -1 / 1, the camera's half turn);
//   turnBack  want the reverse of the heading now, with the camera turned
//             at once (lifecycle.js rotateCamTo); the want is the
//             heading, so it does not repeat at the next centre.
// Two turn methods, not one with an argument: a layer's arguments are
// names (loader.js), never a bare number. The names are not turn /
// reverse: "reverse" and "stop" are the movement layer's (methods.js
// MOVE). Stopping and going have no input code today: a hero stops at a wall and goes again by the
// lifecycle layer (hero.atCenter, hero.resume).
// Pure but for the subject: no rnd, no DOM, no time.
"use strict";

import { DIRS, HALF_TURN } from "../units.js";
import { rotateCamTo } from "./lifecycle.js";

// s = -1 (left) or 1 (right): want one heading that way, and remember the
// side (lastTurnDir, the camera's half turn)
const turnBy = (h, s) => {
  h.lastTurnDir = s;
  h.want = (h.want + DIRS.length + s) % DIRS.length;
};

const METHODS = {
  turnLeft:  (acc, { subject: h }) => { turnBy(h, -1); return acc; },
  turnRight: (acc, { subject: h }) => { turnBy(h, 1); return acc; },
  turnBack: (acc, { subject: h }) => {
    const nh = (h.h + HALF_TURN) % DIRS.length;
    rotateCamTo(h, nh);
    h.want = nh;
    return acc;
  },
};

// registered with the base ones (methods.js registerBaseMethods)
export { METHODS as INTENT_METHODS };
