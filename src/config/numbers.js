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
// Artifacts T1 (spec 2026-11-22 §6.1): the common sections of
// src/config/artifacts.json (spawn, hero, bomb) are numbers too. They are
// read here under the path `artifacts.` (CONFIG below is config.json plus
// those sections), so the world can override them like any other number.
// The artifact types' own fields are checked by the artifacts plugin's
// catalog (src/plugins/artifacts/catalog.js), not here.
//
// Pure: no DOM, no Math.random, no time, no fs.
"use strict";

import CONFIG_FILE from "./config.json" with { type: "json" };
import ARTIFACTS from "./artifacts.json" with { type: "json" };

// the numbers' source: config.json, and artifacts.json's common sections
// under `artifacts` (its `types` stay with the catalog)
const CONFIG = Object.freeze({ ...CONFIG_FILE,
  artifacts: { spawn: ARTIFACTS.spawn, hero: ARTIFACTS.hero, bomb: ARTIFACTS.bomb } });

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
  flag:          (v)                             => (v ? 1 : 0),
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
// the owner's value an entry's converter takes: a flag is a JSON boolean,
// every other one a number >= 0
const RAW_OK = { flag: (v) => typeof v === "boolean" };
const rawOk = (e, v) => (RAW_OK[e.conv] ?? goodNum)(v);
const RAW_WHY = { flag: " must be true or false" };
const rawWhy = (e) => RAW_WHY[e.conv] ?? " must be a number";

