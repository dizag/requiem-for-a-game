// lifecycle.js — the lifecycle layer's methods and checks (state machine Task 13).
//
// lifecycle[state][hero|world|seat][event] (src/config/layers/lifecycle.json):
//   hero.atCenter    the hero at an exact cell centre, after eating (sim.js
//                    heroAtCenter; subject the hero): turn by want, or stop
//                    at a wall, or keep the heading (no row);
//   hero.resume      every substep, before the heroes move (subject the
//                    hero): a stopped alive hero starts again;
//   hero.die         a victim of the collision pass (subject {hero, by}:
//                    the hero and its death marker, sim.js killCheck);
//   world.created    at the end of createWorld: conquest keeps a copy of
//                    the attempt's start (cq.start);
//   world.owned      createWorld({owned:true}): the won shape, then owned;
//   world.enterOwned the command own (core-cmds, w.enterOwned): owned;
//   world.reset      conquest: the attempt starts over (timers' startOver);
//   seat.cmd         a command (w.applyCmd; subject {seat, cmd}): the
//                    plugin's apply when its check allows it (PB.cmds stay
//                    data, w.cmds; no row: refused, nothing changes).
// The alternatives are exclusive states (states.json), never tried by list
// order: turning / walled (and neither: the heading goes on) at a centre;
// resumeTurn / resumeHead at a centre, resumeAhead off it, for an idle
// (alive, stopped) hero; cmdAllowed. Geometry (the rounding, the centre
// test, the open cells) is physics: the checks only measure it.
// Each method follows the machine's contract fn(acc, env, ...args) -> acc,
// env = {world, subject}:
//   turnByWant()          the hero turns to its want (the camera follows);
//   stopAtWall()          the hero stops (moving false);
//   resume()              the hero moves again (moving true);
//   deadTo()              the victim's death marker (subject.by: what the
//                         screen shows, not simulation state, see sim.js);
//   takeStart()           cq.start: dots, energizers, heroes, spawn queue,
//                         ghost count at this point;
//   resetAttempt(pace)    the world back to cq.start; the plugins' onReset
//                         runs (a data hook: the towers untaken), the ghosts
//                         are born again (spawn world.ghost: rnd, the same
//                         chain on every machine), w.ct = pace; every
//                         hero's hp back to HERO_HP (artifacts Task 2);
//   asWon()               the won shape without a draw: dots gone, the
//                         plugins' onOwned (every tower taken), conquered;
//   enterOwned()          owned: play, no power, no fright, no templates, the
//                         dots full again, no spawn queue; then the plugins'
//                         onEnterOwned;
//   applyCmd()            the command's apply; the answer true.
"use strict";

import { SCALE, DIRS, HALF_TURN } from "../units.js";
import { AHEAD } from "../controllers/move.js";
import { own, cellOf as cellAt } from "./util.js";

// the camera turn by heading delta (the old sim.js rotateCamTo)
const QUARTER = Math.PI / HALF_TURN;     // one heading step
const CAM = [
  () => undefined,
  (m) => { m.camTarget -= QUARTER; },
  (m) => { m.camTarget += (m.lastTurnDir < 0 ? Math.PI : -Math.PI); },
  (m) => { m.camTarget += QUARTER; },
];
export function rotateCamTo(m, newH) {
  CAM[(newH - m.h + DIRS.length) % DIRS.length](m);
  m.h = newH;
}

const STATE = Object.freeze({ ready: "ready", play: "play" });
const OWNED = "owned";
// cq.coolUntil outside cool (machine/goals.js cool sets it)
const NO_COOL = -1;

