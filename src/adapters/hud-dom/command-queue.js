// src/adapters/hud-dom/command-queue.js — the COMMAND panel's pending
// orders, no DOM (final review I1). The client's stamp takes only
// X_PER_TICK commands per tick, so a burst of presses cannot all go out at
// once. Every press already returns the ghost's whole current order (tpl,
// then its mod; or a tplClear), so the panel keeps only the latest one per
// ghost (the bait intents, no ghost, wait under their kind) and sends it frame by frame until each command is accepted.
// pending = Map ghost -> [{k:"cmd", c}, ...] in send order (tpl before mod).

/** a send result counts as accepted unless it is falsy; undefined (a path
 *  that returns nothing) counts as accepted, as before */
const accepted = (r) => r === undefined || !!r;

/** the queue key of an intent: its ghost for a ghost command, else its own
 *  kind (the bait intents have no ghost: the latest one replaces the last) */
const keyOf = (i) => (i.c ? i.c.ghost : i.k);

/** a press's intents into pending: per key, the latest order replaces the
 *  one still waiting (tpl, or a clear; one bait intent) */
function queueOrders(pending, out){
  const byKey = new Map();
  for (const i of out){
    const k = keyOf(i);
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(i);
  }
  for (const [k, list] of byKey){
    pending.delete(k);                 // the latest goes to the back of the line
    pending.set(k, list);
  }
}

/** one frame: every waiting key's commands in order, all in this frame,
 *  until one is refused: it stays with everything after it, goes to the
 *  back of the line (a key refused every frame never starves the others)
 *  and nothing more is sent this frame. An accepted command leaves
 *  pending. Returns how many went out. */
function flushOrders(pending, send){
  let n = 0;
  for (const [k, list] of [...pending]){
    while (list.length && accepted(send(list[0]))){ list.shift(); n++; }
    pending.delete(k);
    if (list.length){ pending.set(k, list); break; }   // refused: behind the others
  }
  return n;
}

export { queueOrders, flushOrders, accepted };
