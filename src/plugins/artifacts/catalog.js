// catalog.js — the artifacts catalog (artifacts spec 2026-11-22 §6.1): the
// rows of src/config/artifacts.json, checked once at load.
//
// loadCatalog(json) -> a frozen {spawn, hero, bomb, view, types: {name: row},
// names}: `names` are the type names sorted (the order pickType walks), and
// every row with a `duration` (seconds) also has `durTicks`. A bad row
// throws Error("artifacts: <type>.<field> <why>"): an unknown effect, a
// field its effect needs that is missing, a field no row may have, or a
// value out of bounds (FIELDS). The sections spawn, hero and bomb are
// bounded by numbers.js (their rows ART_*, HERO_HP*, BOMB_*), not here.
// `view` is for the page only (follow-up 2026-11-22): jumpKeep (seconds,
// > 0, at most VIEW_KEEP_MAX) is how long a jump's view note stays in
// w.artFx, so a page that catches up several ticks at once still draws
// every jump's arc; view.jumpKeepTicks is it in ticks (at least 1). It is
// in no hash (w.artFx is in none), so it is not in the sum either.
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
// cleanPack(cat, pack, hp, hero) -> {pack, hp}: a pack and a hero's hp
// from outside the world (the relay's kit, a stored kit) made fit for it,
// one rule for the page (Task 9, kit) and the relay (Task 10): a slot that
// is not an object, of an unknown type, a second slot of a type, or with a
// count that is not an integer >= 1 is dropped; count is capped at the
// row's max (no max: no cap); left and hp are clamped to 1..the full piece
// (pack.js fresh), full when not an integer >= 1, null when the type has
// none; slot order is kept. hp: an integer clamped to 1..hero.hpMax, else
// hero.hp (hero = {hp, hpMax}, the numbers rows HERO_HP / HERO_HP_MAX).
// A fresh copy; the input is not changed.
//
// Pure: no DOM, no Math.random, no time.
"use strict";

import ART from "../../config/artifacts.json" with { type: "json" };
import { CONV } from "../../config/numbers.js";
import { sumOf } from "../../core/hash.js";
import { fresh } from "./pack.js";

// the base actions a row may name (spec §6.3)
export const EFFECTS_KNOWN = Object.freeze(["bombs", "shield", "speed", "dash", "jump", "life"]);

// the things a shield may block
const BLOCKABLE = Object.freeze(["bomb", "shot"]);

const SECTIONS = Object.freeze(["spawn", "hero", "bomb", "view"]);
// the longest a jump's view note may stay (seconds)
const VIEW_KEEP_MAX = 10;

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
  // Market T1: opt-in flag; only `shop: true` types are shop wares
  shop:        [(v, r) => v === false || (v === true && own.call(r, "shopPrice")),
                                                                    "must be true (with a shopPrice) or false"],
  // the shop's price of ONE piece (price is the market's, for a whole count)
  shopPrice:   [(v) => isInt(v) && v >= 0,                          "must be an integer >= 0"],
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
  const keep = json.view.jumpKeep;
  if (!(isNum(keep) && keep > 0 && keep <= VIEW_KEEP_MAX))
    fail("view.jumpKeep", "must be a number > 0 and at most " + VIEW_KEEP_MAX);
  const names = Object.keys(json.types).sort();
  names.forEach((n) => checkRow(n, json.types[n]));
  const types = Object.freeze(Object.fromEntries(names.map((n) => [n, rowOf(json.types[n])])));
  return Object.freeze({
    ...Object.fromEntries(SECTIONS.map((s) => [s, Object.freeze({ ...json[s] })])),
    view: Object.freeze({ ...json.view, jumpKeepTicks: Math.max(1, CONV.secTicks(keep)) }),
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

const isPiece = (v) => isInt(v) && v >= 1;
const MIN_HP = 1;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
// by "the type has this value" (full is not null): clamped, or null
const PIECE = {
  true:  (v, full) => (isPiece(v) ? Math.min(v, full) : full),
  false: () => null,
};
const pieceOf = (v, full) => PIECE[full !== null](v, full);
// a slot the world may hold: a known type, a count >= 1
const isKnownSlot = (cat, s) => isNode(s) && typeof s.type === "string" &&
  own.call(cat.types, s.type) && isPiece(s.count);
function cleanSlot(cat, s) {
  const row = cat.types[s.type], full = fresh(cat, s.type);
  return { type: s.type, count: own.call(row, "max") ? Math.min(s.count, row.max) : s.count,
           left: pieceOf(s.left, full.left), hp: pieceOf(s.hp, full.hp) };
}
// by "hp is an integer": clamped, or the start value
const HERO_HP = {
  true:  (hp, hero) => clamp(hp, MIN_HP, hero.hpMax),
  false: (hp, hero) => hero.hp,
};

export function cleanPack(cat, pack, hp, hero) {
  const seen = new Set(), out = [];
  for (const s of (Array.isArray(pack) ? pack : [])) {
    if (!isKnownSlot(cat, s) || seen.has(s.type)) continue;
    seen.add(s.type);
    out.push(cleanSlot(cat, s));
  }
  return { pack: out, hp: HERO_HP[isInt(hp)](hp, hero) };
}
