// rate-limiter.cjs — RateLimiter: at most perMin calls per key (a remote
// address) in each minute window. State per instance; the clock comes in.
"use strict";

const WINDOW_MS = 60000;

class RateLimiter {
  constructor({ clock, perMin }) {
    this.clock = clock;       // { now }
    this.perMin = perMin;     // calls allowed per key per window
    this.seen = new Map();    // key -> { at: window start, n }
    this.sweptAt = 0;
  }

  allow(key) {
    const now = this.clock.now();
    this.sweep(now);
    let e = this.seen.get(key);
    if (!e || now - e.at >= WINDOW_MS) { e = { at: now, n: 0 }; this.seen.set(key, e); }
    e.n++;
    return e.n <= this.perMin;
  }
  // old windows are dropped once a window, so the map stays small
  sweep(now) {
    if (now - this.sweptAt < WINDOW_MS) return;
    this.sweptAt = now;
    for (const [k, e] of this.seen) if (now - e.at >= WINDOW_MS) this.seen.delete(k);
  }
}

module.exports = { RateLimiter };
