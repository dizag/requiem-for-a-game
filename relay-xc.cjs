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

module.exports = { targetOf };
