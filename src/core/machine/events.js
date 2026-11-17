// events.js — the names of the events the controllers emit and the machine
// takes (spec „Речник на действията/събитията“). collide comes from the
// collision check, the others from the movement controllers.
"use strict";

export const EVENTS = Object.freeze(["collide", "enterCell", "hitWall", "atCenter"]);
