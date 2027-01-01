// src/config/city-gates.js — the portals of the 3D city: every number of
// their look. Angles in radians, times in seconds. When a portal opens and
// who comes out of it is the game's (config.json, group "gates"). Here the
// night's portal; the day's stone one is only what it changes (city-looks.js).
const TURN = 2 * Math.PI;

export const CITY_GATES = Object.freeze({
  url: "media/city/models/portal-night.glb",
  // scale: metres per unit of the model (the opening is 1.72 units in radius);
  // heightM: the middle of the rings; a ship flies at 40 m, through the
  // middle of an edge one and the lower half of the centre one (whose rings
  // would stand in the water if they hung lower)
  kinds: Object.freeze({
    centre: Object.freeze({ scale: 20, heightM: 62 }),
    edge: Object.freeze({ scale: 15, heightM: 40 }),
  }),
  // the ground round a portal where no tree or rock stands: along its way and across it, in units
  // of the model (its foot is 2.72 by 4.48), and marginM more for a tree's crown
  clear: Object.freeze({ along: 2.72, across: 4.48, marginM: 14 }),
  paint: null,            // colours by material name; null: the model's own (dark metal, neon signs)
  stains: Object.freeze([0.84, 1.14]),   // the stone's darkest and lightest stains, times its colour
  // the signs light up as the rings turn: so the turning is seen from far (owner 2027-01-01).
  // glow: one colour for all; null: each part's own in the model (cyan, magenta, violet);
  // stronger than about 1 the cyan turns white
  signs: Object.freeze({ glow: null, rest: 0.45, active: 0.9 }),
  poolRadius: 1.72,
  octaves: 2,             // layers of the plasma's noise: fewer is lighter
  // speed: the full one, its sign is the way; step: at rest a sign stands at the top;
  // blocks: the stone in so many blocks, every other one times `dark` (a plain stone ring does not seem to turn)
  rings: Object.freeze({
    maya: Object.freeze({ speed: 2, step: TURN / 20, blocks: 10, dark: 1 }),
    zodiac: Object.freeze({ speed: -1.5, step: TURN / 12, blocks: 12, dark: 1 }),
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
