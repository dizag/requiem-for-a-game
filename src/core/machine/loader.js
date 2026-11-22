// loader.js — merges layer tables from their sources and checks them once.
//
// sources: [{id, layers}], base first, then plugins; layers merge by key and
// a leaf given twice is an error. Every leaf is a list of calls
// `[method, ...args]` (a single call `[method, ...args]` is accepted and
// becomes a list of one): the method must be registered and every argument must
// be a config path with a number in `numbers` (path -> internal integer, the
// ‰/ms/ticks value numbers.js converted at load; see numbersAt), or the path
// of a config section whose leaves are such numbers: it becomes the frozen
// object {rest of path: integer} (e.g. "hero.speed.progress" ->
// {every, by, min}; Task 5's step method), or a subject name of the
// interaction layer ("a" or "b", kept as is: killHero's victim, Task 6),
// a field name of timers.js FIELDS ("pow", "rest", "frt": the field a timer
// counts down or raises, kept as is, Task 9) or the name of a registered
// method (kept as is: the method `every` runs, Task 9) or a text key of
// goals.js MESSAGES (kept as is: the key win/over write, Task 11) or a seat
// event kind of seats.js SEAT_KINDS (kept as is: siegeSeat's kind, Task 12);
// or a pickup kind of src/config/maps.json pickups (kept as is: placePickup's
// kind, maps are data);
// a JSON boolean is a flag (kept as is: setAlive/setMoving, Task 12). An argument must be
// exactly one of these kinds (none or two: an error), so no kind wins by
// the order they are tried in.
// A layer may carry the top-level key "//": a note (the timers layer's
// phase order). It is hashed with the tables but never resolved or read.
// The result
// holds the same tables with the paths replaced by those integers, plus a
// hash of the merged tables (state machine Task 17): their canonical JSON
// (hash.js canon: object keys sorted, so the order layers, objects and
// properties were written in does not count; the calls in a leaf keep their
// order, it is the order they run in) and, for every layer read by walk
// (any kind but states and event), its state keys in order, because that
// order is the order their methods run in (lookup.js walk). The states
// layer is read by name and interaction by match, so their key order is no
// part of the table.
//
// Layer kinds (how the top-level keys of a layer are read):
//   states  — the state definitions: {state: [condition, ...]} (states.js);
//             a condition "x" or "!x" names a state of this layer or a check
//             in registry.checks, never both; states may not form a cycle;
//   event   — keyed by event name (interaction);
//   state   — keyed by state name: "default" or a key of the states layer;
//   seats   — a state layer whose rows are only hero[kind], kind a seat
//             kind (Task 12; anything else is an error, SEAT_ROW_ODD);
//   visibility — a state layer whose rows are only ghost[place], place one
//             of visibility.js PLACES (Task 14; anything else is an error,
//             VIS_ROW_ODD);
//   lobby   — a state layer whose rows are only room[prop], prop one of
//             lobby.js LOBBY_PROPS (Task 15; anything else is an error,
//             LOBBY_ROW_ODD);
//   passage — a layer whose only state is default and whose rows are only
//             hero|ghost[terrain], terrain a key of cells.json terrain
//             (cells-as-data Task 2; anything else is an error,
//             PASSAGE_ROW_ODD).
"use strict";

// The checks and argument kinds are in loader-checks.js; this file merges,
// resolves and hashes.
import { NUMBERS, DEFAULTS } from "../../config/numbers.js";
import { fnv1a, canon } from "../hash.js";
import { DEFAULT, own, isNode } from "./util.js";
import { NOTE, argValue, check, checkStates } from "./loader-checks.js";

const STATES = "states";

// {config path: internal value} from flat world numbers (DEFAULTS or a merge).
export function numbersAt(flat = DEFAULTS) {
  return Object.fromEntries(Object.entries(NUMBERS).map(([k, e]) => [e.at, flat[k]]));
}

