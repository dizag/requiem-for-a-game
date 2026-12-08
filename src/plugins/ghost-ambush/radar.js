// radar.js — ghost-command Task 3: the bait's radar. The radar is the maze's,
// not one ghost's, so its only state is the layer radar {restUntil}: the tick
// before which it is quiet (-1 at the start). Serialized, checked, restored
// and in the checksum, like ghost-orders' layer.
// Each owned tick (after the events: index.js ambushTick), the guards in
// SPRING all hold -> a foreign hero (nearestIntruder: the owner and a paid
// passer are ignored) within BAIT_RADAR path cells of the bait: one event
// kind "bait" (by -1: no commander), and every living ghost (free, patrol or
// old template alike) gets an order in ghost-orders' slot beside its
// template (never touching it): the nearest free ghosts hold the exits around
// the bait (pointSpots), the rest chase. The event ends in rules.js like the
// ambush; its end sets restUntil = w.tick + AMBUSH_REST here.
// No w.rnd(), no DOM, no time.
import { sumOf } from "../../core/hash.js";
import { newEvent, give, events } from "../ghost-orders/index.js";
import { nearestIntruder } from "../ghost-patrol/index.js";
import { baitOf } from "../artifacts/bait.js";
import { pointSpots, assignPincer } from "./pincer.js";

const st = w => (w.layerState && w.layerState.radar) || null;
const isInt = Number.isInteger;
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const VALID = Object.freeze([
  d => isObj(d),
  d => Object.keys(d).length === 1 && Object.hasOwn(d, "restUntil"),
  d => isInt(d.restUntil) && d.restUntil >= -1,
]);

const radarLayer = {
  id: "radar", kind: "EVENT", deps: ["actors"], modes: ["conquest"],
  init(w){ w.layerState.radar = { restUntil: -1 }; },
  serialize(w){ return { restUntil: st(w).restUntil }; },
  check(w, d){
    if (!VALID.every(ok => ok(d))) throw new Error("restore: invalid layer radar");
  },
  restore(w, d){ w.layerState.radar = { restUntil: d.restUntil }; },
  checksum(w){ return sumOf(radarLayer.serialize(w)); },
};

// the rest starts now (no layer: nothing to rest)
const REST = {
  true: w => { st(w).restUntil = w.tick + w.numbers.AMBUSH_REST; },
  false: () => undefined,
};
const restRadar = w => REST[st(w) !== null](w);

const living = w => w.ghosts.flatMap((g, i) => (g.eaten ? [] : [i]));
const hasOrders = w => !!(w.layerState && w.layerState.orders);

// the guards, in order; each gets (w, bait) and returns a truthy value
const SPRING = Object.freeze([
  (w, b) => b !== null && hasOrders(w) && st(w) !== null,
  (w) => w.tick >= st(w).restUntil,
  (w) => events(w, "bait").length === 0,
  (w) => events(w, "flee").length === 0,       // a running flee is never overwritten
  (w) => living(w).length > 0,
  // a hero on power does not spring it
  (w, b) => { const n = nearestIntruder(w, b.x, b.y, w.numbers.BAIT_RADAR); return n && n.h.pow <= 0 ? n : null; },
]);

function spring(w, b, n){
  const ev = newEvent(w, { kind: "bait", by: -1, hero: n.h.id, at: [b.x, b.y] });
  const plan = assignPincer(w, pointSpots(w, b.x, b.y), living(w), -1);
  for (const r of plan) give(w, r.ghost, { ev, act: r.act, cell: r.cell, hero: n.h.id });
}

// the last guard's answer is the intruder; any failing guard stops the rest
const intruder = (w, b) => SPRING.reduce((a, g) => (a === null ? null : g(w, b) || null), true);
export function tickRadar(w){
  const b = baitOf(w);
  const n = intruder(w, b);
  if (n) spring(w, b, n);
}

export { radarLayer, restRadar };
