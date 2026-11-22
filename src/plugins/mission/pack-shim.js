// pack-shim.js — T9 replaces. Artifacts Task 7: the bombs plugin (its paid
// bombs) is gone; the relay's kit / give still carry a bombs count, which
// now lands in the hero's pack as the artifacts catalog's "bombs" slot.
//   setPaid(w, h, n): the hero's bombs slot holds n (absolute, capped at the
// row's max); addPaid(w, h, n) -> the part cut by the max. A world without
// the artifacts layer has nothing to write (0 cut).
// Pure: no DOM, no Math.random, no time.
"use strict";

import { CATALOG } from "../artifacts/catalog.js";
import { addTo, clampSel } from "../artifacts/pack.js";
import { artOf } from "../artifacts/layer.js";

const BOMBS = "bombs";
const NOTHING = 0;

// by "the world runs the artifacts layer"
const WITH_LAYER = {
  true:  (fn) => fn(),
  false: () => NOTHING,
};
// by "the hero ends with slots or already had an entry": stored; else no
// entry (one shape for "none", as the old paid bombs: a kit of 0 on a new
// seat writes nothing, so every peer's checksum stays the same)
const PUT = {
  true:  (s, id, slots) => {
    s.pack[id] = slots;
    s.sel[id] = clampSel(slots, s.sel[id] ?? 0);
  },
  false: () => undefined,
};
const store = (s, id, slots) => PUT[slots.length > NOTHING || Object.hasOwn(s.pack, id)](s, id, slots);
// the hero's slots (a copy of the list; none: empty), its entry untouched
const slotsOf = (s, id) => [...(s.pack[id] ?? [])];

function setPaid(w, h, n){                      // T9 replaces
  WITH_LAYER[artOf(w) !== null](() => {
    const s = artOf(w);
    const p = slotsOf(s, h.id).filter((x) => x.type !== BOMBS);
    addTo(p, CATALOG, BOMBS, n);
    store(s, h.id, p);
  });
}

function addPaid(w, h, n){                      // T9 replaces
  return WITH_LAYER[artOf(w) !== null](() => {
    const s = artOf(w);
    const p = slotsOf(s, h.id);
    const cut = addTo(p, CATALOG, BOMBS, n);
    store(s, h.id, p);
    return cut;
  });
}

export { setPaid, addPaid };
