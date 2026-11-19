// methods.js — the registry of methods the layer tables name.
//
// A layer leaf is a list of calls `[method, ...args]`; each method is a small
// pure function found here by name. Contract: fn(acc, env, ...args) -> acc.
// `acc` is what the walk has built so far (undefined before the first call),
// `env` the world and the subject(s), `args` the numbers the loader resolved
// from config paths (or a subject name, "a"/"b"). A new method is a new entry; a name is registered once.
"use strict";

import { PERMILLE } from "../units.js";
import { GHOST_AIM_METHODS } from "./ghost-aim.js";
import { SPAWN_METHODS } from "./spawn.js";
import { GOAL_METHODS } from "./goals.js";
import { SEAT_METHODS } from "./seats.js";
import { LIFECYCLE_METHODS } from "./lifecycle.js";
import { VISIBILITY_METHODS } from "./visibility.js";
import { LOBBY_METHODS } from "./lobby.js";
import { INTENT_METHODS } from "./intent.js";
import { timerMethods } from "./timers.js";
import { mergeUnique } from "./util.js";

export function createMethods() {
  const fns = new Map();
  return Object.freeze({
    register(name, fn) {
      if (fns.has(name)) throw new Error("method " + name + " registered twice");
      fns.set(name, fn);
    },
    has: (name) => fns.has(name),
    get: (name) => fns.get(name),
  });
}

// The speed layer's methods (state machine Task 5). The value is
// {pace, k}: pace in ms per cell (smaller = faster), k a ‰ factor on it.
//   set(pace)       the subject's base pace, k = PERMILLE (the whole);
//   step(section)   pace -= floor(progress / every) * by, never below min,
//                   where section = {every, by, min} (a config section the
//                   loader resolved) and progress = dots eaten (dots0 - left);
//   mul(f)          k = k * f / PERMILLE, truncated (‰ * ‰ stays ‰).
const progress = (w) => w.dots0 - w.dots.size;

const BASE = {
  set:  (acc, env, pace) => ({ pace, k: PERMILLE }),
  step: (acc, env, { every, by, min }) =>
    ({ ...acc, pace: Math.max(min, acc.pace - ((progress(env.world) / every) | 0) * by) }),
  mul:  (acc, env, f) => ({ ...acc, k: (acc.k * f / PERMILLE) | 0 }),
};

// The interaction layer's methods (state machine Task 6; the old decision
// table's actions, moved verbatim). env = {world, event, a, b, ctx}; ctx.subj
// {a, b} holds the two objects, ctx.key the cell (enterCell), ctx.out the
// collision pass collector {victims, repelled, cool, block}: a collision only
// queues, killCheck applies the queue after the pass (sim.js). Each returns
// acc unchanged: the effect is on the world or the collector.
//   eatDot(score)            the dot at ctx.key, if still there: + score;
//   eatEnergizer(pow, score) the energizer at ctx.key, if still there: the
//                            hero's power window = pow ms, + score;
//   killHero(on)             queue subject `on` ("a": a ghost kills the hero;
//                            "b": hero a eats hero b) once, with the death
//                            marker deadTo (not simulation state, see sim.js);
//   eatGhost(score)          queue ghost b to be sent home once, + score to a;
//   block                    the pair is a wall (heroWall/ghostWall read it);
//   pass                     nothing happens (the pair just passes); it is
//                            the movement layer's "pass" answer too (below);
//   startCool                conquest: the death fails the attempt;
//   enterMaze                not built yet (a seam: no layout has a portal).
// the death marker deadTo: a language key for the View, never text
// (by.ghost; by.heroPowered with n the killer's seat number from 1)
const BY = {
  a: () => ({ key: "by.ghost" }),
  b: (ctx) => ({ key: "by.heroPowered", n: ctx.subj.a.id + 1 }),
};

const INTERACTION = {
  eatDot: (acc, { world, ctx }, score) => {
    if (world.dots.delete(ctx.key)) ctx.subj.a.score += score;
    return acc;
  },
  eatEnergizer: (acc, { world, ctx }, pow, score) => {
    if (world.energ.delete(ctx.key)) { ctx.subj.a.pow = pow; ctx.subj.a.score += score; }
    return acc;
  },
  killHero: (acc, { ctx }, on) => {
    const h = ctx.subj[on], v = ctx.out.victims;
    if (!v.some((q) => q.h === h)) v.push({ h, by: BY[on](ctx) });
    return acc;
  },
  eatGhost: (acc, { ctx }, score) => {
    const r = ctx.out.repelled;
    if (r.indexOf(ctx.subj.b) < 0) { r.push(ctx.subj.b); ctx.subj.a.score += score; }
    return acc;
  },
  block: (acc, { ctx }) => { ctx.out.block = true; return acc; },
  pass: () => MOVE.pass,
  startCool: (acc, { ctx }) => { ctx.out.cool = true; return acc; },
  enterMaze: () => { throw new Error("enterMaze: not built in B0"); },
};

// The ghostBehavior layer's methods (state machine Task 8) are in
// ghost-aim.js: orderTarget, templateTarget, walkTarget, fleeFrom,
// chaseNearest, randomPick, pickWithDelay.
// The movement layer's methods (state machine Task 7): the answer to a
// blocked step (move.js ON_BLOCK). Each sets the answer, so a later row of
// the walk (an active state after "default") replaces an earlier one:
//   stop     the body stops (a hero);
//   reverse  the body turns back (a ghost);
//   pass     the step goes on (also interaction's no-op, whose value fire
//            ignores).
const MOVE = Object.freeze({ stop: "stop", reverse: "reverse", pass: "pass" });
const MOVEMENT = {
  stop:    () => MOVE.stop,
  reverse: () => MOVE.reverse,
};

// The passage layer's methods (cells-as-data Task 2): whether an actor may
// enter a terrain kind. Each sets the answer, takes no arguments:
//   open  yes;
//   shut  no.
const PASSAGE = {
  open: () => true,
  shut: () => false,
};

// The timers layer's methods (state machine Task 9) are in timers.js:
// countdown, wait, reviveAfter, raise, lower, scatter, every, spawnEnergizer,
// startOver (every runs another method of this registry by name).
// The goals layer's (Task 11) are in goals.js: win, over, cool, conquered.
// The seats layer's (Task 12) are in seats.js: setAlive, setMoving.
// The lifecycle layer's (Task 13) are in lifecycle.js: turnByWant,
// stopAtWall, resume, deadTo, takeStart, resetAttempt, asWon, enterOwned,
// applyCmd.
// The visibility layer's (Task 14) are in visibility.js: show, hide.
// The lobby layer's (Task 15) are in lobby.js: asRoomNone, asRoomDone,
// asRoomLive.
export function registerBaseMethods(methods) {
  Object.entries(mergeUnique("method", BASE, INTERACTION, MOVEMENT, PASSAGE, GHOST_AIM_METHODS, SPAWN_METHODS, GOAL_METHODS, SEAT_METHODS, LIFECYCLE_METHODS, VISIBILITY_METHODS, LOBBY_METHODS, INTENT_METHODS, timerMethods(methods))).forEach(([name, fn]) => methods.register(name, fn));
}
