// ghost-ambush/rules.js — the logic of the AMBUSH ghost (ambush-pincer
// Task 4; state machine Task 8: the if/do tables became layers): the checks
// and methods that ./tables.json's states and layers name. index.js only
// wires them to the plugin.
//   ambushEvent    one walk a tick per live event (subject {e, h: the
//                  event's hero, m: its members that are not eaten}); its
//                  states (exclusive): evDead (hero dead) / evEmpty (no
//                  members) -> end; evTurned (ambush, hero powered) -> end
//                  and the members flee; evCalm (flee, hero no longer
//                  powered) -> end; evEscaped (else, the hero past
//                  AMBUSH_ESCAPE from every member) -> end; none = keep.
//   ambushTrigger  one walk a tick per AMBUSH ghost (subject {i: ghost
//                  index, g, p: its entry, n: nearest intruder within
//                  AMBUSH_RANGE (lazy) | null}); trigSees = not eaten, an
//                  intruder in range; trigReady = trigSees and not resting
//                  (rest blocks opening an ambush only: a resting ghost
//                  still signals a flee, owner ruling on review M2). The
//                  ghost's current event kind (exclusive states: trigInFlee
//                  / trigInAmbush / trigFree; "in" = its order's event or a
//                  live event it leads; an order of another sender is none
//                  of them) decides what may take it (owner ruling
//                  2026-11-18, flee beats ambush): powered intruder, free or
//                  in an ambush -> a new flee (trigFlee / trigFleeOverAmbush,
//                  raised by the candidate nearest the hero, exact tie to
//                  the lower index: trigFleeNearest, owner 2026-11-18)
//                  or, when a flee on that hero is live, join it
//                  (trigJoinFlee / trigJoinFleeOverAmbush); unpowered, free
//                  -> join the live ambush on that hero (trigJoinAmbush, a
//                  chase order), skip while an ambush on another hero is
//                  live, else open one (trigAmbushCand) if this ghost is
//                  the commander: the candidate nearest the hero, an exact
//                  tie to the lower index (trigNearest, owner ruling on
//                  review M1). A ghost freed mid-event (eaten and back, or
//                  re-templated by the owner) so joins and never opens a
//                  second event that would take every member (review I3).
//                  In a flee nothing. Every living ghost joins a new event
//                  (joinersOf), so a later AMBUSH ghost of the same walk is
//                  in it and starts nothing of its kind. An ambush whose
//                  members all fled has none left: the next tick's event
//                  walk ends it (evEmpty -> ambushEnd, its commander rests).
// The owner's order (patrol, route, ... : the template in w.tpl, the
// ownership layer) is never touched by an event: the event's order lives in
// ghost-orders' slot beside it and wins while it lasts (state obeying); when
// the event ends or drops the ghost, the slot is empty and the template rules
// again with its exact params (state templated; no template = roaming). A
// new owner template during the event applies at once (onTplSet empties the
// slot: the ghost leaves the event), so the owner's latest word is the one
// in force after the event too.
//   ghostTemplate  the ghost's own aim / target when it has no order (the
//                  core's ghostBehavior layer): homeEdge -> straight back
//                  in, homeFar -> the home cell; near home no row (null:
//                  the core's random walk).
// A "bait" event (./radar.js, by -1) ends by the same rows as an ambush (evAmbush
// holds for both) and rests the layer radar instead of a commander.
// Every end of an event starts its commander's rest (if it is still an
// AMBUSH ghost): restUntil = w.tick + AMBUSH_REST.
// The methods change world state only through ghost-orders' API (newEvent /
// give / members / endEvent) and the commander's entry (restUntil).
// The checks are pure; nothing here draws w.rnd(). No DOM, no time.
import { newEvent, give, members, endEvent, events, orderOf } from "../ghost-orders/index.js";
import { bfs, key, nearestIntruder } from "../ghost-patrol/index.js";
import { restRadar } from "./radar.js";
import { pincerSpots, assignPincer, PINCER_METHODS } from "./pincer.js";
import { mergeUnique, cellOf } from "../../core/machine/util.js";
import { DIRS } from "../../core/units.js";

const KIND = "ghost.ambush";
const EVENT_KINDS = Object.freeze(["ambush", "flee", "bait"]);
const xy = (m) => { const c = cellOf(m); return [c.x, c.y]; };
const N = w => w.numbers;

// the AMBUSH entry of ghost index i, or null
const entryOf = (w, i) => { const p = w.tpl && w.tpl[i]; return p && p.kind === KIND ? p : null; };

// the commander rests from now (only if it still is an AMBUSH ghost); the
// radar's events (by -1: no commander) rest the radar layer instead
const restCommander = (w, by) => {
  const p = entryOf(w, by);
  if (p) p.restUntil = w.tick + N(w).AMBUSH_REST;
};
const REST_OF = { true: restRadar, false: restCommander };
const rest = (w, by) => REST_OF[by < 0](w, by);