// Merge `src` into `dst`; a leaf (or a leaf against a node) twice is an error.
const MERGE = {
  add:    (dst, src, k) => { dst[k] = structuredClone(src[k]); },
  deeper: (dst, src, k, where) => mergeInto(dst[k], src[k], where + "." + k),
  dup:    (dst, src, k, where) => { throw new Error("layer " + where + ": duplicate " + k); },
};
const mergeKind = (dst, src, k) =>
  !own.call(dst, k) ? "add" : isNode(dst[k]) && isNode(src[k]) ? "deeper" : "dup";

function mergeInto(dst, src, where) {
  for (const k of Object.keys(src)) MERGE[mergeKind(dst, src, k)](dst, src, k, where);
  return dst;
}

function merge(sources) {
  const all = {};
  for (const { id, layers } of sources) {
    for (const l of Object.keys(layers)) {
      all[l] = all[l] ?? {};
      mergeInto(all[l], layers[l], id + ":" + l);
    }
  }
  return all;
}

// Every leaf (a list of calls) checked and resolved; nodes copied by key.
function resolve(node, ctx) {
  if (!isNode(node)) return resolveLeaf(node, ctx);
  return Object.fromEntries(Object.keys(node).map((k) => [k, resolve(node[k], ctx)]));
}

// A leaf whose first element is a method name is one call.
const asCalls = (leaf) => (typeof leaf[0] === "string" ? [leaf] : leaf);

function resolveLeaf(leaf, ctx) {
  check("call", leaf, ctx);
  return asCalls(leaf).map((call) => resolveCall(call, ctx));
}

function resolveCall(call, ctx) {
  check("call", call, ctx);
  const [method, ...args] = call;
  check("method", method, ctx);
  args.forEach((a) => check("number", a, ctx));
  return [method, ...args.map((a) => argValue(a, ctx))];
}

const KIND = { [STATES]: "states", interaction: "event", seats: "seats", visibility: "visibility", lobby: "lobby", passage: "passage" };
const BY_KIND = {
  states: (table, ctx) => checkStates(table, ctx),
  event:  (table, ctx) => resolve(table, ctx),
  state:  (table, ctx) => {
    Object.keys(table).forEach((s) => check("state", s, ctx));
    return resolve(table, ctx);
  },
  seats:  (table, ctx) => {
    Object.entries(table).forEach((entry) => check("seatRow", entry, ctx));
    return BY_KIND.state(table, ctx);
  },
  visibility: (table, ctx) => {
    Object.entries(table).forEach((entry) => check("visRow", entry, ctx));
    return BY_KIND.state(table, ctx);
  },
  lobby: (table, ctx) => {
    Object.entries(table).forEach((entry) => check("lobbyRow", entry, ctx));
    return BY_KIND.state(table, ctx);
  },
  passage: (table, ctx) => {
    Object.entries(table).forEach((entry) => check("passageRow", entry, ctx));
    return BY_KIND.state(table, ctx);
  },
};

// The layer without its note (the "//" key).
const body = (table) => Object.fromEntries(Object.entries(table).filter(([k]) => k !== NOTE));

// Layer kinds whose top-level key order is no part of the table (read by
// name, not walked).
const UNORDERED = new Set(["states", "event"]);

// {layer: its state keys in order} for the walked layers.
const walkOrder = (merged) => Object.fromEntries(Object.keys(merged)
  .filter((layer) => !UNORDERED.has(KIND[layer] ?? "state"))
  .map((layer) => [layer, Object.keys(body(merged[layer]))]));

const tablesHash = (merged) => fnv1a(canon(merged) + "|" + canon(walkOrder(merged)));

export function loadLayers(sources, numbers, registry) {
  const merged = merge(sources);
  const states = new Set([DEFAULT, ...Object.keys(merged[STATES] ?? {})]);
  const layers = Object.fromEntries(Object.keys(merged).map((layer) =>
    [layer, BY_KIND[KIND[layer] ?? "state"](body(merged[layer]), { layer, numbers, registry, states })]));
  return { layers, hash: tablesHash(merged) };
}
