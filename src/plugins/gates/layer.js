// plugins/gates/layer.js — the layer `gates`: who was met, who waits in
// which portal, and each portal's own clocks (queue.js).
/*   ships   ids of the heroes met since they came alive (sorted);
     guards  indexes of the ghosts met since the attempt began (sorted);
     line    who waits, in the order they came: {ship, id, gate, wait};
             gate = the portal's cell key, wait = ticks a guard
             was held back after its rest and the ships before it;
     at      {[gate]: {on, next, hold, calm}}, only the portals that are not
             fully at rest.
   Conquest family only: classic has no layer and hashes as before. */
import { sumOf } from "../../core/hash.js";

const st = (w) => (w.layerState && w.layerState.gates) || null;
const empty = () => ({ ships: [], guards: [], line: [], at: {} });

const isCount = (v) => Number.isInteger(v) && v >= 0;
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const ascending = (a) => a.every((v, i) => i === 0 || a[i - 1] < v);
const idList = (a) => Array.isArray(a) && a.every(isCount) && ascending(a);
const isWaiter = (e) => isObj(e) && typeof e.ship === "boolean" && [e.id, e.gate, e.wait].every(isCount);
const isClock = (g) => isObj(g) && (g.on === 0 || g.on === 1) && [g.next, g.hold, g.calm].every(isCount);

const VALID = Object.freeze([
  (d) => isObj(d),
  (d) => idList(d.ships) && idList(d.guards),
  (d) => Array.isArray(d.line) && d.line.every(isWaiter),
  (d) => isObj(d.at) && Object.entries(d.at).every(([k, g]) => isCount(Number(k)) && isClock(g)),
]);

const clock = ({ on, next, hold, calm }) => ({ on, next, hold, calm });
const copy = (d) => ({
  ships: d.ships.slice(), guards: d.guards.slice(),
  line: d.line.map(({ ship, id, gate, wait }) => ({ ship, id, gate, wait })),
  at: Object.fromEntries(Object.keys(d.at).sort((a, b) => a - b).map((k) => [k, clock(d.at[k])])),
});

const gatesLayer = {
  id: "gates", kind: "EVENT", deps: ["actors"], modes: ["conquest", "owned"],
  init(w){ w.layerState.gates = empty(); },
  serialize(w){ return copy(st(w)); },
  check(w, d){
    if (!VALID.every((ok) => ok(d))) throw new Error("restore: invalid layer gates");
  },
  restore(w, d){ w.layerState.gates = copy(d); },
  checksum(w){ return sumOf(gatesLayer.serialize(w)); },
};

// the page's restore: a conquest snap of before the portals gets the empty
// layer (everyone comes out of the centre portal once)
const addGates = (d) => (d && d.layers && d.layers.orders && !d.layers.gates
  ? { ...d, layers: { ...d.layers, gates: empty() } } : d);

export { st, empty, gatesLayer, addGates };