// Pairs of entries that bound each other (economy final review M6): lo is
// at least `least` and at most hi. A mission at distance 1 or a range with
// min > max would spawn nothing.
const PAIRS = Object.freeze([
  Object.freeze({ lo: "mission.distMin", hi: "mission.distMax", least: 2 }),
  Object.freeze({ lo: "artifacts.hero.hp", hi: "artifacts.hero.hpMax", least: 1 }),
]);
const badPair = (c, { lo, hi, least }) => {
  const a = valueAt(c, lo)[1], b = valueAt(c, hi)[1];
  return !(a >= least && a <= b);
};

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
    const e = Object.values(t).find((e) => !rawOk(e, valueAt(c, e.at)[1]));
    return e === undefined ? null : e.at + rawWhy(e);
  },
  (c, t) => {
    const e = Object.values(t).find((e) => {
      const d = CONV[e.conv](valueAt(c, e.at)[1], c.base, c);
      return !(d >= e.min && d <= e.max);
    });
    return e === undefined ? null : e.at + " out of range";
  },
  (c) => {
    const p = PAIRS.find((p) => badPair(c, p));
    return p === undefined ? null : p.lo + " must be at least " + p.least + " and at most " + p.hi;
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
  ENERG_TRIES:    N("spawn.energizerTries",            "plain",         1,     10000,  "tries", "How many random cells are tried for one random energizer before giving up until the next time."),
  // ---- bombs (spec 2026-11-18): a dropped bomb's fuse, its blast and flame and
  // the boxes on the map; the two-thumb drop window. Artifacts T1: what a box
  // gives and the cap went to artifacts.json types.bombs (count, max), the
  // box's return time to artifacts.spawn.every
  BOMB_FUSE:      N("bombs.fuse",                      "secTicks",      1,     6000,   "ticks", "How long a dropped bomb burns before it blows up."),
  BOMB_RANGE:     N("bombs.range",                     "cells",         1,     20,     "cells", "How far the blast reaches in each of the four directions (it stops before a wall)."),
  BOMB_FLAME:     N("bombs.flame",                     "secTicks",      1,     6000,   "ticks", "How long the flame stays on the cells the blast reached."),
  BOMB_ON_MAP:    N("bombs.onMap",                     "plain",         0,     10,     "count", "Most bomb boxes on the map at once; 0 = none appear."),
  BOTH_THUMBS_MS: N("input.bothThumbs",                "secMs",         0,     1000,   "ms",    "Touch: pressing the opposite button within this time after the first drops a bomb."),
  // ---- spawn (continued; the bombs rows above keep their place in the order)
  GHOST_TRIES:    N("spawn.ghostTries",                "plain",         1,     10000,  "tries", "How many random cells are tried for a new or eaten ghost far from the players; none found = no new ghost, the eaten one stays."),
  GSAWN_DIST:     N("spawn.gsawnDist",                 "cells",         0,     50,     "cells", "An eaten ghost goes back to a nest cell no closer than this to a living player (else to any open nest cell)."),
  FAR_DIST:       N("spawn.farDist",                   "cells",         0,     50,     "cells", "A ghost placed at random (an eaten one whose nest has no open way out) appears no closer than this to a living player (steps along the grid)."),
  GHOST_REST_MIN: N("spawn.ghostRest.min",             "secMs",         0,     60000,  "ms",    "A new ghost waits at least this long before it starts to move."),
  GHOST_REST_SPAN: N("spawn.ghostRest.span",           "secMs",         0,     60000,  "ms",    "How much longer it may wait at random (0 .. span-1 ms more)."),
  // ---- the world at the start (src/core/sim.js createWorld; were literals there)
  HERO_RING:      N("spawn.heroRing",                  "cells",         0,     20,     "cells", "Heroes' start spots are searched in square rings around the start, out to this many cells."),
  HERO_GAP:       N("spawn.heroGap",                   "cellPct",       0,     10000,  "mc",    "No two heroes' start spots are closer than this."),
  REL_FIX_1:      N("spawn.release.at1",               "plain",         0,     100000, "dots",  "The first extra ghost is released after this many dots eaten."),
  REL_FIX_2:      N("spawn.release.at2",               "plain",         0,     100000, "dots",  "The second extra ghost is released after this many dots eaten."),
  REL_FIX_3:      N("spawn.release.at3",               "plain",         0,     100000, "dots",  "The third extra ghost is released after this many dots eaten."),
  REL_FIX_N:      N("spawn.release.count",             "plain",         0,     16,     "count", "How many ghosts each release adds."),
  GHOSTS_MAX_FIX: N("ghosts.max",                      "plain",         1,     16,     "count", "Most ghosts at once."),
  GHOST_PER_HEROES: N("ghosts.perHeroes",              "plain",         1,     16,     "heroes", "One more start ghost for every this many heroes (up to ghosts.max)."),
  GHOSTS_START_FIX: N("ghosts.start",                  "plain",         0,     16,     "count", "Ghosts at the start for one hero."),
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
  // ---- world map (relay-store.cjs, the relay's world and wallets)
  WORLD_FLUSH_MS: N("world.flush",                     "secMs",         100,   60000,  "ms",    "How often the relay writes the world to its data file."),
  WALLET_LEDGER_KEEP: N("wallet.ledgerKeep",           "plain",         1,     10000,  "entries", "Wallet ledger entries kept per player."),
  WALLET_EARN_MAX: N("wallet.earnMax",                 "plain",         1,     1000000000, "points", "The most points one stay in a maze may add to a wallet (a page reports its own score)."),
  TRANSIT_FEE:    N("transit.fee",                     "plain",         0,     100000, "points", "Default points a transit pays to enter another player's maze."),
  TRANSIT_FEE_MIN: N("transit.feeMin",                 "plain",         0,     100000, "points", "The lowest transit fee a maze may ask."),
  TRANSIT_FEE_MAX: N("transit.feeMax",                 "plain",         0,     100000, "points", "The highest transit fee a maze may ask."),
  // economy T1 (economy spec 2026-11-21): missions and the shop
  MISSION_EVERY_MS: N("mission.every",                 "secMs",         5000,  3600000, "ms",     "How often the relay may place a mission package."),
  MISSION_MAX_OPEN: N("mission.maxOpen",               "plain",         0,     50,     "missions", "Most missions alive at once."),
  MISSION_DIST_MIN: N("mission.distMin",               "plain",         1,     20,     "squares", "Fewest squares from the package to its destination."),
  MISSION_DIST_MAX: N("mission.distMax",               "plain",         1,     20,     "squares", "Most squares from the package to its destination."),
  MISSION_PER_SQUARE: N("mission.perSquare",           "plain",         0,     100000, "points", "Reward per square of distance for a delivered package."),
  MISSION_DEADLINE_MS: N("mission.deadline",           "secMs",         30000, 7200000, "ms",     "Life of a mission; at this time after spawn it ends wherever it is."),
  SHOP_RESCUE_PRICE: N("shop.rescuePrice",             "plain",         0,     100000, "points", "Price of one rescue in the shop."),
  SHOP_RESCUE_MAX: N("shop.rescueMax",                 "plain",         0,     9,      "rescues", "Most rescues a player may hold at once."),
  // ---- artifacts T1 (artifacts spec 2026-11-22 §6.1; src/config/artifacts.json)
  ART_SPAWN_EVERY: N("artifacts.spawn.every",          "secTicks",      20,    72000,  "ticks", "How often a new artifact appears in the maze (if there is room)."),
  ART_ON_MAP:     N("artifacts.spawn.onMap",           "plain",         0,     50,     "count", "Most artifacts on the floor of a maze at once; 0 = none appear."),
  HERO_HP:        N("artifacts.hero.hp",               "plain",         1,     100,    "hp",    "A hero's life points at the start."),
  HERO_HP_MAX:    N("artifacts.hero.hpMax",            "plain",         1,     100,    "hp",    "Most life points a hero can have."),
  BOMB_SHIELD_DAMAGE: N("artifacts.bomb.damage",       "plain",         0,     100,    "hp",    "Life points a bomb's blast takes from a shield."),
  BOMB_KILLS:     N("artifacts.bomb.killsHero",        "flag",          0,     1,      "0/1",   "1: a bomb's blast kills a hero without a shield at once; 0: it takes life points like a shot."),
  // world-map Task 11: the page's world map, screen pixels per square
  WORLDMAP_CELL_PX: N("worldMap.cell",                 "plain",         4,     200,    "px",    "The world map on the page: screen pixels per square."),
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

// The owner's config as loaded, with artifacts.json's common sections under
// `artifacts` (admin page Task 5 shows it; read only).
export { CONFIG };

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
