// ghost-aim.js — the ghostBehavior layer's methods and checks (state machine
// Task 8): what a ghost heads for at a cell center. The layer
// (src/config/layers/ghostBehavior.json) is read by sim.js as
//   w.machine.value("ghostBehavior", "ghost", "target", w, g) -> true | false
// true = stay (no step now, the ghost rests one tick), false = g.h / g.rest
// are set. The states that key it are exclusive (states.json): the ghost's
// state names the one target method, there is no first match.
//   owned    obeying   the order (layer ghostOrder, ghost-orders' rows) is
//                      -1 (stay), -2 (roam) or a cell the ghost can steer to
//            templated not obeying; the template (layer ghostTemplate, the
//                      template plugins' rows) aims at -1 or a cell it can
//                      steer to
//            defending neither, the ghost has no template entry at all
//                      (w.tpl), and the nearest intruder (an alive hero
//                      that is not the owner's) is within DEFEND_MC with a
//                      way to it within SEARCH_DEPTH: it goes for it (the
//                      default defender, owner 2026-12-06: "they don't chase
//                      you at all" — an owned maze nobody set up was only
//                      random walkers)
//            roaming   none of these: the random walk
//   classic  panicking fright (w.frt): the random walk
//            fleeing   scatter (w.sct), scatterMode "flee", a hero to flee
//                      and a way away from it
//            straying  scatter otherwise: the random walk
//            chasing   the nearest alive hero within CHASE_MC (Manhattan, mc)
//                      and a BFS step toward it within SEARCH_DEPTH
//            wanderDot / wanderOpen   otherwise, on a dot cell or not: the
//                      chance (ghosts.default.wanderChance) to walk on at
//                      once, else a random exit and a rest (per mille of
//                      the ghost's own pace, ghosts.default.wanderRest)
// A ghost steers on its own passage grid, w.openFor.ghost(x, y) (the reader
// behind w.canEnter("ghost", x, y); cells-as-data Task 2: the passage layer
// says which terrain it may enter).
// The checks are pure: they read the world and never draw w.rnd() (the
// steering they try gets a draw that throws). Every draw is in a method, in
// the order the old decideGhost drew: the chance, the exit, the rest.
// The ghostOrder and ghostTemplate layers: each state's leaf is one method
// that answers a cell key, -1 (stay) or -2 (roam, orders only); no row = no
// order / no aim. ghostTemplate has two props: `aim` (pure, the checks'
// question: where would it head, and can it get there) and `target` (the
// answer the method acts on: it may draw w.rnd() and keep its pick in the
// template entry). A plugin keeps the two in step: target heads where aim
// says, or to a cell as reachable (the patrol's pick). A third prop, `tags`
// (state machine Task 16, was the hook ghostTags), is read only by
// w.ghostTags for the View: each row adds its plugin's tags to the list.
"use strict";

import { SCALE, TICK_MS, CELL_KEY, PERMILLE, PERCENT } from "../units.js";
import { cellOf, ghostsObey, ghostFriend, ghostIgnores } from "./util.js";
import { steerToward, stepToward, steerAway, wander } from "../controllers/ghost-steer.js";

const STAY = -1, ROAM = -2;

const cellAt = (k) => ({ x: (k / CELL_KEY) | 0, y: k % CELL_KEY });
// the maze a ghost steers on: the ghost's passage grid (cells-as-data Task 2,
// w.openFor.ghost, the same for every ghost); one maze object per world (the
// grid is static), kept out of the world's state like the waves below
const MAZES = new WeakMap();
function mazeOf(w){
  let m = MAZES.get(w);
  if (!m){ m = Object.freeze({ open: w.openFor.ghost }); MAZES.set(w, m); }
  return m;
}
// the waves of one tick, shared by every ghost that steers on the plain maze
// (the ghost's passage grid) to the same cell: walls never move and every
// ghost has the same grid, so a wave is the same for all of them. Kept per
// world and dropped when the tick changes (memory stays small); never in
// the world's state, so hashes and snapshots don't see it.
const WAVES = new WeakMap();
function wavesOf(w){
  let e = WAVES.get(w);
  if (!e || e.tick !== w.tick){ e = { tick: w.tick, fields: new Map() }; WAVES.set(w, e); }
  return e.fields;
}
// a check's steering never draws: steerToward takes no rnd at all

