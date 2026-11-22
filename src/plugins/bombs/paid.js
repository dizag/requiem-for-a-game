// bombs/paid.js — economy plan 2026-11-21, Task 3: the hero's box stock and
// paid bombs (the bombs layer's `stock` and `paid`), split out of index.js.
// paidOf / setPaid / addPaid are re-exported by index.js; the mission
// plugin's kit / give write paid bombs only through them (pre-flight F20).
// A drop spends the box stock first, then paid (spendOne); a paid spend
// reports {k:"spent", seat, item:"bomb", ref:"bomb"}.
// Pure: no DOM, no Math.random, no time.
import { CATALOG } from "../artifacts/catalog.js";

// the bombs layer state, null without the layer (a world built without the
// plugin)
const st = w => (w.layerState && w.layerState.bombs) || null;
// the hero's bombs; no layer or no entry (a new seat) = 0
const NO_STOCK = 0;
const stockOf = (w, h) => (st(w) ? st(w).stock[h.id] : undefined) ?? NO_STOCK;
// the hero's paid bombs; no layer or no entry = 0
const paidOf = (w, h) => (st(w) ? st(w).paid[h.id] : undefined) ?? NO_STOCK;
// box and paid bombs together (armed, the caps, the HUD count)
const totalOf = (w, h) => stockOf(w, h) + paidOf(w, h);
// by "the count is above 0": stored, or no entry (one shape for "none")
const PUT_PAID = {
  true:  (s, id, n) => { s.paid[id] = n; },
  false: (s, id) => { delete s.paid[id]; },
};
const putPaid = (s, id, n) => PUT_PAID[n > NO_STOCK](s, id, n);
// by "the world runs the layer": a world without it has nothing to write
const WITH_LAYER = {
  true:  (fn) => fn(),
  false: () => NO_STOCK,
};
// kit: the hero's paid bombs set to n (absolute; the relay checked n)
function setPaid(w, h, n){
  WITH_LAYER[st(w) !== null](() => putPaid(st(w), h.id, n));
}
// give: n more paid bombs, capped so that stock + paid <= the catalog's
// bombs max (artifacts T1: was bombs.max);
// returns the cut part (0 when all of it landed, or without the layer)
function addPaid(w, h, n){
  return WITH_LAYER[st(w) !== null](() => {
    const room = Math.max(CATALOG.types.bombs.max - totalOf(w, h), NO_STOCK);
    const add = Math.min(n, room);
    putPaid(st(w), h.id, paidOf(w, h) + add);
    return n - add;
  });
}
// a report for the relay (Task 5's w.reports; none yet: dropped, as the
// mission plugin does)
const report = (w, r) => { (w.reports ?? []).push(r); };
// by "the hero has a box bomb": which pile a drop spends
const SPEND = {
  true:  (w, h) => { st(w).stock[h.id] = stockOf(w, h) - PER_DROP; },
  false: (w, h) => {
    putPaid(st(w), h.id, paidOf(w, h) - PER_DROP);
    report(w, { k: "spent", seat: h.id, item: "bomb", ref: "bomb" });
  },
};
// one drop spends one bomb
const PER_DROP = 1;
// a drop takes one bomb off the right pile (SPEND)
const spendOne = (w, h) => SPEND[stockOf(w, h) > NO_STOCK](w, h);

export { st, NO_STOCK, stockOf, paidOf, totalOf, setPaid, addPaid, spendOne };
