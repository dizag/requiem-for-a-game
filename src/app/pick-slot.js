// src/app/pick-slot.js — owner 2026-12-08: a backpack slot is chosen
// directly (a tap on it), not by stepping one slot at a time. The wire has
// only "next" (units.js INTENT code 5, core untouched), so a direct pick
// is that many "next" codes: from the selected slot round to the wanted one.
// Pure: no DOM, no time.
import { NET_Q_MAX } from "./loop-rules.js";

const whole = (v) => Number.isInteger(v) && v >= 0;

/** How many "next" codes move the selection from slot `from` to slot `to`
 *  in a pack of `n` slots (0 = already there, or a bad / stale pick). */
export function nextsTo(from, to, n){
  if (!whole(n) || n < 2 || !whole(to) || to >= n) return 0;
  const f = whole(from) && from < n ? from : 0;
  return Math.min((to - f + n) % n, NET_Q_MAX);
}
