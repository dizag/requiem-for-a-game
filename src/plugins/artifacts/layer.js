// layer.js — the artifacts layer (artifacts spec 2026-11-22 §6.2, plan
// Task 5): the world state of the backpacks, the floor and the bombs.
//
// w.layerState.artifacts = {
//   pack:  {[heroId]: Slot[]}   pack.js slots {type, count, left, hp, on}
//          (`on` a boolean; a snapshot written before it has none: off);
//   sel:   {[heroId]: int}      the selected slot (a missing entry = 0);
//   dash:  {[heroId]: ticks}    a running dash;
//   floor: [{key, type, count, left, hp, bait?}]  piles on the map (no `on`: a
//          picked-up pile starts off; bait:1 the maze's bait, bait.js);
//   bombs: [{id, key, fuse, by}], flames: [{id, key, left, by}]  the bombs
//          plugin's shapes plus the bomb's id (a flame keeps the id of the
//          bomb whose fire it is);
//   hit:   {[bombId]: heroId[]}  the heroes a bomb already hurt;
//   nextBomb: int               the next bomb's id (a running counter);
//   told:  {[heroId]: uint32}   Task 9: the mark of the pack and hp last
//          told to the relay (relay-cmds.js markOf; no entry = an empty
//          pack and HERO_HP) }
// Serialized, checked and restored; its checksum enters wireHash. A floor
// pile's key is a cell key (keyOf: a non-negative integer).
// The world sees the floor as a pickup set (Task 8): w.artFloor (maps.json
// pickups / pickupSets "artifact"), {has(key), add(key)} over the floor list
// (floorSet). spawn.js placePickup adds the bare key {key}; floor.js
// spawnArtifact completes that pile in the same call (type, count, left, hp).
//
// Helpers: artOf(w) (null without the layer), packOf(w, h) (creates the
// entry), selOf(w, h) (the selected slot, sel clamped; null for an empty
// pack), setPack(w, h, slots, hp?) (a copy of the slots; hp when given),
// copySlot(s) (a pack slot's copy, `on` a boolean).
// Pure: no DOM, no Math.random, no time.
"use strict";

import { sumOf } from "../../core/hash.js";
import { CATALOG } from "./catalog.js";
import { clampSel } from "./pack.js";

const empty = () => ({ pack: {}, sel: {}, dash: {}, floor: [], bombs: [], flames: [], hit: {}, nextBomb: 0,
                       told: {} });

const isInt = Number.isInteger;
const isCount = v => isInt(v) && v >= 0;
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const own = Object.prototype.hasOwnProperty;
const isNullOr = v => v === null || isCount(v);
const isId = id => isCount(Number(id));
const byId = (o, ok) => isObj(o) && Object.entries(o).every(([id, v]) => isId(id) && ok(v));
const listOf = (v, ok) => Array.isArray(v) && v.every(e => isObj(e) && ok(e));
// one slot or pile: a catalog type, at least one piece, left/hp a count or null
const isSlot = s => typeof s.type === "string" && own.call(CATALOG.types, s.type)
  && isInt(s.count) && s.count > 0 && isNullOr(s.left) && isNullOr(s.hp);
// a pack slot: also `on` a boolean or missing (an older snapshot: off)
const isPackSlot = s => isSlot(s) && (s.on === undefined || typeof s.on === "boolean");

// the snapshot's shape: every check must hold (all of them, no order)
const VALID = Object.freeze([
  d => isObj(d),
  d => byId(d.pack, p => listOf(p, isPackSlot)),
  d => byId(d.sel, isCount),
  d => byId(d.dash, isCount),
  d => listOf(d.floor, f => isCount(f.key) && isSlot(f) && (f.bait === undefined || f.bait === 1)),
  d => listOf(d.bombs, b => isCount(b.id) && isInt(b.key) && isCount(b.fuse) && isInt(b.by)),
  d => listOf(d.flames, f => isCount(f.id) && isInt(f.key) && isCount(f.left) && isInt(f.by)),
  d => byId(d.hit, l => Array.isArray(l) && l.every(isInt)),
  d => isCount(d.nextBomb),
  d => byId(d.told, isCount),
]);
// by "the snapshot is valid"
const CHECKED = {
  true:  () => undefined,
  false: () => { throw new Error("restore: невалиден пласт artifacts"); },
};

// a pack slot (`on` false unless it is true) and a floor pile (no `on`)
const copySlot = s => ({ type: s.type, count: s.count, left: s.left, hp: s.hp, on: s.on === true });
// `bait` (ghost-command Task 2) is kept only when 1: a plain pile hashes as before
const BAIT_KEY = { true: () => ({ bait: 1 }), false: () => ({}) };
const copyPile = f => ({ key: f.key, type: f.type, count: f.count, left: f.left, hp: f.hp,
                         ...BAIT_KEY[f.bait === 1]() });
const mapById = (o, fn) => Object.fromEntries(Object.entries(o).map(([id, v]) => [id, fn(v)]));
// a deep copy of the state (serialize and restore share it)
const copy = s => ({
  pack: mapById(s.pack, p => p.map(copySlot)),
  sel: { ...s.sel },
  dash: { ...s.dash },
  floor: s.floor.map(copyPile),
  bombs: s.bombs.map(b => ({ id: b.id, key: b.key, fuse: b.fuse, by: b.by })),
  flames: s.flames.map(f => ({ id: f.id, key: f.key, left: f.left, by: f.by })),
  hit: mapById(s.hit, l => [...l]),
  nextBomb: s.nextBomb,
  told: { ...s.told },
});

const artOf = w => (w.layerState && w.layerState.artifacts) || null;

// the floor as a pickup set (read live: a restore replaces the state)
const floorSet = w => Object.freeze({
  has: key => artOf(w).floor.some(f => f.key === key),
  add: key => { artOf(w).floor.push({ key }); },
});

const artifactsLayer = {
  id: "artifacts", kind: "LIVE", deps: ["terrain"],
  init(w){
    w.layerState.artifacts = empty();
    Object.defineProperty(w, "artFloor", { value: floorSet(w), configurable: true });
  },
  serialize(w){ return copy(artOf(w)); },
  check(w, d){ CHECKED[VALID.every(ok => ok(d ?? null))](); },
  restore(w, d){ w.layerState.artifacts = copy(d); },
  checksum(w){ return sumOf(copy(artOf(w))); },
};

// the hero's slots; a new hero gets an empty list
function packOf(w, h){
  const s = artOf(w);
  s.pack[h.id] = s.pack[h.id] ?? [];
  return s.pack[h.id];
}
// the selected slot (sel clamped to the pack), null for an empty pack. It
// only reads (no entry is created): a view may call it on one peer alone
// without moving that peer's checksum
const NO_SLOTS = Object.freeze([]);
function selOf(w, h){
  const s = artOf(w);
  const p = s.pack[h.id] ?? NO_SLOTS;
  return p[clampSel(p, s.sel[h.id] ?? 0)] ?? null;
}
// by "hp is given": a kit's hp lands on the hero
const PUT_HP = {
  true:  (h, hp) => { h.hp = hp; },
  false: () => undefined,
};
// the hero's pack becomes a copy of `slots` (sel clamped); hp when given
function setPack(w, h, slots, hp){
  const s = artOf(w);
  s.pack[h.id] = slots.map(copySlot);
  s.sel[h.id] = clampSel(s.pack[h.id], s.sel[h.id] ?? 0);
  PUT_HP[hp !== undefined](h, hp);
}

export { artifactsLayer, artOf, packOf, selOf, setPack, copySlot };
