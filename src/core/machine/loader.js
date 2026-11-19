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

import { NUMBERS, DEFAULTS } from "../../config/numbers.js";
import { fnv1a, canon } from "../hash.js";
import { DEFAULT, own, isNode } from "./util.js";
import { condition } from "./states.js";
import { FIELDS } from "./timers.js";
import { MESSAGES } from "./goals.js";
import { SEAT_KINDS, SEAT_OBJ } from "./seats.js";
import { PLACES, VIS_OBJ } from "./visibility.js";
import { LOBBY_OBJ, LOBBY_PROPS } from "./lobby.js";
import { ACTORS, CELLS } from "../cells.js";
import MAPS from "../../config/maps.json" with { type: "json" };

const STATES = "states";
const NOTE = "//";
const CALL_SHAPE = "call must be [method, ...args]";

// {config path: internal value} from flat world numbers (DEFAULTS or a merge).
export function numbersAt(flat = DEFAULTS) {
  return Object.fromEntries(Object.entries(NUMBERS).map(([k, e]) => [e.at, flat[k]]));
}

// The [rest, value] number leaves under the config section `path` (none: []).
const sectionOf = (path, ctx) => Object.keys(ctx.numbers)
  .filter((p) => p.startsWith(path + "."))
  .map((p) => [p.slice(path.length + 1), ctx.numbers[p]]);

// The subject names an interaction call may take as an argument.
const SUBJECTS = Object.freeze(["a", "b"]);

// An argument by kind: a subject, field, method name, text key, seat kind or
// flag as is, the number at the path, or the section's leaves. IS_KIND says which kinds an argument
// is; it must be exactly one (CHECKS.number).
const ARG = {
  subject: (a) => a,
  field:   (a) => a,
  method:  (a) => a,
  message: (a) => a,
  seat:    (a) => a,
  flag:    (a) => a,
  pickup:  (a) => a,
  number:  (path, ctx) => ctx.numbers[path],
  section: (path, ctx) => Object.freeze(Object.fromEntries(sectionOf(path, ctx))),
};
const IS_KIND = {
  subject: (a) => SUBJECTS.includes(a),
  field:   (a) => FIELDS.includes(a),
  method:  (a, ctx) => ctx.registry.methods.has(a),
  message: (a) => MESSAGES.includes(a),
  seat:    (a) => SEAT_KINDS.includes(a),
  pickup:  (a) => own.call(MAPS.pickups, a),
  number:  (a, ctx) => own.call(ctx.numbers, a),
  section: (a, ctx) => sectionOf(a, ctx).length > 0,
};
// the kinds an argument may be, by its JSON type (a boolean is only a flag)
const KINDS_OF = {
  string:  (a, ctx) => Object.keys(IS_KIND).filter((k) => IS_KIND[k](a, ctx)),
  boolean: () => ["flag"],
};
const kindsOf = (a, ctx) => (KINDS_OF[typeof a] ?? (() => []))(a, ctx);
const argValue = (a, ctx) => ARG[kindsOf(a, ctx)[0]](a, ctx);
const ARG_WHY = {
  // none of the kinds: a number path, a pickup kind, a method ... (review
  // M5: the message named only "number", also for an unknown pickup)
  0: (a) => "unknown argument " + a + ": not a number path, pickup kind or other argument name",
  1: () => null,
};

