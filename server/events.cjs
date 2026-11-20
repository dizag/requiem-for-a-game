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

module.exports = { RelayEvents, NO_EVENTS };