// a plugin's seam w.ghostIgnores(hero): true = the ghosts act as if that
// hero were not there (towers: it holds every flag); none = nobody ignored
const NOBODY = () => false;
const ignoresOf = (w) => (typeof w.ghostIgnores === "function" ? w.ghostIgnores : NOBODY);
// the nearest alive hero to the ghost's cell (Manhattan, mc; tie = the lower
// index) and its distance; {h: null} = nobody alive (or all ignored, or all
// `spared`: the heroes this ghost never goes for)
function nearestHero(w, g, spared = NOBODY) {
  const c = cellOf(g), ignored = ignoresOf(w);
  let h = null, d = 0x7fffffff;
  for (const o of w.heroes) {
    if (!o.alive || ignored(o) || spared(o)) continue;
    const dd = Math.abs(c.x * SCALE - o.x) + Math.abs(c.y * SCALE - o.y);
    if (dd < d) { d = dd; h = o; }
  }
  return { h, d };
}

// the heading d with rest; d < 0 = no change
const turn = (g, d, rest) => { if (d >= 0) { g.h = d; g.rest = rest; } };
const STAYED = (g) => { g.rest = TICK_MS; return true; };
const walk = (w, g) => { turn(g, wander(g, mazeOf(w), w.rnd), 0); return false; };
const depthOf = (w) => w.COLS * w.ROWS;
// steering to an order's or a template's cell: a hero that blocks the ghost
// is a wall too (w.blocksGhost), so the way goes around it
const pathOf = (w, g) => {
  const open = w.openFor.ghost;
  return { open: (x, y) => open(x, y) && !w.blocksGhost(g, x, y) };
};
const canSteer = (w, g, k) => steerToward(g, cellAt(k), pathOf(w, g), depthOf(w)) >= 0;
// k is a cell key here: null never comes this far (AIM_DO / ORDER_DO throw)
const steerTo = (w, g, k) => {
  turn(g, steerToward(g, cellAt(k), pathOf(w, g), depthOf(w)), 0);
  return false;
};

// the default defence of an owned maze: the nearest intruder (never the
// owner's hero) and the heading toward it, around a hero that blocks the
// ghost; within SEARCH_DEPTH steps, -1 = no way (or nobody: h null)
const nearestIntruder = (w, g) => nearestHero(w, g, (o) => ghostIgnores(w, o));   // a flag lost: the owner too; a paid passer never
const towardIntruder = (w, g, h) => steerToward(g, cellOf(h), pathOf(w, g), w.numbers.SEARCH_DEPTH);

// the answers of the two plugin layers (none = null)
const orderOf = (w, g) => w.machine.value("ghostOrder", "ghost", "order", w, g) ?? null;
const aimOf = (w, g, prop) => w.machine.value("ghostTemplate", "ghost", prop, w, g) ?? null;

// can the ghost follow answer k: by k ("-1", "-2", "null"), else a cell
const ORDER_OK = { [STAY]: () => true, [ROAM]: () => true };
const AIM_OK = { [STAY]: () => true, null: () => false };
// null (no order / no target) is no answer to act on: the states obeying
// and templated hold only when the check found one (hasOrder, tplAims), so
// a null here means target and aim disagree (a plugin bug), never a walk
const noAnswer = (what) => () => { throw new Error(what); };
const ORDER_DO = { [STAY]: (w, g) => STAYED(g), [ROAM]: walk, null: noAnswer("orderTarget: no order") };
const AIM_DO = { [STAY]: (w, g) => STAYED(g), null: noAnswer("templateTarget: no target") };
const follow = (table, dflt) => (w, g, k) => (table[k] ?? dflt)(w, g, k);
const obey = follow(ORDER_DO, steerTo), aimAt = follow(AIM_DO, steerTo);
const orderOk = follow(ORDER_OK, canSteer), aimOk = follow(AIM_OK, canSteer);

