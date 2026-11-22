// loader-checks.js — the loader's checks and argument kinds (loader.js says
// what a layer and an argument may be): sectionOf, the argument kinds
// (ARG / IS_KIND / argValue), the CHECKS table with the row rules of the
// seats / visibility / lobby / passage layers, the states check (conditions,
// cycles) and check(kind, what, ctx). Pure; loader.js imports it.
"use strict";

import { DEFAULT, own } from "./util.js";
import { condition } from "./states.js";
import { FIELDS } from "./timers.js";
import { MESSAGES } from "./goals.js";
import { SEAT_KINDS, SEAT_OBJ } from "./seats.js";
import { PLACES, VIS_OBJ } from "./visibility.js";
import { LOBBY_OBJ, LOBBY_PROPS } from "./lobby.js";
import { ACTORS, CELLS } from "../cells.js";
import MAPS from "../../config/maps.json" with { type: "json" };

export const NOTE = "//";
const CALL_SHAPE = "call must be [method, ...args]";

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

export { argValue, check, checkStates };
