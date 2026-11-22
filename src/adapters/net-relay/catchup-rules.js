// src/adapters/net-relay/catchup-rules.js — the small shared rules of the
// catch-up: the conquest auto-start, the two forms of a seat's out window,
// the tl kind of an old 1/0 line, and the bundle cut at C.
/* Conquest (phase A): after a failed attempt the core resets itself to
   "ready" and does not spend ticks there; the player's page starts the
   next attempt at that same tick (pac-net.js netStartAttempt). Every
   replay of the stream therefore starts a conquest world it finds in
   "ready" before the next frame — the length of the wait never enters
   the stream. Classic: w.cq is null, nothing changes. */
function cqAutoStart(w) { if (w && w.cq && w.state === "ready") w.start(); }

// unpackRules = двете форми на изходния „out". Двойката [seat, from] е
// ОТВОРЕН прозорец (край не се знае); тройката [seat, from, to] е
// ЗАТВОРЕН — героят се връща на `to`. Повторно отвореният прозорец
// (жив V) изтрива предишния край — като vacant() по страницата.
// net §6.7: a tl kind is the kind itself; an old line's 1/0 is in/out
function kindOf(v) { return typeof v === "string" ? v : (v ? "in" : "out"); }
function unpackRules(list) {
  const out = new Map(), outTo = new Map();
  for (const e of (list || [])) {
    if (!e || e.length < 2) continue;
    out.set(e[0], e[1]);
    if (e.length > 2 && e[2] != null) outTo.set(e[0], e[2]);
    else outTo.delete(e[0]);
  }
  return { out: out, outTo: outTo };
}

// splitBundle(msg) -> {bundle, later}: the relay's bundle (a {t:"C"} with
// T0/C/snap/tail/out/tl/hs and, in a rules room, cmds [[tick, seat, c]])
// cut at C. bundle.cmds keeps the commands BELOW C (the app replays them
// with the tail); later = the commands at ticks >= C as [tick, seat, c],
// which the adapter delivers through onTick when it reaches those ticks.
function splitBundle(msg) {
  const all = Array.isArray(msg.cmds) ? msg.cmds : [];
  const bundle = Object.assign({}, msg);
  bundle.cmds = all.filter(e => e[0] < msg.C);
  return { bundle: bundle, later: all.filter(e => e[0] >= msg.C) };
}

export { cqAutoStart, kindOf, unpackRules, splitBundle };