// the rest after a random exit, by "it rests" (randomPick's answer): per
// mille of the ghost's own pace (the speed layer; was w.ct, the leading
// hero's pace, until state machine Task 8's second step)
const ownPace = (w, g) => w.machine.value("speed", "ghost", "pace", w, g).pace;
const REST = {
  false: () => 0,
  true: (w, g, min, span) => (ownPace(w, g) * (min + ((w.rnd() * span) | 0))) / PERMILLE | 0,
};

const METHODS = {
  orderTarget:    (acc, { world, subject }) => obey(world, subject, orderOf(world, subject)),
  templateTarget: (acc, { world, subject }) => aimAt(world, subject, aimOf(world, subject, "target")),
  walkTarget:     (acc, { world, subject }) => walk(world, subject),
  fleeFrom: (acc, { world, subject }) => {
    const { h } = nearestHero(world, subject);
    turn(subject, steerAway(subject, cellOf(h), mazeOf(world), world.numbers.SEARCH_DEPTH, wavesOf(world)), 0);
    return false;
  },
  chaseNearest: (acc, { world, subject }) => {
    const { h } = nearestHero(world, subject);
    turn(subject, stepToward(subject, cellOf(h), mazeOf(world), world.numbers.SEARCH_DEPTH, wavesOf(world)), 0);
    return false;
  },
  chaseIntruder: (acc, { world, subject }) => {
    const { h } = nearestIntruder(world, subject);
    turn(subject, towardIntruder(world, subject, h), 0);
    return false;
  },
  // one draw: true = it rests after its exit (the chance missed)
  randomPick: (acc, { world }, chance) => !(((world.rnd() * PERCENT) | 0) < chance),
  // a random exit (one draw), then the rest if randomPick said so (one more)
  pickWithDelay: (acc, { world, subject }, min, span) => {
    const d = wander(subject, mazeOf(world), world.rnd);
    turn(subject, d, REST[acc === true](world, subject, min, span));
    return false;
  },
};

const CHECKS = {
  // a ghost (w.ghosts entry: its index ci); heroes and other subjects are not
  isGhost:      (w, o) => Number.isInteger(o.ci),
  worldScatter: (w) => !!w.sct,
  hasOrder:     (w, o) => orderOf(w, o) !== null,
  orderSteers:  (w, g) => orderOk(w, g, orderOf(w, g)),
  tplAims:      (w, g) => aimOk(w, g, aimOf(w, g, "aim")),
  // an owned ghost the owner gave no template (null in w.tpl), or whose
  // template no longer counts (a flag lost: the ghosts do not obey)
  noTemplate:   (w, g) => !w.tpl[g.ci] || !ghostsObey(w),
  // the ghosts obey the maze owner (every flag is the owner's)
  ghostsObey:   (w) => ghostsObey(w),
  // a hero is the owner's while the ghosts obey it (the hero x ghost side)
  heroFriend:   (w, h) => ghostFriend(w, h),
  intruderNear: (w, g) => {
    const { h, d } = nearestIntruder(w, g);
    return h !== null && d <= w.numbers.DEFEND_MC && towardIntruder(w, g, h) >= 0;
  },
  canFlee: (w, g) => {
    const { h } = nearestHero(w, g);
    return (w.opts && w.opts.scatterMode) !== "walk" && h !== null
      && steerAway(g, cellOf(h), mazeOf(w), w.numbers.SEARCH_DEPTH, wavesOf(w)) >= 0;
  },
  heroNear: (w, g) => {
    const { h, d } = nearestHero(w, g);
    return h !== null && d <= w.numbers.CHASE_MC
      && stepToward(g, cellOf(h), mazeOf(w), w.numbers.SEARCH_DEPTH, wavesOf(w)) >= 0;
  },
};

// registered with the base ones (methods.js registerBaseMethods,
// states.js registerBaseChecks)
export { METHODS as GHOST_AIM_METHODS, CHECKS as GHOST_AIM_CHECKS, STAY, ROAM };
