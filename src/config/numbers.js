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
// The rows themselves (path, converter, bounds, unit, note per number) are
// in numbers-table.js; this file loads, checks and merges them.
//
// Pure: no DOM, no Math.random, no time, no fs.
"use strict";

import CONFIG_FILE from "./config.json" with { type: "json" };
import ARTIFACTS from "./artifacts.json" with { type: "json" };
import { TABLE } from "./numbers-table.js";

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
    const bad = leafPaths(c).find((p) => !p.startsWith("base.") && !p.startsWith("keys.") && !p.startsWith("desktop.") && !p.startsWith("audio.") && !known.has(p));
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
// number >= 0 (the "keys." section is key names: src/config/keys.js; the "desktop." section is view-only: src/config/desktop.js; the "audio." section too: src/config/audio.js), base values > 0, every converted value in [min, max]),
// otherwise a short reason naming the path.
export function checkConfig(config, table) {
  for (const check of CONFIG_CHECKS) {
    const why = check(config, table);
    if (why !== null) return why;
  }
  return null;
}

// TABLE: the rows, one per number (numbers-table.js).


{
  const why = checkConfig(CONFIG, TABLE);
  if (why !== null) throw new Error("config.json: " + why);
}

// {NAME: {at, conv, def, min, max, unit, note}}; def = the converted value.
export const NUMBERS = Object.freeze(Object.fromEntries(Object.entries(TABLE).map(([k, e]) =>
  [k, Object.freeze({ ...e, def: CONV[e.conv](valueAt(CONFIG, e.at)[1], CONFIG.base, CONFIG) })])));

// The owner's config as loaded, with artifacts.json's common sections under
// `artifacts` (admin page Task 5 shows it; read only).
export { CONFIG, TICK_MS };

// The desktop view numbers live outside TABLE/DEFAULTS (the rules id hashes DEFAULTS).
export { DESKTOP } from "./desktop.js";
// The sound numbers too (volumes, tempo, fades): src/config/audio.js, config.json "audio".
export { AUDIO } from "./audio.js";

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
