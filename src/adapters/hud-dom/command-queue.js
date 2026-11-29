// src/adapters/hud-dom/command-queue.js — the COMMAND panel's pending
// orders, no DOM (final review I1). The client's stamp takes only
// X_PER_TICK commands per tick, so a burst of presses cannot all go out at
// once. Every press already returns the ghost's whole current order (tpl,
// then its mod; or a tplClear), so the panel keeps only the latest one per
// ghost and sends it frame by frame until each command is accepted.
// pending = Map ghost -> [{k:"cmd", c}, ...] in send order (tpl before mod).

/** a send result counts as accepted unless it is falsy; undefined (a path
 *  that returns nothing) counts as accepted, as before */
const accepted = (r) => r === undefined || !!r;

/** a press's intents into pending: per ghost, the latest order replaces
 *  the one still waiting (tpl and mod, or a clear) */
function queueOrders(pending, out){
  const byGhost = new Map();
  for (const i of out){
    const g = i.c.ghost;
    if (!byGhost.has(g)) byGhost.set(g, []);
    byGhost.get(g).push(i);
  }
  for (const [g, list] of byGhost){
    pending.delete(g);                 // the latest goes to the back of the line
    pending.set(g, list);
  }
}

/** one frame: the first waiting ghost's commands in order, until one is
 *  refused (kept for the next frame, with everything after it); an
 *  accepted command leaves pending. A refused ghost goes to the back of
 *  the line, so one ghost refused every frame never starves the others.
 *  Returns how many went out. */
function flushOrders(pending, send){
  const first = pending.keys().next();
  if (first.done) return 0;
  const g = first.value, list = pending.get(g);
  let n = 0;
  while (list.length && accepted(send(list[0]))){ list.shift(); n++; }
  pending.delete(g);
  if (list.length) pending.set(g, list);   // refused: behind the others
  return n;
}

export { queueOrders, flushOrders, accepted };
