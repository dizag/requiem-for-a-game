// src/app/audio/orders-of.js — the ghosts' live events (ambush, flee) of a
// world, for the sound watch: [{id, kind}], ids count up and are never
// reused (ghost-orders). A read only; no world state is touched and no
// random number is drawn. A world without the orders layer has none.
const NONE = Object.freeze([]);

export function ordersOf(w){
  const o = w && w.layerState && w.layerState.orders;
  return o && Array.isArray(o.e) ? o.e.map((e) => ({ id: e.id, kind: e.kind })) : NONE;
}
