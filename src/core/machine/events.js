// events.js — the names of the events the controllers emit and the machine
// takes (spec „Речник на действията/събитията“). collide comes from the
// collision check, the others from the movement controllers.
// hitWall is used two ways (controllers/move.js): maze true, the maze wall
// stopped the body (nothing to answer); maze false, a pre-step probe of the
// step about to be taken, which the listener answers from the movement
// layer ("stop" / "reverse" block it, anything else lets it pass).
"use strict";

export const EVENTS = Object.freeze(["collide", "enterCell", "hitWall", "atCenter"]);
