// ghost-orders — the controller's order inbox (ambush-pincer Task 2).
// One order slot per ghost plus a list of live events, in the lockstep
// layer "orders" (world state: serialized, checked, in the wire hash):
//   {n: next event id, s: [order | null per ghost], e: [event, ...]}
//   order  {ev, act: "hold"|"chase"|"flee", cell: cellKey (hold) | null, hero}
//   event  {id, kind, by, hero, t0: the tick it began}
// Event ids count up from 1 and are never reused. Every order ends with its
// event (no deadline: no sender needs one yet). Senders (e.g. AMBUSH) use
// only the exported API: newEvent / give / orderOf / members / endEvent /
// events. A newer order replaces the older (give overwrites the slot).
// The ghost's answer (state machine Task 8): the layer ghostOrder, keyed by
// this plugin's states (./tables.json; checks and methods in ./acts.js),
// read by the core's ghostBehavior layer as
//   w.machine.value("ghostOrder", "ghost", "order", w, g) -> cell | -1 | -2
// no slot, an eaten ghost or a dead hero -> no answer: hold -> -2 (roam)
// within GHOST_ROAM BFS steps of its cell, one step past the ring -> back
// in, else the cell; chase -> the hero's cell; flee -> w.fleeCell(g, hero).
// Hooks:
//   onTplSet(w, i)    the owner changed ghost i's template: its slot goes
//                     (the event goes on for the other members).
// Each tick (the timers layer's row world.tick under the state ordersClock:
// owned with an orders layer; state machine Task 9, was the hook onTick):
//   ordersPrune       the slot list grows with nulls to the ghost count, an
//                     eaten ghost's slot goes. An event with no members left
//                     stays live: the sender ends its events (endEvent), so
//                     it sees every end (e.g. AMBUSH's rest).
// serialize pads the slot list to the ghost count (a ghost spawned since the
// last prune has an empty slot), so a snapshot always has one per ghost.
// Built in the conquest family only (modes ["conquest"]): a classic world
// has no layer and hashes as before. Pure: no DOM, no Math.random, no time;
// ordersPrune and the ghostOrder layer never draw w.rnd().
import { sumOf } from "../../core/hash.js";
import { keyXY, mergeUnique } from "../../core/machine/util.js";
import { reachableCell } from "../ghost-patrol/index.js";
import { CHECKS, METHODS, orderAt } from "./acts.js";
import tables from "./tables.json" with { type: "json" };

const ORDER_ACTS = Object.freeze(["hold", "chase", "flee"]);
const ORDER_KEYS = ["act", "cell", "ev", "hero"];
const EVENT_KEYS = ["by", "hero", "id", "kind", "t0"];
const EVENT_KEYS_AT = [...EVENT_KEYS, "at"].sort();   // a "bait" event also keeps its point

const isInt = Number.isInteger;
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const sameKeys = (o, keys) => {
  const k = Object.keys(o).sort();
  return k.length === keys.length && k.every((x, i) => x === keys[i]);
};
const st = w => (w.layerState && w.layerState.orders) || null;

// the cell a hold order may name: open and reachable in this maze
const goodCell = (w, c) => isInt(c) && c >= 0 && reachableCell(w, ...keyXY(c));

// Shape checks, first failing row = the why. ctx: {w, ids: live event ids,
// heroes: hero count}
const ORDER_CHECKS = [
  [(o) => isObj(o), "order not an object"],
  [(o) => sameKeys(o, ORDER_KEYS), "order fields"],
  [(o) => ORDER_ACTS.includes(o.act), "bad act"],
  [(o, c) => isInt(o.hero) && o.hero >= 0 && o.hero < c.heroes, "bad hero"],
  [(o, c) => c.ids.has(o.ev), "no such event"],
  [(o, c) => (o.act === "hold" ? goodCell(c.w, o.cell) : o.cell === null), "bad cell"],
];
const EVENT_CHECKS = [
  [(e) => isObj(e), "event not an object"],
  [(e) => sameKeys(e, EVENT_KEYS) || sameKeys(e, EVENT_KEYS_AT), "event fields"],
  [(e) => !("at" in e) || (Array.isArray(e.at) && e.at.length === 2 && e.at.every(isInt)), "bad event at"],
  [(e, n) => isInt(e.id) && e.id >= 1 && e.id < n, "bad event id"],
  [(e) => typeof e.kind === "string", "bad event kind"],
  [(e) => isInt(e.by), "bad event by"],
  [(e) => isInt(e.hero) && e.hero >= 0, "bad event hero"],
  [(e) => isInt(e.t0) && e.t0 >= 0, "bad event t0"],
];
const whyOf = (checks, ...args) => {
  const bad = checks.find(([ok]) => !ok(...args));
  return bad ? bad[1] : null;
};

