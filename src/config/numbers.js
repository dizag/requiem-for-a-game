// numbers.js — every game-balance number, read from config.json.
//
// Change values in config.json; this file holds paths, converters, bounds and
// notes. config.json is grouped by part of the game and speaks the owner's
// units: speeds (and the catch distance) are percentages of a base value,
// distances are cells, times are seconds; its `base` section scales every
// value of a kind (base.speed = the hero's normal speed, base.cell = one cell,
// base.second = one second). Each entry here names its config path (`at`) and
// a converter (`conv`, a key of CONV) that turns the owner's value into the
// flat internal integer the code reads (`def`), once, at load.
//
// To run ONE world with different numbers, put only the changed ones in
// `worldOpts.numbers` (e.g. {NEED_PCT: 50}), in the flat internal names and
// units below; the relay carries worldOpts to every player, so all of them
// compute with the same numbers.
// `min`/`max` bound what an override may ask for; `unit` says how to read the
// internal value (mc: 1000 = one cell; ‰: per mille — of the hero's speed
// for speedPct, of the subject's own speed for pctMil; ms/cell: a pace;
// ticks: 50 ms).
// Paces (state machine Task 5): hero.speed and ghosts.speed are each a pace
// in ms per cell, `base` at the start, `by` ms faster every `every` dots
// eaten, never below `min`; the speed layer (src/config/layers/speed.json)
// reads them by path and multiplies the per-state factors (‰) on top.
//
// Not here on purpose (they shape the wire or saved state, not balance):
// TICK_MS, SUB_MS, SCALE, GHOSTS_MAX, map sizes, SIEGE_SEATS,
// TOWERS, protocol limits, render pixels.
//
// Pure: no DOM, no Math.random, no time, no fs.
"use strict";

import CONFIG from "./config.json" with { type: "json" };

const TICK_MS = 50;

// Owner value -> internal integer. v = the value at the entry's path,
// b = the config's base section, c = the whole config.
export const CONV = Object.freeze({
  speedPct:      (v, b = CONFIG.base)            => Math.round(v / b.speed * 1000),
  pctMil:        (v)                             => Math.round(v * 10),
  cellPct:       (v, b = CONFIG.base)            => Math.round(v / 100 * b.cell * 1000),
  cellsMc:       (v, b = CONFIG.base)            => Math.round(v * b.cell * 1000),
  cells:         (v, b = CONFIG.base)            => Math.round(v * b.cell),
  secTicks:      (v, b = CONFIG.base)            => Math.round(v * b.second * 1000 / TICK_MS),
  secMs:         (v, b = CONFIG.base)            => Math.round(v * b.second * 1000),
  plain:         (v)                             => Math.round(v),
});

const own = Object.prototype.hasOwnProperty;
const isNode = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// [found, value] at a dotted path of `o`.
function valueAt(o, at) {
  let n = o;
  for (const k of at.split(".")) {
    if (!isNode(n) || !own.call(n, k)) return [false, undefined];
    n = n[k];
  }
  return [true, n];
}

// Every leaf path of `o` (a leaf is anything that is not a plain object).
function leafPaths(o, pre = "") {
  return Object.keys(o).flatMap((k) =>
    isNode(o[k]) ? leafPaths(o[k], pre + k + ".") : [pre + k]);
}

const goodNum = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;

// Each check: (config, table) -> why|null; the first why wins.
const CONFIG_CHECKS = [
  (c) => isNode(c) && isNode(c.base) ? null : "must be an object with a base section",
  (c) => {
    const bad = ["speed", "cell", "second"].find((k) => !goodNum(c.base[k]) || c.base[k] <= 0);
    return bad === undefined ? null : "base." + bad + " must be a number > 0";
  },
  (c, t) => {
    const known = new Set(Object.values(t).map((e) => e.at));
    const bad = leafPaths(c).find((p) => !p.startsWith("base.") && !known.has(p));
    return bad === undefined ? null : "unknown " + bad;
  },
  (c, t) => {
    const e = Object.values(t).find((e) => !valueAt(c, e.at)[0]);
    return e === undefined ? null : "missing " + e.at;
  },
  (c, t) => {
    const e = Object.values(t).find((e) => !goodNum(valueAt(c, e.at)[1]));
    return e === undefined ? null : e.at + " must be a number";
  },
  (c, t) => {
    const e = Object.values(t).find((e) => {
      const d = CONV[e.conv](valueAt(c, e.at)[1], c.base, c);
      return !(d >= e.min && d <= e.max);
    });
    return e === undefined ? null : e.at + " out of range";
  },
];