// every living (non-eaten) ghost, wherever it is, plus the commander;
// unique, ascending. The owner's ruling: the ghost that spots the intruder
// first calls them all (the ambush and the flee alike) — no join radius.
function joinersOf(w, commander){
  const living = w.ghosts.flatMap((g, i) => (g.eaten ? [] : [i]));
  return [...new Set([commander, ...living])].sort((a, b) => a - b);
}

function fleeAll(w, by, hero, ghosts){
  const ev = newEvent(w, { kind: "flee", by, hero });
  for (const i of ghosts) give(w, i, { ev, act: "flee", cell: null, hero });
}

const powered = h => h.pow > 0;
const has = (o, k) => o !== null && typeof o === "object" && Object.hasOwn(o, k);

// ---- events (subject c = {e, h, m}) -----------------------------------

const EVENT_CHECKS = {
  // the subject is an event walk's (heroes and ghosts are not)
  evCtx: (w, c) => has(c, "e") && has(c, "m"),
  evAmbush: (w, c) => c.e.kind === "ambush" || c.e.kind === "bait",
  evFlee: (w, c) => c.e.kind === "flee",
  evHeroDead: (w, c) => !c.h || !c.h.alive,
  evNoMembers: (w, c) => c.m.length === 0,
  evHeroPowered: (w, c) => powered(c.h),
  // farther than AMBUSH_ESCAPE BFS steps from every member
  // (a "bait" event also needs the hero past it from the event's fixed point `at`)
  evHeroEscaped: (w, c) => {
    const near = bfs(w, ...xy(c.h), null, N(w).AMBUSH_ESCAPE);
    return !c.m.some(i => near.has(key(...xy(w.ghosts[i])))) && !nearPoint(near, c.e);
  },
};
const nearPoint = (near, e) => Object.hasOwn(e, "at") && near.has(key(...e.at));
const end = (w, c) => { endEvent(w, c.e.id); rest(w, c.e.by); };
const EVENT_METHODS = {
  ambushEnd: (acc, { world, subject }) => end(world, subject),
  // the ambush stops; the same members flee from the same hero
  ambushEndAndFlee: (acc, { world, subject: c }) => {
    end(world, c);
    fleeAll(world, c.e.by, c.e.hero, c.m);
  },
};

// ---- trigger (subject c = {i, g, p, n}) --------------------------------

// ghost i is in a live event of `kind`: its order's event, or one it leads
function inKind(w, i, kind){
  const evs = events(w, kind), o = orderOf(w, i);
  return evs.some(e => e.by === i || (o !== null && o.ev === e.id));
}

// the live event of `kind` on hero h, or null (one per hero and kind: the
// trigger rows below join a live one instead of opening a second)
const eventOn = (w, kind, h) => events(w, kind).find(e => e.hero === h) ?? null;

// the trigger walk's subject for AMBUSH ghost i: {i, g, p, n}; n = the
// nearest intruder within AMBUSH_RANGE ({h, d} | null), found on first use
function triggerSubject(w, i){
  const g = w.ghosts[i], p = entryOf(w, i);
  let n;
  return { i, g, p,
           get n(){ return n !== undefined ? n
             : (n = nearestIntruder(w, ...xy(g), N(w).AMBUSH_RANGE)); } };
}

// owner ruling (review M1, and 2026-11-18 for the flee): of the AMBUSH
// ghosts that may open an event on hero h this tick (any of the candidate
// states `cand`), the commander is the nearest to h (BFS steps,
// nearestIntruder's d); only an exact tie goes to the lower ghost index.
// Pure: reads the states of every AMBUSH ghost, changes nothing.
const AMBUSH_CAND = Object.freeze(["trigAmbushCand"]);
const FLEE_CAND = Object.freeze(["trigFleeCand", "trigFleeCandAmbush"]);
function commanderOn(w, h, cand){
  const cands = w.ghosts.flatMap((g, j) => {
    if (!entryOf(w, j)) return [];
    const c = triggerSubject(w, j);
    const ok = w.machine.states(w, c, cand).length > 0 && c.n.h.id === h;
    return ok ? [{ j, d: c.n.d }] : [];
  });
  cands.sort((a, b) => a.d - b.d || a.j - b.j);
  return cands.length ? cands[0].j : -1;
}

