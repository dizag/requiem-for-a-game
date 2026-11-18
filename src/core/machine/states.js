// states.js — the states layer: which states an object is in right now.
//
// A row of the layer is a state: a list of condition names, all must hold.
// "!x" holds when x does not. A name is either another state of the same
// layer (derived the same way, once per derive call) or a check: a pure
// function (world, obj) -> bool that only reads today's fields. States are
// never stored: they are derived on every read, so the world, its snapshot,
// the net and the checksums stay exactly as they are. The loader vets the
// layer once (loader.js: unknown name, a name that is both, a cycle).
//
// Base checks: the core's own fields, read with today's truthiness; the
// ghost's aim checks (hasOrder, tplAims, heroNear ...) are in ghost-aim.js,
// the timers' (restLeft, frightHeld, anyPowered, coolDue) in timers.js,
// the goals' (dotsGone, goalsMet, noneAlive, anyDone, attemptFails) in goals.js,
// the seats' (seatClaimed) in seats.js, the lifecycle's (moving, centred,
// wantTurn, wantFree, headFree, aheadFree, ownedOpt, cmdKnown, cmdRights)
// in lifecycle.js, the visibility's (viewerOwns, tagStealth) in
// visibility.js, the lobby's (lobbyHasMine, lobbyRoomOpen) in lobby.js.
// Plugins register the ones that need their code: tplHunt (ghost-hunt),
// rushNear (ghost-mods).
"use strict";

import { own, mergeUnique, cellKey, shieldOn } from "./util.js";
import { GHOST_AIM_CHECKS } from "./ghost-aim.js";
import { TIMER_CHECKS } from "./timers.js";
import { SPAWN_CHECKS } from "./spawn.js";
import { GOAL_CHECKS } from "./goals.js";
import { SEAT_CHECKS } from "./seats.js";
import { LIFECYCLE_CHECKS } from "./lifecycle.js";
import { VISIBILITY_CHECKS } from "./visibility.js";
import { LOBBY_CHECKS } from "./lobby.js";

const NOT = "!";

// "!x" -> {name: "x", want: false}; "x" -> {name: "x", want: true}
export const condition = (cond) =>
  (cond.startsWith(NOT) ? { name: cond.slice(NOT.length), want: false } : { name: cond, want: true });

export function createChecks() {
  const fns = new Map();
  return Object.freeze({
    register(name, fn) {
      if (fns.has(name)) throw new Error("check " + name + " registered twice");
      fns.set(name, fn);
    },
    has: (name) => fns.has(name),
    get: (name) => fns.get(name),
  });
}

// The active states of `obj`, in the layer's key order (that order is the
// order their rows run in, see lookup.walk). `names` limits the answer to
// those keys (a layer's keys: machine.value asks only for the states its
// layer has rows for); a state they need is derived on the way, once, and a
// state nobody asks for is never derived, so its checks never run. A name
// that is not a state (e.g. "default") is skipped.
export function deriveStates(layer, checks, world, obj, names) {
  const rows = layer ?? {};
  const memo = new Map();
  const holds = (cond) => {
    const { name, want } = condition(cond);
    const value = own.call(rows, name) ? state(name) : checks.get(name)(world, obj) === true;
    return value === want;
  };
  const state = (name) => {
    if (!memo.has(name)) memo.set(name, rows[name].every(holds));
    return memo.get(name);
  };
  const asked = names === undefined ? Object.keys(rows) : names.filter((n) => own.call(rows, n));
  return asked.filter(state);
}


const BASE = {
  worldFright:  (w) => !!w.frt,
  cellHasDot:   (w, o) => w.dots.has(cellKey(o)),
  eaten:        (w, o) => !!o.eaten,
  alive:        (w, o) => !!o.alive,
  // a hero out of play (alive false); a ghost has no `alive`, so never dead
  heroDead:     (w, o) => o.alive === false,
  heroPow:      (w, o) => o.pow > 0,
  ownedMode:    (w) => w.mode === "owned",
  // this maze is conquered (the state conqueredOwn: the old guard
  // heroConqueredOwn, read with rel "own" on the portal row)
  conquered:    (w) => w.conquered === true,
  // the siege entry shield of a hero (the states shielded / unshielded,
  // read by sim.js shieldOf: the key shield "on" / "off")
  shieldOn,
  modeConquest: (w) => w.mode === "conquest",
  // the world's dotSlow knob (createWorld opts, default on): a ghost on a dot
  // cell is slowed only while it is on (state machine Task 5, the onDot row)
  dotSlow:      (w) => !(w.opts && w.opts.dotSlow === false),
  // the interaction keys' sides and power (final review: the states
  // sideNone / sideOwn / sideForeign and graced / drained)
  modeClassic:  (w) => w.mode === "classic",
  // a hero is the maze owner's seat
  heroOwns:     (w, h) => h.id === w.ownerSeat,
  // owned's same-tick grace: the hero had pow at this tick's start
  // (w.powHeld, read only; sim.js fills it before the substeps). A world
  // without it (a bare test world) knows no grace.
  powHeld:      (w, h) => w.powHeld?.(h.id) === true,
};

export function registerBaseChecks(checks) {
  Object.entries(mergeUnique("check", BASE, GHOST_AIM_CHECKS, TIMER_CHECKS, SPAWN_CHECKS, GOAL_CHECKS, SEAT_CHECKS, LIFECYCLE_CHECKS, VISIBILITY_CHECKS, LOBBY_CHECKS)).forEach(([name, fn]) => checks.register(name, fn));
}