// null when `config` fits `table` (every path known and present, every value a
// number >= 0, base values > 0, every converted value in [min, max]),
// otherwise a short reason naming the path.
export function checkConfig(config, table) {
  for (const check of CONFIG_CHECKS) {
    const why = check(config, table);
    if (why !== null) return why;
  }
  return null;
}

// One entry: at = config path, conv = CONV key, min/max/unit in internal units.
const N = (at, conv, min, max, unit, note) => Object.freeze({ at, conv, min, max, unit, note });

const TABLE = {
  // ---- core (src/core/sim.js)
  KILL_MC:        N("ghosts.default.catchDistance",    "cellPct",       100,   1000,   "mc",    "How close a ghost and a hero must be for a catch."),
  HERO_PACE:      N("hero.speed.base",                 "plain",         200,   2000,   "ms",    "Hero pace at the start: milliseconds per cell (smaller = faster)."),
  HERO_EVERY:     N("hero.speed.progress.every",       "plain",         1,     10000,  "dots",  "The hero gets faster once every this many dots eaten."),
  HERO_BY:        N("hero.speed.progress.by",          "plain",         0,     1000,   "ms",    "How many ms per cell the hero's pace drops at each step."),
  HERO_MIN:       N("hero.speed.progress.min",         "plain",         200,   2000,   "ms",    "The hero's fastest pace (ms per cell)."),
  GHOST_PACE:     N("ghosts.speed.base",               "plain",         200,   2000,   "ms",    "Ghost pace at the start: milliseconds per cell (smaller = faster); its own, not the hero's."),
  GHOST_EVERY:    N("ghosts.speed.progress.every",     "plain",         1,     10000,  "dots",  "Ghosts get faster once every this many dots eaten."),
  GHOST_BY:       N("ghosts.speed.progress.by",        "plain",         0,     1000,   "ms",    "How many ms per cell the ghost pace drops at each step."),
  GHOST_MIN:      N("ghosts.speed.progress.min",       "plain",         200,   2000,   "ms",    "The ghosts' fastest pace (ms per cell)."),
  GSPD_FRT:       N("ghosts.frightened.speed",         "pctMil",        100,   2000,   "‰",     "Ghost speed while frightened (power time), per mille of its own speed."),
  GSPD_DOT:       N("ghosts.onDot.speed",              "pctMil",        100,   2000,   "‰",     "Ghost speed in a cell that still has a dot (when dotSlow is on), per mille of its own speed."),
  RESPAWN_MS:     N("ghosts.default.respawn",          "secMs",         50,    60000,  "ms",    "How long an eaten ghost waits in the nest before it comes back."),
  HPOW:           N("hero.powerSpeed",                 "speedPct",      100,   3000,   "‰",     "Hero speed during power time."),
  RECHARGE_TICKS: N("energizers.recharge",             "secTicks",      20,    72000,  "ticks", "How often a new energizer appears (if there is room)."),
  ENERG_MAX:      N("energizers.max",                  "plain",         0,     50,     "count", "Most random energizers on the map at once; 0 = none appear."),
  COOLDOWN_TICKS: N("conquest.cooldown",               "secTicks",      20,    6000,   "ticks", "Conquest: wait after a failed attempt before the reset."),
  CHASE_MC:       N("ghosts.default.seeDistance",      "cellsMc",       1000,  100000, "mc",    "How far a ghost can see a hero and start the chase."),
  SCT_PERIOD:     N("ghosts.default.huntScatterCycle", "secTicks",      20,    72000,  "ticks", "Length of one hunt+scatter cycle of the ghosts."),
  SCT_WINDOW:     N("ghosts.default.scatter",          "secTicks",      0,     72000,  "ticks", "Scatter part of each cycle, when ghosts do not chase; 0 = never scatter."),
  SEARCH_DEPTH:   N("ghosts.default.searchDepth",      "cells",         1,     98,     "cells", "How far (path steps) a ghost searches when it chases a hero it sees or flees one in scatter; farther cells count as out of reach."),
  // ---- the classic ghost's wander (state machine Task 8, the ghostBehavior
  // layer's wanderDot / wanderOpen rows; were the literals 60/85 and 500 + 0..699
  // in sim.js decideGhost)
  WANDER_DOT:     N("ghosts.default.wanderChance.dot",  "plain",         0,     100,    "%",     "A classic ghost that sees no hero, on a cell with a dot: the chance it walks on at once (else it walks on after a rest)."),
  WANDER_OPEN:    N("ghosts.default.wanderChance.open", "plain",         0,     100,    "%",     "The same chance on a cell without a dot."),
  WANDER_REST_MIN:  N("ghosts.default.wanderRest.min",  "pctMil",        0,     10000,  "‰",     "The shortest such rest, per mille of the ghost's own pace (its ms per cell)."),
  WANDER_REST_SPAN: N("ghosts.default.wanderRest.span", "pctMil",        0,     10000,  "‰",     "How much longer the rest may be at random (0 .. span-1 more), per mille of the ghost's own pace."),
  // ---- ghost types (the HUNT and AMBUSH ghost templates)
  GHOST_ROAM:     N("ghosts.default.roam",             "cells",         1,     10,     "cells", "A ghost sent to a point, or an AMBUSH ghost at home, keeps moving within this many path steps of it."),
  HUNT_GSPD:      N("ghosts.hunt.speed",               "pctMil",        100,   2000,   "‰",     "HUNT ghost speed, per mille of its normal speed."),
  RUSH_RANGE:     N("ghosts.rush.range",               "cells",         1,     10,     "cells", "A RUSH ghost speeds up while an attacker is this close (path steps)."),
  RUSH_GSPD:      N("ghosts.rush.speed",               "pctMil",        100,   2000,   "‰",     "RUSH ghost speed near an attacker, per mille of its normal speed."),
  AMBUSH_RANGE:   N("ghosts.ambush.triggerRange",      "cells",         1,     30,     "cells", "How close (path steps) an attacker must come to the AMBUSH ghost to set off the ambush."),
  AMBUSH_ESCAPE:  N("ghosts.ambush.escapeRange",       "cells",         1,     60,     "cells", "The ambush ends when the attacker is farther than this (path steps) from every ghost in it."),
  AMBUSH_REST:    N("ghosts.ambush.rest",              "secTicks",      0,     72000,  "ticks", "How long an AMBUSH ghost waits after an ambush before it can set off another."),
  // ---- spawn (state machine Task 10, the spawn layer src/config/layers/spawn.json;
  // were literals in sim.js spawnGhost, spawnEnerg, killCheck and the start)
  ENERG_HERO_DIST: N("spawn.energizerDist",            "cells",         0,     50,     "cells", "A random energizer appears no closer than this to a living player (steps along the grid, not the path)."),
  ENERG_TRIES:    N("spawn.energizerTries",            "plain",         1,     10000,  "tries", "How many random cells are tried for one random energizer before giving up until the next time."),
  ENERG_START:    N("spawn.energizerStart.count",      "plain",         0,     50,     "count", "Classic generated map: how many random energizers are placed at the start."),
  ENERG_START_DIST: N("spawn.energizerStart.dist",     "cells",         0,     50,     "cells", "Those start energizers appear no closer than this to a player (steps along the grid)."),
  GHOST_TRIES:    N("spawn.ghostTries",                "plain",         1,     10000,  "tries", "How many random cells are tried for a new or eaten ghost far from the players; none found = no new ghost, the eaten one stays."),
  GSAWN_DIST:     N("spawn.gsawnDist",                 "cells",         0,     50,     "cells", "Fixed map: an eaten ghost goes back to a nest cell no closer than this to a living player (else to any open nest cell)."),
  FAR_DIST:       N("spawn.farDist",                   "cells",         0,     50,     "cells", "A ghost placed at random (new, or eaten without a nest) appears no closer than this to a living player (steps along the grid)."),
  GHOST_REST_MIN: N("spawn.ghostRest.min",             "secMs",         0,     60000,  "ms",    "A new ghost waits at least this long before it starts to move."),
  GHOST_REST_SPAN: N("spawn.ghostRest.span",           "secMs",         0,     60000,  "ms",    "How much longer it may wait at random (0 .. span-1 ms more)."),
  // ---- the world at the start (src/core/sim.js createWorld; were literals there)
  HERO_RING:      N("spawn.heroRing",                  "cells",         0,     20,     "cells", "Heroes' start spots are searched in square rings around the start, out to this many cells."),
  HERO_GAP:       N("spawn.heroGap",                   "cellPct",       0,     10000,  "mc",    "No two heroes' start spots are closer than this."),
  REL_FIX_1:      N("spawn.release.fixed.at1",         "plain",         0,     100000, "dots",  "Fixed map: the first extra ghost is released after this many dots eaten."),
  REL_FIX_2:      N("spawn.release.fixed.at2",         "plain",         0,     100000, "dots",  "Fixed map: the second extra ghost is released after this many dots eaten."),
  REL_FIX_3:      N("spawn.release.fixed.at3",         "plain",         0,     100000, "dots",  "Fixed map: the third extra ghost is released after this many dots eaten."),
  REL_FIX_N:      N("spawn.release.fixed.count",       "plain",         0,     16,     "count", "Fixed map: how many ghosts each release adds."),
  REL_GEN_1:      N("spawn.release.generated.at1",     "plain",         0,     100000, "dots",  "Generated map: dots eaten before the first ghost release."),
  REL_GEN_2:      N("spawn.release.generated.at2",     "plain",         0,     100000, "dots",  "Generated map: dots eaten before the second ghost release."),
  REL_GEN_3:      N("spawn.release.generated.at3",     "plain",         0,     100000, "dots",  "Generated map: dots eaten before the third ghost release."),
  REL_GEN_4:      N("spawn.release.generated.at4",     "plain",         0,     100000, "dots",  "Generated map: dots eaten before the fourth ghost release."),
  REL_GEN_N1:     N("spawn.release.generated.first",   "plain",         0,     16,     "count", "Generated map: how many ghosts the first release adds."),
  REL_GEN_N:      N("spawn.release.generated.count",   "plain",         0,     16,     "count", "Generated map: how many ghosts each later release adds."),
  GHOSTS_MAX_FIX: N("ghosts.max.fixed",                "plain",         1,     16,     "count", "Fixed map: most ghosts at once."),
  GHOSTS_MAX_GEN: N("ghosts.max.generated",            "plain",         1,     16,     "count", "Generated map: most ghosts at once, at least."),
  GHOSTS_MAX_BASE: N("ghosts.max.base",                "plain",         0,     16,     "count", "Generated map: most ghosts = this plus one per ghosts.perHeroes heroes, if that is more."),
  GHOST_PER_HEROES: N("ghosts.perHeroes",              "plain",         1,     16,     "heroes", "One more ghost (at the start and at most) for every this many heroes."),
  GHOSTS_START_FIX: N("ghosts.start.fixed",            "plain",         0,     16,     "count", "Fixed map: ghosts at the start for one hero."),
  GHOSTS_START_GEN: N("ghosts.start.generated",        "plain",         0,     16,     "count", "Generated map: ghosts at the start for one hero."),
  // ---- the generated maze (src/core/sim.js buildMaze, scatterDots)
  START_ROW:      N("maze.startRow",                   "cells",         1,     20,     "cells", "Generated map: the start room's centre is this many rows above the bottom (rounded to an odd row)."),
  DOT_DENSITY:    N("maze.dotDensity",                 "plain",         0,     100,    "%",     "Generated map: the chance an open cell gets a dot."),
  MAZE_SEEDS:     N("maze.seeds",                      "plain",         0,     50,     "count", "Generated map: extra random starting points for carving corridors."),
  LOOP_CHANCE:    N("maze.loopChance",                 "plain",         0,     100,    "%",     "Generated map: the chance a dead end with no corridor behind its walls still has one wall knocked out."),
  START_ROOM:     N("maze.start.room",                 "cells",         0,     5,      "cells", "Generated map: the start room reaches this many cells out from its centre (2 = 5×5)."),
  START_EXIT:     N("maze.start.exit",                 "cells",         1,     5,      "cells", "Generated map: how long each of the start room's four exits is."),
  START_CLEAR:    N("maze.start.clear",                "cells",         0,     20,     "cells", "Generated map: no dots closer than this to the start."),
  // ---- eating rules (src/config/layers/interaction.json, machine/methods.js)
  SCORE_DOT:      N("score.dot",                       "plain",         0,     100000, "points", "Points for eating a dot."),
  SCORE_ENERG:    N("score.energizer",                 "plain",         0,     100000, "points", "Points for eating an energizer (or taking a tower)."),
  SCORE_GHOST:    N("score.ghost",                     "plain",         0,     100000, "points", "Points for eating a frightened (or, in a siege, a normal) ghost."),
  POW_MS:         N("energizers.power",                "secMs",         500,   60000,  "ms",    "Power time after eating an energizer (tower energizer in conquest)."),
  POW_SHORT_MS:   N("energizers.shortPower",           "secMs",         500,   60000,  "ms",    "Conquest: power time after a random (non-tower) energizer."),
  // ---- siege (src/plugins/siege/index.js)
  NEED_PCT:       N("siege.needPct",                   "plain",         1,     100,    "%",     "Share of the dots an attacker must eat to take a maze."),
  DOT_BACK:       N("siege.dotBack",                   "secTicks",      20,    72000,  "ticks", "How long an eaten dot stays gone before it comes back."),
  TOWER_BACK:     N("siege.towerBack",                 "secTicks",      20,    72000,  "ticks", "How long a taken tower energizer stays gone before it comes back."),
  ATTACK_COOL:    N("siege.attackCool",                "secMs",         1000,  600000, "ms",    "Wait before the same maze can be attacked again."),
  SHIELD_TICKS:   N("siege.shield",                    "secTicks",      1,     6000,   "ticks", "Short safe time for a hero right after entering a maze."),
  AWAY_TICKS:     N("relay.resume",                    "secTicks",      0,     72000,  "ticks", "How long an away player's seat waits before it counts as out — the relay's resume time, in ticks."),
  // ---- relay (net-server.js)
  LAG_CUT:        N("relay.lagCut",                    "secMs",         0,     60000,  "ms",    "A seat that holds the others back this long is cut; 0 = never cut."),
  RESUME_MS:      N("relay.resume",                    "secMs",         0,     300000, "ms",    "How long a vanished player's seat waits for them; 0 = it frees at once."),
  XC_HOLD:        N("relay.xcHold",                    "secMs",         1000,  600000, "ms",    "An owner command a player holds this long without playing it is dropped."),
  // ---- owner command limits (ghost-route / ghost-patrol {k:"tpl"} checks)
  ROUTE_MIN:      N("commands.route.minPoints",        "plain",         2,     100,    "points", "A PATROL route has at least this many points."),
  ROUTE_MAX:      N("commands.route.maxPoints",        "plain",         2,     100,    "points", "A PATROL route has at most this many points."),
  CMD_RANGE_MIN:  N("commands.range.min",              "plain",         1,     100,    "cells", "The smallest detect range an owner may give a GUARD or PATROL ghost (path steps)."),
  CMD_RANGE_MAX:  N("commands.range.max",              "plain",         1,     100,    "cells", "The largest detect range an owner may give a GUARD or PATROL ghost (path steps)."),
};

{
  const why = checkConfig(CONFIG, TABLE);
  if (why !== null) throw new Error("config.json: " + why);
}

// {NAME: {at, conv, def, min, max, unit, note}}; def = the converted value.
export const NUMBERS = Object.freeze(Object.fromEntries(Object.entries(TABLE).map(([k, e]) =>
  [k, Object.freeze({ ...e, def: CONV[e.conv](valueAt(CONFIG, e.at)[1], CONFIG.base, CONFIG) })])));

export const DEFAULTS = Object.freeze(
  Object.fromEntries(Object.entries(NUMBERS).map(([k, e]) => [k, e.def])));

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
