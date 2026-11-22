// catalog.js — the artifacts catalog (artifacts spec 2026-11-22 §6.1): the
// rows of src/config/artifacts.json, checked once at load.
//
// loadCatalog(json) -> a frozen {spawn, hero, bomb, types: {name: row},
// names}: `names` are the type names sorted (the order pickType walks), and
// every row with a `duration` (seconds) also has `durTicks`. A bad row
// throws Error("artifacts: <type>.<field> <why>"): an unknown effect, a
// field its effect needs that is missing, a field no row may have, or a
// value out of bounds (FIELDS). The sections spawn, hero and bomb are
// bounded by numbers.js (their rows ART_*, HERO_HP*, BOMB_*), not here.
//
// `sum` (uint32): fnv1a of the canonical type rows (durTicks included). The
// type rows are rules that are not numbers rows, so sessionHash never sees
// them; a plugin that reads CATALOG.types carries the sum in its version
// (versionFor below; the artifacts plugin's version), and a page and a relay whose artifacts.json rows
// differ get different rules ids. spawn/hero/bomb are not in the sum: they
// are numbers rows, hashed with the numbers.
//
// World code reads spawn, hero and bomb from w.numbers (ART_SPAWN_EVERY,
// ART_ON_MAP, HERO_HP, HERO_HP_MAX, BOMB_SHIELD_DAMAGE, BOMB_KILLS), never
// from CATALOG.spawn/hero/bomb: only the numbers rows follow a room's
// overrides and the admin page. CATALOG.types is the per-type part only.
//
// versionFor(cat) -> "<RULES_VERSION>:<sum hex>": the version of a plugin
// that reads cat.types (artifacts T7: moved here from the bombs plugin).
//
// pickType(cat, rnd) -> a type name drawn with weights spawnChance (rnd:
// w.rnd, a number in [0, 1)), or null when every weight is 0.
//
// Pure: no DOM, no Math.random, no time.
"use strict";

import ART from "../../config/artifacts.json" with { type: "json" };
import { CONV } from "../../config/numbers.js";
import { sumOf } from "../../core/hash.js";

// the base actions a row may name (spec §6.3)
export const EFFECTS_KNOWN = Object.freeze(["bombs", "shield", "speed", "dash", "jump", "life"]);

// the things a shield may block
const BLOCKABLE = Object.freeze(["bomb", "shot"]);

const SECTIONS = Object.freeze(["spawn", "hero", "bomb"]);

const isInt = (v) => Number.isInteger(v);
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isName = (v) => typeof v === "string" && v.length > 0;

// field -> [check(value, row) -> bool, why]
const FIELDS = Object.freeze({
  effect:      [(v) => EFFECTS_KNOWN.includes(v),                   "must be one of " + EFFECTS_KNOWN.join(", ")],
  count:       [(v) => isInt(v) && v >= 1,                          "must be an integer >= 1"],
  max:         [(v, r) => isInt(v) && v >= 1 && v >= r.count,       "must be an integer >= 1 and >= count"],
  hp:          [(v) => isInt(v) && v >= 1,                          "must be an integer >= 1"],
  duration:    [(v) => isNum(v) && v > 0,                           "must be a number of seconds > 0"],
  speed:       [(v) => isNum(v) && v > 0,                           "must be a percentage > 0"],
  blocks:      [(v) => Array.isArray(v) && v.every((b) => BLOCKABLE.includes(b)),
                                                                    "must be a list of " + BLOCKABLE.join(", ")],
  icon:        [isName,                                             "must be a name"],
  sprite:      [isName,                                             "must be a name"],
  spawnChance: [(v) => isNum(v) && v >= 0,                          "must be a number >= 0"],
  price:       [(v) => isInt(v) && v >= 0,                          "must be an integer >= 0"],
});

// every row has these; its effect adds the rest (price is never required)
const COMMON = Object.freeze(["effect", "icon", "sprite", "spawnChance"]);
const NEEDS = Object.freeze({
  bombs:  ["count", "max"],
  shield: ["hp", "duration", "blocks"],
  speed:  ["speed", "duration"],
  dash:   ["speed", "duration"],
  jump:   [],
  life:   ["hp"],
});

const own = Object.prototype.hasOwnProperty;
const isNode = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const fail = (at, why) => { throw new Error("artifacts: " + at + " " + why); };

// the first broken rule of the row `name`, thrown
function checkRow(name, row) {
  if (!isNode(row)) fail(name, "must be an object");
  const [okEffect, whyEffect] = FIELDS.effect;
  if (!okEffect(row.effect)) fail(name + ".effect", whyEffect);
  const odd = Object.keys(row).find((f) => !own.call(FIELDS, f));
  if (odd !== undefined) fail(name + "." + odd, "is not a known field");
  const missing = [...COMMON, ...NEEDS[row.effect]].find((f) => !own.call(row, f));
  if (missing !== undefined) fail(name + "." + missing, "is missing (effect " + row.effect + ")");
  for (const f of Object.keys(row)) {
    const [ok, why] = FIELDS[f];
    if (!ok(row[f], row)) fail(name + "." + f, why);
  }
}

// a frozen copy of a checked row, with durTicks when it has a duration
const TIMED = {
  true:  (row) => ({ durTicks: CONV.secTicks(row.duration) }),
  false: () => ({}),
};
const rowOf = (row) => Object.freeze({
  ...row,
  ...(Array.isArray(row.blocks) ? { blocks: Object.freeze([...row.blocks]) } : {}),
  ...TIMED[own.call(row, "duration")](row),
});

export function loadCatalog(json) {
  if (!isNode(json)) fail("file", "must be an object");
  const lost = SECTIONS.find((s) => !isNode(json[s]));
  if (lost !== undefined) fail(lost, "must be an object");
  if (!isNode(json.types)) fail("types", "must be an object");
  const names = Object.keys(json.types).sort();
  names.forEach((n) => checkRow(n, json.types[n]));
  const types = Object.freeze(Object.fromEntries(names.map((n) => [n, rowOf(json.types[n])])));
  return Object.freeze({
    ...Object.fromEntries(SECTIONS.map((s) => [s, Object.freeze({ ...json[s] })])),
    types,
    names: Object.freeze(names),
    sum: sumOf(types) >>> 0,
  });
}

export const CATALOG = loadCatalog(ART);

// the artifacts rules' own version, joined with the catalog's sum
const RULES_VERSION = 1;
export const versionFor = (cat) => RULES_VERSION + ":" + cat.sum.toString(16);

export function pickType(cat, rnd) {
  const total = cat.names.reduce((s, n) => s + cat.types[n].spawnChance, 0);
  if (total <= 0) return null;
  let left = rnd() * total;
  for (const n of cat.names) {
    left -= cat.types[n].spawnChance;
    if (left < 0) return n;
  }
  // rnd() near 1 and float rounding: the last name with a weight
  return cat.names.filter((n) => cat.types[n].spawnChance > 0).at(-1);
}