const METHODS = {
  turnByWant: (acc, { subject: h }) => { rotateCamTo(h, h.want); return acc; },
  stopAtWall: (acc, { subject: h }) => { h.moving = false; return acc; },
  resume:     (acc, { subject: h }) => { h.moving = true; return acc; },
  deadTo:     (acc, { subject }) => { subject.hero.deadTo = subject.by; return acc; },
  takeStart:  (acc, { world: w }) => {
    w.cq.start = {
      dots: [...w.dots], en: [...w.energ],
      he: w.heroes.map((h) => ({ ...h })),
      dq: w.spawnQueue.map((q) => q.slice()),
      n0: w.ghosts.length,
    };
    return acc;
  },
  resetAttempt: (acc, { world: w }, pace) => {
    const st = w.cq.start;
    w.dots = new Set(st.dots);
    w.energ = new Set(st.en);
    w.runHooks("onReset");                   // кулите: невзети
    w.heroes = st.he.map((h) => ({ ...h }));  // старт, жив, pow 0, score 0
    for (const h of w.heroes) h.hp = w.numbers.HERO_HP;   // a new life: full hp
    w.spawnQueue = st.dq.map((q) => q.slice());
    w.ghosts = [];
    w.gsI = 0;
    for (let i = 0; i < st.n0; i++) w.machine.value("spawn", "world", "ghost", w, w);
    w.ct = pace; w.frt = false;
    w.cq.coolUntil = NO_COOL;
    w.cq.t0 = w.tick;                        // графиците тръгват от нулата
    w.cq.attempt++;
    w.state = STATE.ready; w.msg = ""; w.msgArgs = null;
    return acc;
  },
  asWon: (acc, { world: w }) => {
    w.dots.clear();
    w.runHooks("onOwned");                   // кулите: всички взети
    w.conquered = true;
    return acc;
  },
  enterOwned: (acc, { world: w }) => {
    w.mode = OWNED; w.state = STATE.play; w.msg = ""; w.msgArgs = null;
    for (const h of w.heroes) h.pow = 0;
    w.frt = false;
    w.tpl = w.ghosts.map(() => null);
    w.dots = new Set(w.cq.start.dots);
    w.spawnQueue = [];
    w.runHooks("onEnterOwned");
    return acc;
  },
  applyCmd: (acc, { world: w, subject: { seat, cmd } }) => {
    w.cmds[cmd.k].apply(w, seat, cmd);
    return true;
  },
};

// the cell under a body and whether the cell from it in heading d is open
// (no such heading — a ghost has no want — is not open)
const cellOf = (o) => { const c = cellAt(o); return [c.x, c.y]; };
const openToward = (w, o, d) => {
  const step = DIRS[d];
  const [cx, cy] = cellOf(o);
  return step !== undefined && w.canEnter("hero", cx + step[0], cy + step[1]);
};
// the command's entry in w.cmds, or undefined (not a command, unknown k)
const isCmd = (c) => c !== null && typeof c === "object" && typeof c.k === "string";
const cmdOf = (w, s) => (isCmd(s.cmd) && own.call(w.cmds, s.cmd.k) ? w.cmds[s.cmd.k] : undefined);

// The checks the lifecycle states (states.json) name (pure: no draw, no write):
//   moving     the body is moving;
//   centred    the body is exactly at its cell's centre;
//   wantTurn   the want differs from the heading;
//   wantFree   the cell next to the body's cell in its want is open;
//   headFree   the same in its heading;
//   aheadFree  off a centre: the body's cell and the centre it heads to
//              are open (it may go on, along its axis only);
//   ownedOpt   createWorld({owned:true});
//   cmdKnown   a command of a known kind (w.cmds);
//   cmdRights  its check allows it (the plugin's check: pure).
const CHECKS = {
  moving:    (w, o) => !!o.moving,
  centred:   (w, o) => {
    const [cx, cy] = cellOf(o);
    return o.x === cx * SCALE && o.y === cy * SCALE;
  },
  wantTurn:  (w, o) => o.want !== o.h,
  wantFree:  (w, o) => openToward(w, o, o.want),
  headFree:  (w, o) => openToward(w, o, o.h),
  aheadFree: (w, o) => {
    const [cx, cy] = cellOf(o);
    const [tx, ty] = AHEAD[o.h](o, cx, cy);
    return w.canEnter("hero", cx, cy) && w.canEnter("hero", tx, ty);
  },
  ownedOpt:  (w) => w.opts.owned === true,
  cmdKnown:  (w, s) => cmdOf(w, s) !== undefined,
  cmdRights: (w, s) => cmdOf(w, s)?.check(w, s.seat, s.cmd) === true,
};

// registered with the base ones (methods.js registerBaseMethods,
// states.js registerBaseChecks)
export { METHODS as LIFECYCLE_METHODS, CHECKS as LIFECYCLE_CHECKS };
