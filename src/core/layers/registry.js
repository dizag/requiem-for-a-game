// registry — the layer set of one maze. createLayerSet(extraLayers) orders
// the five base layers plus any plugin layers by the net-layers.js rule:
// deps first (in rounds of ready layers), then kind STATIC→DERIVED→EVENT→
// LIVE, then id. Duplicate id, unknown kind/dep or a cycle throws.
//
// Layer module: {id, kind, deps, fields?, init(w, opts), serialize(w),
// check?(w, json, all), restore(w, json), checksum(w) -> uint32 | null}
// (null: a plugin layer kept out of sums/wireHash, net §6.3); `all` is the
// whole snapshot's layer map, for a check that must cross layers (B0 T10). Layer data lives
// in w.layerState[id]; `fields` become get/set accessors on w (the facade),
// so old code that reads or reassigns w.dots etc. reaches the layer storage.
import * as terrain from "./terrain.js";
import * as pickups from "./pickups.js";
import * as actors from "./actors.js";
import * as effects from "./effects.js";
import * as ownership from "./ownership.js";

const KIND_ORDER = { STATIC: 0, DERIVED: 1, EVENT: 2, LIVE: 3 };
const BASE = [terrain, pickups, actors, effects, ownership];

function order(layers){
  const byId = new Map();
  for (const s of layers){
    if (byId.has(s.id)) throw new Error("дуплиран лейър " + s.id);
    if (!(s.kind in KIND_ORDER))
      throw new Error("лейър " + s.id + " е с непознат kind " + s.kind);
    byId.set(s.id, s);
  }
  for (const s of layers)
    for (const d of (s.deps || []))
      if (!byId.has(d)) throw new Error("лейър " + s.id + " зависи от непознат " + d);
  const done = new Set(), out = [];
  while (out.length < byId.size){
    const ready = [...byId.values()]
      .filter(s => !done.has(s.id) && (s.deps || []).every(d => done.has(d)))
      .sort((a, b) => (KIND_ORDER[a.kind] - KIND_ORDER[b.kind]) ||
                      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    if (!ready.length){
      const stuck = [...byId.values()].filter(s => !done.has(s.id)).map(s => s.id);
      throw new Error("цикъл в веригата: " + stuck.join(","));
    }
    for (const s of ready){ out.push(s); done.add(s.id); }
  }
  return out;
}

function createLayerSet(extraLayers = []){
  const list = order([...BASE, ...extraLayers]);
  const byId = Object.fromEntries(list.map(l => [l.id, l]));
  // net §6.3: the non-base layers with a checksum, sorted by id (wireHash)
  const wireIds = extraLayers.filter(l => l.checksum !== null).map(l => l.id).sort();
  return {
    list, byId, wireIds,
    // allocates storage and installs the facade accessors on w
    init(w, opts){
      if (!w.layerState) Object.defineProperty(w, "layerState", { value: {} });
      for (const l of list){
        l.init(w, opts || {});
        for (const f of (l.fields || []))
          Object.defineProperty(w, f, {
            get(){ return w.layerState[l.id][f]; },
            set(v){ w.layerState[l.id][f] = v; },
            enumerable: true, configurable: false,
          });
      }
    },
    serialize(w){
      const out = {};
      for (const l of list) out[l.id] = l.serialize(w);
      return out;
    },
    // every check first, then every restore: a refused snapshot leaves w as it was.
    // The snapshot's layer ids must be exactly this set's: a missing one or one
    // this set does not know (e.g. a plugin layer the world was built without)
    // is refused.
    restore(w, json){
      if (!json || typeof json !== "object") throw new Error("restore: снап без пластове");
      for (const k of Object.keys(json))
        if (!Object.hasOwn(byId, k)) throw new Error("restore: непознат пласт " + k);
      for (const l of list)
        if (!(l.id in json)) throw new Error("restore: снап без пласт " + l.id);
      for (const l of list) if (l.check) l.check(w, json[l.id], json);
      for (const l of list) l.restore(w, json[l.id]);
    },
    sums(w){
      const out = {};
      for (const l of list) if (l.checksum !== null) out[l.id] = l.checksum(w) >>> 0;
      return out;
    },
  };
}

export { createLayerSet, KIND_ORDER };
