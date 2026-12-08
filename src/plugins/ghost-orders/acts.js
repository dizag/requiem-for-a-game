// ghost-orders/acts.js — the logic of an ordered ghost's answer (state
// machine Task 8): the checks and methods that ./tables.json names. The
// states (one per answer, exclusive, all under the base state "orderable":
// owned and not eaten) pick the method of the layer ghostOrder:
//   holdNear  hold, within GHOST_ROAM BFS steps of the point  -> -2 (roam)
//   holdEdge  hold, exactly one step past that ring          -> the first
//             neighbour (DIRS order) back inside (adjacent: the core takes it
//             even as a reverse, so a ghost never drifts off down a corridor)
//   holdFar   hold, farther                                  -> the point
//   chase*    chase, the hero alive: by the ghost's character
//             (./persona.js, ci mod 4; owner 2026-12-08: a group must not
//             walk in one file, and no ghost ever stops):
//     chaseRush     the rusher   -> the hero's cell
//     chaseFlank    the flanker  -> the corridor's end ahead of the hero
//     chaseCut      the cutter   -> the corridor's end behind the hero
//     chaseWilful   the wilful   -> a side corridor's end (else behind)
//             each at most PERSONA_AHEAD steps from the hero; a ghost that
//             close to the hero goes straight for it
//   fleeOn    flee, the hero alive  -> w.fleeCell(g, hero) (null = none)
// No state (no order, or a dead hero): no answer (null); ending the event is
// the sender's job. Each check and method gets (world, ghost); the order is
// the ghost's slot {ev, act, cell, hero} and its hero w.heroes[o.hero].
// Pure: no state change, no w.rnd(), no DOM, no time. Cheap: the core asks
// it at every decision and from the "ordered" state at every substep (speed
// layer); each BFS here is bounded by GHOST_ROAM + 1 steps.
import { bfs, key } from "../ghost-patrol/index.js";
import { DIRS } from "../../core/units.js";
import { ROAM } from "../../core/machine/ghost-aim.js";
import { cellOf, keyXY } from "../../core/machine/util.js";
import { PERSONA_CHECKS, leadCell } from "./persona.js";

const xy = m => { const c = cellOf(m); return [c.x, c.y]; };
const roam = w => w.numbers.GHOST_ROAM;

// ghost index i's order slot, or null
export function orderAt(w, i){
  const L = w.layerState && w.layerState.orders;
  return (L && L.s[i]) || null;
}
const slot = (w, g) => orderAt(w, g.ci);
const heroOf = (w, g) => w.heroes[slot(w, g).hero];
// BFS steps from the order's point, up to `depth`
const fromPoint = (w, o, depth) => bfs(w, ...keyXY(o.cell), null, depth);
const actIs = act => (w, g) => { const o = slot(w, g); return o !== null && o.act === act; };

export const CHECKS = Object.freeze({
  actHold: actIs("hold"),
  actChase: actIs("chase"),
  actFlee: actIs("flee"),
  // the ghost is within GHOST_ROAM BFS steps of its point
  nearPoint: (w, g) => bfs(w, ...xy(g), null, roam(w)).has(slot(w, g).cell),
  // the ghost is exactly one step outside that ring
  atRingEdge: (w, g) => fromPoint(w, slot(w, g), roam(w) + 1).get(key(...xy(g))) === roam(w) + 1,
  heroGone: (w, g) => { const h = heroOf(w, g); return !h || !h.alive; },
  ...PERSONA_CHECKS,
});

const of = fn => (acc, { world, subject }) => fn(world, subject);

export const METHODS = Object.freeze({
  orderRoam: of(() => ROAM),
  orderStepBack: of((w, g) => {
    const [gx, gy] = xy(g), ring = fromPoint(w, slot(w, g), roam(w));
    const d = DIRS.find(([dx, dy]) => ring.has(key(gx + dx, gy + dy)));
    return key(gx + d[0], gy + d[1]);
  }),
  orderGoToPoint: of((w, g) => slot(w, g).cell),
  orderHeroCell: of((w, g) => key(...xy(heroOf(w, g)))),
  orderFlankCell: of((w, g) => leadCell(w, g, heroOf(w, g), "flank")),
  orderCutCell: of((w, g) => leadCell(w, g, heroOf(w, g), "cut")),
  orderWilfulCell: of((w, g) => leadCell(w, g, heroOf(w, g), "wilful")),
  orderFleeCell: of((w, g) => w.fleeCell(g, heroOf(w, g))),
});