const TRIGGER_CHECKS = {
  // the subject is a trigger walk's (heroes and ghosts are not)
  trigCtx: (w, c) => has(c, "p") && has(c, "g"),
  trigEaten: (w, c) => !!c.g.eaten,
  trigOrdered: (w, c) => orderOf(w, c.i) !== null,
  // the ghost is in an event of that kind: its order belongs to one, or it
  // is the commander (by) of a live one (e.g. eaten mid-ambush and back
  // with no order: one event per commander). The states trigInFlee /
  // trigInAmbush / trigFree (./tables.json) make the current kind exclusive.
  trigFleeing: (w, c) => inKind(w, c.i, "flee"),
  trigAmbushing: (w, c) => inKind(w, c.i, "ambush"),
  trigResting: (w, c) => w.tick < c.p.restUntil,
  trigIntruder: (w, c) => c.n !== null,
  trigPowered: (w, c) => powered(c.n.h),
  // review I3: a live event on the seen hero (join it), any live ambush
  // (a free ghost opens none beside it: it would take every member)
  trigFleeOnHero: (w, c) => eventOn(w, "flee", c.n.h.id) !== null,
  trigAmbushOnHero: (w, c) => eventOn(w, "ambush", c.n.h.id) !== null,
  trigAmbushLive: (w, c) => events(w, "ambush").length > 0,
  // review M1: this ghost commands the ambush on its hero (commanderOn);
  // owner 2026-11-18: the same rule picks who raises the flee
  trigNearest: (w, c) => commanderOn(w, c.n.h.id, AMBUSH_CAND) === c.i,
  trigFleeNearest: (w, c) => commanderOn(w, c.n.h.id, FLEE_CAND) === c.i,
};
// ghost c.i joins the live event of `kind` on its hero: a flee order, or a
// chase in an ambush (as the pincer's left-over ghosts)
const JOIN_ACT = Object.freeze({ flee: "flee", ambush: "chase" });
function join(w, c, kind){
  const h = c.n.h.id, ev = eventOn(w, kind, h).id;
  give(w, c.i, { ev, act: JOIN_ACT[kind], cell: null, hero: h });
}
const TRIGGER_METHODS = {
  ambushStartFlee: (acc, { world: w, subject: c }) => {
    const h = c.n.h;
    fleeAll(w, c.i, h.id, joinersOf(w, c.i));
    rest(w, c.i);
  },
  ambushStart: (acc, { world: w, subject: c }) => {
    const h = c.n.h;
    const ev = newEvent(w, { kind: "ambush", by: c.i, hero: h.id });
    const plan = assignPincer(w, pincerSpots(w, h), joinersOf(w, c.i), c.i);
    for (const r of plan) give(w, r.ghost, { ev, act: r.act, cell: r.cell, hero: h.id });
  },
  ambushJoinFlee: (acc, { world: w, subject: c }) => join(w, c, "flee"),
  ambushJoin: (acc, { world: w, subject: c }) => join(w, c, "ambush"),
};

// one tick of the AMBUSH logic (owned worlds): 1. every live ambush / flee
// event, ascending id, through the layer ambushEvent; 2. every AMBUSH ghost,
// ascending index, through the layer ambushTrigger
export function tickAmbush(w){
  const live = EVENT_KINDS.flatMap(k => events(w, k)).sort((a, b) => a.id - b.id);
  for (const e of live){
    const m = members(w, e.id).filter(i => !w.ghosts[i].eaten);
    w.machine.value("ambushEvent", "event", "act", w, { e, h: w.heroes[e.hero], m });
  }
  for (let i = 0; i < w.ghosts.length; i++){
    if (!entryOf(w, i)) continue;
    w.machine.value("ambushTrigger", "ambush", "act", w, triggerSubject(w, i));
  }
}

// ---- home (subject = the ghost) ------------------------------------------

// The ghost's own answer when it has no order (as ghost-orders' hold):
// within GHOST_ROAM BFS steps of home -> no row (the core's random-walk
// step); exactly one step past that ring -> straight back in (an adjacent
// cell, which the core takes even as a reverse, so the ghost never drifts
// off down a corridor); farther -> the home cell.
const homeOf = (w, g) => entryOf(w, g.ci).home;
const ringOf = (w, g, depth) => bfs(w, ...homeOf(w, g), null, depth);
const roamOf = w => N(w).GHOST_ROAM;
const HOME_CHECKS = {
  tplAmbush: (w, g) => entryOf(w, g.ci) !== null,
  nearHome: (w, g) => bfs(w, ...xy(g), null, roamOf(w)).has(key(...homeOf(w, g))),
  atHomeEdge: (w, g) => ringOf(w, g, roamOf(w) + 1).get(key(...xy(g))) === roamOf(w) + 1,
};
const HOME_METHODS = {
  // the first neighbour (DIRS order) back inside the ring
  ambushStepBack: (acc, { world: w, subject: g }) => {
    const [gx, gy] = xy(g), ring = ringOf(w, g, roamOf(w));
    const d = DIRS.find(([dx, dy]) => ring.has(key(gx + dx, gy + dy)));
    return key(gx + d[0], gy + d[1]);
  },
  ambushHome: (acc, { world: w, subject: g }) => key(...homeOf(w, g)),
};

const CHECKS = Object.freeze(mergeUnique("check", EVENT_CHECKS, TRIGGER_CHECKS, HOME_CHECKS));
const METHODS = Object.freeze(mergeUnique("method", EVENT_METHODS, TRIGGER_METHODS, HOME_METHODS,
                                          PINCER_METHODS));

export { KIND, CHECKS, METHODS };
