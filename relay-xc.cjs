"use strict";
// relay-xc.cjs — world-map final review: whom an owner command (XC) names.
// A pure module: no I/O, no time.
//
// targetOf(c) -> the seat the command acts on, or null. A seat a command
// targets never carries that command (it could hold it back unstamped):
// the relay hands it to another live seat, or stamps it itself when the
// target is the only live seat (net-server.js carryXC). One row per
// command kind that names a seat; a kind not listed targets none.
const TARGET = {
  truceOff: (c) => c.seat,          // the transit whose truce ends (R14)
};
const own = Object.prototype.hasOwnProperty;

function targetOf(c) {
  if (!c || typeof c !== "object" || typeof c.k !== "string" || !own.call(TARGET, c.k)) return null;
  const s = TARGET[c.k](c);
  return Number.isInteger(s) && s >= 0 ? s : null;
}

// aimedAt(xcs, seat) -> the queued XC entries ({target}) that act on
// `seat`. When the seat's transit ends, these die with it (net-server.js
// endTransit): whoever takes the seat next is not their target.
function aimedAt(xcs, seat) {
  const out = [];
  if (xcs) for (const e of xcs) if (e && e.target === seat) out.push(e);
  return out;
}

// aimOk(c, transits) -> may the command be queued now? One that names a
// seat needs a transit on that seat now (transits: the room's Map seat ->
// record); one that names none always may. Else the owner hears ok:false
// and nothing waits for whoever takes the seat later.
function aimOk(c, transits) {
  const s = targetOf(c);
  return s === null || (!!transits && typeof transits.has === "function" && transits.has(s));
}

module.exports = { targetOf, aimedAt, aimOk };
