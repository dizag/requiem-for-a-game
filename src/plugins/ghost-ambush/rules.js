// ghost-ambush/rules.js — the logic of the AMBUSH ghost (ambush-pincer
// Task 4): the named tests and acts that src/config/decisions/ambush.json's
// rows name. index.js only wires them to the hooks.
//   events[kind]  one table per event kind ("ambush", "flee"), asked once a
//                 tick per live event; ctx {w, e, h: the event's hero,
//                 m: its members that are not eaten}.
//   trigger       asked once a tick per AMBUSH ghost; ctx {w, i: ghost
//                 index, g, p: its entry, n: nearest intruder within
//                 AMBUSH_RANGE (lazy) | null}.
//   home          the ghost's own answer when it has no order (ghostTarget).
// Every end of an event starts its commander's rest (if it is still an
// AMBUSH ghost): restUntil = w.tick + AMBUSH_REST.
// The acts change world state only through ghost-orders' API (newEvent /
// give / members / endEvent) and the commander's entry (restUntil).
// Pure: no DOM, no Math.random, no time, never w.rnd().
import { compileTable, compileList, decide } from "../../core/decide.js";
import { newEvent, give, members, endEvent, events, orderOf } from "../ghost-orders/index.js";
import { bfs, key, nearestIntruder } from "../ghost-patrol/index.js";
import { pincerSpots, assignPincer } from "./pincer.js";
import AMBUSH_JSON from "../../config/decisions/ambush.json" with { type: "json" };

const KIND = "ghost.ambush";
const EVENT_KINDS = Object.freeze(["ambush", "flee"]);
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const xy = m => [Math.round(m.x / 1000), Math.round(m.y / 1000)];
const N = w => w.numbers;

// the AMBUSH entry of ghost index i, or null
const entryOf = (w, i) => { const p = w.tpl && w.tpl[i]; return p && p.kind === KIND ? p : null; };

// the commander rests from now (only if it still is an AMBUSH ghost)
function rest(w, by){
  const p = entryOf(w, by);
  if (p) p.restUntil = w.tick + N(w).AMBUSH_REST;
}

// non-eaten ghosts within AMBUSH_JOIN BFS steps of the hero, plus the
// commander; unique, ascending
function joinersOf(w, h, commander){
  const near = bfs(w, ...xy(h), null, N(w).AMBUSH_JOIN);
  const out = new Set([commander]);
  w.ghosts.forEach((g, i) => { if (!g.eaten && near.has(key(...xy(g)))) out.add(i); });
  return [...out].sort((a, b) => a - b);
}

function fleeAll(w, by, hero, ghosts){
  const ev = newEvent(w, { kind: "flee", by, hero });
  for (const i of ghosts) give(w, i, { ev, act: "flee", cell: null, hero });
}

// ---- events ------------------------------------------------------------

const powered = h => h.pow > 0;
const EVENT_TESTS = Object.freeze({
  heroDead: (c) => !c.h || !c.h.alive,
  noMembers: (c) => c.m.length === 0,
  heroPowered: (c) => powered(c.h),
  heroNotPowered: (c) => !powered(c.h),
  // farther than AMBUSH_ESCAPE BFS steps from every member
  heroEscaped: (c) => {
    const near = bfs(c.w, ...xy(c.h), null, N(c.w).AMBUSH_ESCAPE);
    return !c.m.some(i => near.has(key(...xy(c.w.ghosts[i]))));
  },
});
const EVENT_ACTS = Object.freeze({
  keep: () => {},
  end: (c) => { endEvent(c.w, c.e.id); rest(c.w, c.e.by); },
  // the ambush stops; the same members flee from the same hero
  endAndFlee: (c) => {
    EVENT_ACTS.end(c);
    fleeAll(c.w, c.e.by, c.e.hero, c.m);
  },
});

// ---- trigger -----------------------------------------------------------

