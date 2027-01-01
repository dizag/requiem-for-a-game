// src/config/city-gates.js — the portals of the 3D city: every number of
// their look. Angles in radians, times in seconds. When a portal opens and
// who comes out of it is the game's (config.json, group "gates").
const TURN = 2 * Math.PI;

export const CITY_GATES = Object.freeze({
  url: "media/city/models/portal.glb",
  // metres per unit of the model (the opening is 1.72 units in radius)
  scale: Object.freeze({ centre: 20, edge: 15 }),
  heightM: 40,            // the middle of the rings: the ships' flying height
  poolRadius: 1.72,
  octaves: 2,             // layers of the plasma's noise: fewer is lighter
  // speed: the full one, its sign is the way; step: at rest a sign stands at the top
  rings: Object.freeze({
    maya: Object.freeze({ speed: 1.5, step: TURN / 20 }),
    zodiac: Object.freeze({ speed: -1.1, step: TURN / 12 }),
    plasma: Object.freeze({ speed: 3.2, step: TURN }),
  }),
  motion: Object.freeze({
    spinUp: 1.25, spinDown: 1.1,        // how fast it gains and loses speed (1/s)
    openFrom: 0.5, openTo: 0.92,        // the part of the speed at which the plasma opens
    settleBelow: 0.12, settleRate: 3,
    surgeTime: 0.28,                    // the burst is strongest this long after it starts
  }),
  glow: Object.freeze({ rest: 0.16, active: 1, breath: 0.25, breathRate: 1.3 }),
  surgeReach: 1.5,        // how far the burst leaps out, in units of the model
});
