// goals.js — the goals layer's methods and checks (state machine Task 11).
//
// goals[state].world[check] (src/config/layers/goals.json):
//   world.dots     the hero at a cell center, after eating (sim.js
//                  heroAtCenter): the run is won when every dot is gone;
//   world.death    after the collision pass's deaths (sim.js resolveEnd),
//                  subject {cool}: the pass's startCool flag;
//   world.pending  the plugins' goals still open (their rows, summed; none =
//                  no row): towers counts its untaken towers.
// The outcomes are exclusive states (states.json), never tried by list order.
// Each method follows the machine's contract fn(acc, env, ...args) -> acc,
// env = {world, subject}; the text is a key (the lang files hold the text):
//   win(key)    the run is won: w.state "win", w.msg key;
//   over(key)   the run is over: w.state "over", w.msg key;
//   cool()      conquest: the attempt failed, the world waits coolTicks and
//               resets (timers' coolOver);
//   conquered() the conquest win: w.conquered and the net outcome
//               {k: "conquered"} (net §6.5).
// win, over and cool answer GOAL.end: heroAtCenter stops there (no turn).
// A key argument is one of MESSAGES (the loader vets it, loader.js).
"use strict";

// the answer of a row that ended the run
export const GOAL = Object.freeze({ end: "end" });

// the text keys a goals row may name (each one in src/lang/en.js)
export const MESSAGES = Object.freeze(["classic.allDots", "conquest.won",
  "classic.exitWon", "classic.allCaught"]);
const COOL_MSG = "attempt.failed";
const STATE = Object.freeze({ win: "win", over: "over", cool: "cool" });

const end = (w, state, key) => {
  w.state = state; w.msg = key; w.msgArgs = null;
  return GOAL.end;
};

const METHODS = {
  win:  (acc, { world }, key) => end(world, STATE.win, key),
  over: (acc, { world }, key) => end(world, STATE.over, key),
  cool: (acc, { world: w }) => {
    end(w, STATE.cool, COOL_MSG);
    w.cq.coolUntil = w.tick + w.cq.coolTicks;
    return GOAL.end;
  },
  conquered: (acc, { world: w }) => {
    w.conquered = true;
    w.out.push({ k: "conquered" });
    return acc;
  },
};

// the plugins' open goals (no row: none)
const NONE_PENDING = 0;
const pending = (w) => w.machine.value("goals", "world", "pending", w, w) ?? NONE_PENDING;

const PERCENT = 100;
const startDots = (w) => (w.cq && w.cq.start ? w.cq.start.dots.length : w.dots.size);
const eatenOf = (w) => startDots(w) - w.dots.size;

// The checks the goals states (states.json) name:
//   dotsGone      every dot is eaten;
//   goalsMet      no plugin goal is open (world.pending);
//   noneAlive     no hero is alive;
//   anyDone       some hero is done (the classic exit);
//   attemptFails  a death ends the attempt: the pass asked for cool, or a
//                 conquest run (w.cq; owned has no goals row).
const CHECKS = {
  dotsGone:     (w) => w.dots.size === 0,
  // conquest (owner 2026-11-29: "само знамената"): eaten share of the
  // attempt's start dots >= conquest.needPct (0 = the flags alone, 100 = all)
  dotsEnough:   (w) => (eatenOf(w) * PERCENT >= w.numbers.CQ_NEED_PCT * startDots(w)),
  goalsMet:     (w) => pending(w) === NONE_PENDING,
  noneAlive:    (w) => !w.heroes.some((h) => h.alive),
  anyDone:      (w) => w.heroes.some((h) => h.done),
  attemptFails: (w, o) => o.cool === true || !!w.cq,
};

// registered with the base ones (methods.js registerBaseMethods,
// states.js registerBaseChecks)
export { METHODS as GOAL_METHODS, CHECKS as GOAL_CHECKS };