const TRIGGER_TESTS = Object.freeze({
  eaten: (c) => !!c.g.eaten,
  hasOrder: (c) => orderOf(c.w, c.i) !== null,
  // it is the commander (by) of a live ambush / flee event (e.g. eaten
  // mid-ambush and back with no order): one event per commander
  leadsEvent: (c) => EVENT_KINDS.some(k => events(c.w, k).some(e => e.by === c.i)),
  resting: (c) => c.w.tick < c.p.restUntil,
  noIntruderInRange: (c) => c.n === null,
  intruderPowered: (c) => powered(c.n.h),
});
const TRIGGER_ACTS = Object.freeze({
  skip: () => {},
  startFlee: (c) => {
    const h = c.n.h;
    fleeAll(c.w, c.i, h.id, joinersOf(c.w, h, c.i));
    rest(c.w, c.i);
  },
  startAmbush: (c) => {
    const h = c.n.h;
    const ev = newEvent(c.w, { kind: "ambush", by: c.i, hero: h.id });
    const plan = assignPincer(c.w, pincerSpots(c.w, h), joinersOf(c.w, h, c.i), c.i);
    for (const r of plan) give(c.w, r.ghost, { ev, act: r.act, cell: r.cell, hero: h.id });
  },
});

// the JSON holds exactly these tables; each compiled once, at load
compileList("ambush", Object.keys(AMBUSH_JSON), ["events", "trigger", "home"]);
compileList("ambush.events", Object.keys(AMBUSH_JSON.events), EVENT_KINDS);
const EVENT_ROWS = Object.freeze(Object.fromEntries(EVENT_KINDS.map(k =>
  [k, compileTable("ambush.events." + k, AMBUSH_JSON.events[k], EVENT_TESTS, EVENT_ACTS)])));
const TRIGGER_ROWS = compileTable("ambush.trigger", AMBUSH_JSON.trigger, TRIGGER_TESTS, TRIGGER_ACTS);

// one tick of the AMBUSH logic (owned worlds): 1. every live ambush / flee
// event, ascending id, against its rows; 2. every AMBUSH ghost, ascending
// index, against the trigger rows
export function tickAmbush(w){
  const live = EVENT_KINDS.flatMap(k => events(w, k)).sort((a, b) => a.id - b.id);
  for (const e of live){
    const m = members(w, e.id).filter(i => !w.ghosts[i].eaten);
    decide(EVENT_ROWS[e.kind], { w, e, h: w.heroes[e.hero], m });
  }
  for (let i = 0; i < w.ghosts.length; i++){
    const p = entryOf(w, i);
    if (!p) continue;
    const g = w.ghosts[i];
    let n;   // nearest intruder within AMBUSH_RANGE, found on first use
    const c = { w, i, g, p,
                get n(){ return n !== undefined ? n
                  : (n = nearestIntruder(w, ...xy(g), N(w).AMBUSH_RANGE)); } };
    decide(TRIGGER_ROWS, c);
  }
}

// ---- home --------------------------------------------------------------

// The ghost's own answer when it has no order (as ghost-orders' hold):
// within GHOST_ROAM BFS steps of home -> null (the core's random-walk step);
// exactly one step past that ring -> straight back in (an adjacent cell,
// which the core takes even as a reverse, so the ghost never drifts off down
// a corridor); farther -> the home cell. ctx {w, g, p, home: home cell key}
const ringOf = (c, depth) => bfs(c.w, c.p.home[0], c.p.home[1], null, depth);
const roamOf = c => N(c.w).GHOST_ROAM;
const HOME_TESTS = Object.freeze({
  nearHome: (c) => bfs(c.w, ...xy(c.g), null, roamOf(c)).has(c.home),
  atRingEdge: (c) => ringOf(c, roamOf(c) + 1).get(key(...xy(c.g))) === roamOf(c) + 1,
});
const HOME_ACTS = Object.freeze({
  roam: () => null,
  // the first neighbour (DIRS order) back inside the ring
  stepBack: (c) => {
    const [gx, gy] = xy(c.g), ring = ringOf(c, roamOf(c));
    const d = DIRS.find(([dx, dy]) => ring.has(key(gx + dx, gy + dy)));
    return key(gx + d[0], gy + d[1]);
  },
  goHome: (c) => c.home,
});
const HOME_ROWS = compileTable("ambush.home", AMBUSH_JSON.home, HOME_TESTS, HOME_ACTS);

export function homeTarget(w, g, p){
  return decide(HOME_ROWS, { w, g, p, home: key(p.home[0], p.home[1]) });
}

export { KIND, entryOf };