// the whole layer data d against a ghost and a hero count
const LAYER_CHECKS = [
  [(d) => isObj(d) && sameKeys(d, ["e", "n", "s"]), "layer fields"],
  [(d) => isInt(d.n) && d.n >= 1, "bad n"],
  [(d) => Array.isArray(d.e) && Array.isArray(d.s), "s/e not lists"],
  [(d, w, ghosts) => d.s.length === ghosts, "slot count"],
  [(d) => d.e.every(e => whyOf(EVENT_CHECKS, e, d.n) === null), "bad event"],
  [(d) => d.e.every((e, i) => i === 0 || d.e[i - 1].id < e.id), "event ids not ascending"],
  [(d, w, ghosts, heroes) => {
    const c = { w, ids: new Set(d.e.map(e => e.id)), heroes };
    return d.s.every(o => o === null || whyOf(ORDER_CHECKS, o, c) === null);
  }, "bad slot"],
];

const copyOrder = o => (o === null ? null : { ev: o.ev, act: o.act, cell: o.cell, hero: o.hero });
const copyEvent = e => ({ id: e.id, kind: e.kind, by: e.by, hero: e.hero, t0: e.t0,
                         ...("at" in e ? { at: e.at.slice() } : {}) });

const ordersLayer = {
  id: "orders", kind: "EVENT", deps: ["actors"], modes: ["conquest"],
  init(w){ w.layerState.orders = { n: 1, s: [], e: [] }; },
  serialize(w){
    const L = st(w), len = Math.max(L.s.length, w.ghosts.length);
    return { n: L.n, s: Array.from({ length: len }, (_, i) => copyOrder(L.s[i] ?? null)),
             e: L.e.map(copyEvent) };
  },
  check(w, d, all){
    const a = all && all.actors;
    const ghosts = a && Array.isArray(a.gh) ? a.gh.length : -1;
    const heroes = a && Array.isArray(a.he) ? a.he.length : 0;
    const why = whyOf(LAYER_CHECKS, d, w, ghosts, heroes);
    if (why !== null) throw new Error("restore: invalid layer orders: " + why);
  },
  restore(w, d){ w.layerState.orders = { n: d.n, s: d.s.map(copyOrder), e: d.e.map(copyEvent) }; },
  checksum(w){ return sumOf(ordersLayer.serialize(w)); },
};

// ---- the API (senders call only these) --------------------------------

const need = (w) => {
  const L = st(w);
  if (!L) throw new Error("ghost-orders: this world has no orders layer");
  return L;
};
const refuse = (what, why) => { throw new Error("ghost-orders: " + what + ": " + why); };

// a new live event; its id (from 1, never reused)
function newEvent(w, { kind, by, hero, at }){
  const L = need(w);
  const e = { id: L.n, kind, by, hero, t0: w.tick, ...(at === undefined ? {} : { at }) };
  const why = whyOf(EVENT_CHECKS, e, L.n + 1);
  if (why !== null) refuse("newEvent", why);
  L.n++;
  L.e.push(copyEvent(e));
  return e.id;
}

// ghost `ghost` takes `order` (replaces whatever it had: newer wins)
function give(w, ghost, order){
  const L = need(w);
  if (!isInt(ghost) || ghost < 0 || ghost >= w.ghosts.length) refuse("give", "bad ghost");
  const why = whyOf(ORDER_CHECKS, order,
                    { w, ids: new Set(L.e.map(e => e.id)), heroes: w.heroes.length });
  if (why !== null) refuse("give", why);
  while (L.s.length <= ghost) L.s.push(null);
  L.s[ghost] = copyOrder(order);
}

const orderOf = orderAt;

// ghost indices whose slot belongs to event evId, ascending
function members(w, evId){
  const L = st(w);
  if (!L) return [];
  return L.s.flatMap((o, i) => (o !== null && o.ev === evId ? [i] : []));
}

// clears every slot of event evId and removes the event
function endEvent(w, evId){
  const L = need(w);
  L.s = L.s.map(o => (o !== null && o.ev === evId ? null : o));
  L.e = L.e.filter(e => e.id !== evId);
}

// the live events of `kind`, ascending id
function events(w, kind){
  const L = st(w);
  return L ? L.e.filter(e => e.kind === kind) : [];
}

// ---- hooks --------------------------------------------------------------

function onTplSet(w, ghost){
  const L = st(w);
  if (L && ghost < L.s.length) L.s[ghost] = null;
}

// ---- the timers row (./tables.json, state ordersClock) ------------------

function ordersPrune(acc, { world: w }){
  const L = st(w);
  L.s = w.ghosts.map((g, i) => (g.eaten ? null : (L.s[i] ?? null)));
  return acc;
}

// is an ordered ghost after the event's hero (src/core/hunts.js)? A hold is a
// jaw of the pincer: its point closes the hero's way
const AFTER = Object.freeze({ chase: true, hold: true, flee: false });
const huntsByOrder = (w, g) => AFTER[orderAt(w, g.ci)?.act] === true;

export default {
  id: "ghost-orders", version: 1,
  layers: [ordersLayer],
  kinds: [],
  templates: [],
  hooks: { onTplSet },
  hunts: { obeying: huntsByOrder },
  tables,
  methods: mergeUnique("method", METHODS, { ordersPrune }),
  // hasOrders: the world has the orders layer (the state ordersClock)
  checks: mergeUnique("check", CHECKS, { hasOrders: w => st(w) !== null }),
};

export { ORDER_ACTS, newEvent, give, orderOf, members, endEvent, events };
