// numbers.js — every game-balance number in one place.
//
// To change the game, change `def` here: every world without overrides uses it.
// To run ONE world with different numbers, put only the changed ones in
// `worldOpts.numbers` (e.g. {NEED_PCT: 50}); the relay carries worldOpts to
// every player, so all of them compute with the same numbers.
// `min`/`max` bound what an override may ask for; `unit` says how to read the
// value (mc: 1000 = one cell; ‰: per mille of the hero's speed; ticks: 50 ms).
//
// Not here on purpose (they shape the wire or saved state, not balance):
// TICK_MS, SUB_MS, SCALE, CT0/CT_MIN, GHOSTS_MAX, map sizes, SIEGE_SEATS,
// TOWERS, protocol limits, render pixels.
//
// Pure: no DOM, no Math.random, no time, no fs.
"use strict";

const N = (def, min, max, unit, note) => Object.freeze({ def, min, max, unit, note });

export const NUMBERS = Object.freeze({
  // ---- core (src/core/sim.js)
  KILL_MC:        N(550,   100,   1000,   "mc",    "How close a ghost and a hero must be for a catch."),
  GSPD:           N(920,   100,   2000,   "‰",     "Ghost speed while hunting, per mille of hero speed."),
  GSPD_FRT:       N(700,   100,   2000,   "‰",     "Ghost speed while frightened (power time)."),
  GSPD_DOT:       N(500,   100,   2000,   "‰",     "Ghost speed in a cell that still has a dot (when dotSlow is on)."),
  RESPAWN_MS:     N(3000,  50,    60000,  "ms",    "How long an eaten ghost waits in the nest before it comes back."),
  HPOW:           N(1100,  100,   3000,   "‰",     "Hero speed during power time."),
  RECHARGE_TICKS: N(1200,  20,    72000,  "ticks", "How often a new energizer appears (if there is room)."),
  ENERG_MAX:      N(5,     0,     50,     "count", "Most random energizers on the map at once; 0 = none appear."),
  COOLDOWN_TICKS: N(600,   20,    6000,   "ticks", "Conquest: wait after a failed attempt before the reset."),
  CHASE_MC:       N(14000, 1000,  100000, "mc",    "How far a ghost can see a hero and start the chase."),
  SCT_PERIOD:     N(300,   20,    72000,  "ticks", "Length of one hunt+scatter cycle of the ghosts."),
  SCT_WINDOW:     N(140,   0,     72000,  "ticks", "Scatter part of each cycle, when ghosts do not chase; 0 = never scatter."),
  // ---- ghost types (the HUNT and AMBUSH ghost templates)
  HUNT_GSPD:      N(850,   100,   2000,   "‰",     "HUNT ghost speed, per mille of its normal speed."),
  AMBUSH_SENSE:   N(7,     1,     30,     "cells", "How far (path steps) a lurking AMBUSH ghost senses an attacker."),
  AMBUSH_CREEP:   N(450,   100,   2000,   "‰",     "AMBUSH ghost speed while it creeps after a sensed attacker, per mille of its normal speed."),
  AMBUSH_RANGE:   N(3,     1,     30,     "cells", "How close (path steps) an attacker must come before the AMBUSH ghost springs."),
  AMBUSH_WAKE_TICKS: N(200, 20,   72000,  "ticks", "How long a sprung AMBUSH ghost chases at normal speed before it hides again."),
  // ---- eating rules (src/core/rules/base-rules.js)
  POW_MS:         N(8000,  500,   60000,  "ms",    "Power time after eating an energizer (tower energizer in conquest)."),
  POW_SHORT_MS:   N(4000,  500,   60000,  "ms",    "Conquest: power time after a random (non-tower) energizer."),
  // ---- siege (src/plugins/siege/index.js)
  NEED_PCT:       N(75,    1,     100,    "%",     "Share of the dots an attacker must eat to take a maze."),
  DOT_BACK:       N(400,   20,    72000,  "ticks", "How long an eaten dot stays gone before it comes back."),
  TOWER_BACK:     N(600,   20,    72000,  "ticks", "How long a taken tower energizer stays gone before it comes back."),
  ATTACK_COOL:    N(30000, 1000,  600000, "ms",    "Wait before the same maze can be attacked again."),
  SHIELD_TICKS:   N(60,    1,     6000,   "ticks", "Short safe time for a hero right after entering a maze."),
  AWAY_TICKS:     N(200,   20,    72000,  "ticks", "How long an away player's seat waits before it counts as out."),
  // ---- relay (net-server.js)
  LAG_CUT:        N(1000,  0,     60000,  "ms",    "A seat that holds the others back this long is cut; 0 = never cut."),
  RESUME_MS:      N(15000, 0,     300000, "ms",    "How long a vanished player's seat waits for them; 0 = it frees at once."),
});

export const DEFAULTS = Object.freeze(
  Object.fromEntries(Object.entries(NUMBERS).map(([k, e]) => [k, e.def])));

const own = Object.prototype.hasOwnProperty;

// Reads every value of `over` exactly once into a plain copy, so what is
// checked is what gets merged (a getter cannot answer twice).
// [why, vals]: why = null and vals = the copy ({} for undefined) when `over`
// is a valid override, otherwise why = a short reason.
function readOver(over) {
  if (over === undefined) return [null, {}];
  if (over === null || typeof over !== "object" || Array.isArray(over))
    return ["must be a plain object", null];
  const proto = Object.getPrototypeOf(over);
  if (proto !== Object.prototype && proto !== null) return ["must be a plain object", null];
  const vals = {};
  for (const k of Object.keys(over)) {
    if (!own.call(NUMBERS, k)) return ["unknown number " + JSON.stringify(k), null];
    const v = over[k], e = NUMBERS[k];
    if (!Number.isInteger(v)) return [k + " must be an integer", null];
    if (v < e.min || v > e.max) return [k + " must be in [" + e.min + ", " + e.max + "]", null];
    vals[k] = v;
  }
  return [null, vals];
}

// null when `over` is a valid override (undefined counts as "no override"),
// otherwise a short reason.
export function checkNumbers(over) {
  return readOver(over)[0];
}

// Frozen {NAME: value}: the defaults with `over` on top. Throws on a bad override.
export function mergeNumbers(over) {
  const [why, vals] = readOver(over);
  if (why !== null) throw new Error("numbers: " + why);
  return Object.freeze({ ...DEFAULTS, ...vals });
}
