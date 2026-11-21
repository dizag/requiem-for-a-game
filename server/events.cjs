// events.cjs — RelayEvents: a small synchronous event bus (observer). A lower
// class emits; a higher one subscribes in the composition root (net-server.js),
// so the two never call each other directly.
"use strict";

class RelayEvents {
  constructor() { this._subs = new Map(); }   // name -> [fn] in subscription order

  on(name, fn) {
    if (!this._subs.has(name)) this._subs.set(name, []);
    this._subs.get(name).push(fn);
  }

  // every listener of `name`, now, in the order they subscribed
  emit(name, ...args) {
    const fns = this._subs.get(name);
    if (!fns) return;
    for (const fn of fns.slice()) fn(...args);
  }
}

// a bus with no listeners: a class built alone (a test) emits into nothing
const NO_EVENTS = Object.freeze({ on() {}, emit() {} });

/* Economy Task 7 (preflight F5): a player took seat `seat` of the running
   room r — a wake, a hot seat taken in the round, or the round's start.
   Never a resume. The seat is live when it fires: a listener may stamp. */
const emitJoined = (events, r, seat, ws) => events.emit("joined", { r, seat, cid: ws.cid, ws });

module.exports = { RelayEvents, NO_EVENTS, emitJoined };