// Each check: (what, ctx) -> why|null.
const CHECKS = {
  call:   (call) => (Array.isArray(call) ? null : CALL_SHAPE),
  method: (name, ctx) => (ctx.registry.methods.has(name) ? null : "unknown method " + name),
  state:  (name, ctx) => (ctx.states.has(name) ? null : "unknown state " + name),
  number: (a, ctx) => {
    const kinds = kindsOf(a, ctx);
    return (ARG_WHY[kinds.length] ?? (() => "argument " + a + " is " + kinds.join(" and ")))(a);
  },
  row:    ([state, row]) => (Array.isArray(row) && row.every((c) => typeof c === "string")
    ? null : state + " must be a list of condition names"),
  cond:   (name, ctx) => NAME_WHY[own.call(ctx.rows, name) + "/" + ctx.registry.checks.has(name)](name),
  // a seats row (Task 12): only hero, only by a seat kind (SEAT_ROW_ODD)
  seatRow: (entry) => SEAT_ROW_ODD.flatMap((odd) => odd(entry))[0] ?? null,
  // a visibility row (Task 14): only ghost, only by a place (VIS_ROW_ODD)
  visRow: (entry) => VIS_ROW_ODD.flatMap((odd) => odd(entry))[0] ?? null,
  // a lobby row (Task 15): only room, only by mine (LOBBY_ROW_ODD)
  lobbyRow: (entry) => LOBBY_ROW_ODD.flatMap((odd) => odd(entry))[0] ?? null,
  // a passage row (cells-as-data Task 2): only default, only an actor, only
  // by a terrain kind (PASSAGE_ROW_ODD)
  passageRow: (entry) => PASSAGE_ROW_ODD.flatMap((odd) => odd(entry))[0] ?? null,
  cycle:  (rows) => {
    const done = new Set();
    const found = Object.keys(rows).reduce((f, s) => f ?? cycleFrom(rows, s, [], done), null);
    return found === null ? null : "cycle " + found.join(" -> ");
  },
};

// What is odd in a row [state, row] of a layer with one object `obj` keyed
// by `keys` (named `what` in the message): another object, another key.
const rowOdd = (obj, keys, what) => [
  ([state, row]) => Object.keys(row).filter((o) => o !== obj)
    .map((o) => state + " has " + o + ", not " + obj),
  ([state, row]) => Object.keys(row[obj] ?? {}).filter((k) => !keys.includes(k))
    .map((k) => state + " has " + k + ", not " + what),
];
// A seats row: only hero by a seat kind (Task 12: so a seats row is only
// ever a rule for one seat event, never data a check would run).
const SEAT_ROW_ODD = rowOdd(SEAT_OBJ, SEAT_KINDS, "a seat kind");
// A visibility row: only ghost by a place (Task 14).
const VIS_ROW_ODD = rowOdd(VIS_OBJ, PLACES, "a place");
// A lobby row: only room by mine (Task 15).
const LOBBY_ROW_ODD = rowOdd(LOBBY_OBJ, LOBBY_PROPS, "a lobby room");

// A passage row: only the default state, only hero or ghost (cells.js
// ACTORS), each only by a terrain kind of cells.json (cells-as-data Task 2:
// who may enter is the same in every state, so the grid is built once).
const TERRAIN_KINDS = Object.keys(CELLS.terrain).filter((k) => k !== NOTE);
const PASSAGE_ROW_ODD = [
  ([state]) => (state === DEFAULT ? [] : [state + " is not " + DEFAULT + " (passage has one state)"]),
  ([state, row]) => Object.keys(row).filter((o) => !ACTORS.includes(o))
    .map((o) => state + " has " + o + ", not " + ACTORS.join(" or ")),
  ([state, row]) => ACTORS.flatMap((o) => Object.keys(row[o] ?? {})
    .filter((k) => !TERRAIN_KINDS.includes(k))
    .map((k) => state + "." + o + " has " + k + ", not a terrain kind")),
];

// A condition name by "is a state/is a check".
const NAME_WHY = {
  "false/false": (name) => "unknown check " + name + " (no state or check of that name)",
  "false/true":  () => null,
  "true/false":  () => null,
  "true/true":   (name) => name + " is both a state and a check",
};

// The states a state's row names (its edges), and the first cycle from `s`.
const stateDeps = (rows, s) => rows[s].map((c) => condition(c).name).filter((n) => own.call(rows, n));

function cycleFrom(rows, s, path, done) {
  const at = path.indexOf(s);
  if (at >= 0) return [...path.slice(at), s];
  if (done.has(s)) return null;
  const found = stateDeps(rows, s).reduce((f, d) => f ?? cycleFrom(rows, d, [...path, s], done), null);
  done.add(s);
  return found;
}

function checkStates(rows, ctx) {
  const vet = { ...ctx, rows };
  Object.entries(rows).forEach((entry) => check("row", entry, vet));
  Object.values(rows).flat().forEach((c) => check("cond", condition(c).name, vet));
  check("cycle", rows, vet);
  return rows;
}

function check(kind, what, ctx) {
  const why = CHECKS[kind](what, ctx);
  if (why !== null) throw new Error("layer " + ctx.layer + ": " + why);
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
