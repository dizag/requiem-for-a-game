// admin-guard.cjs — AdminGuard: the admin login's backoff across sockets.
// A wrong password counts against its client address (the same key as the
// /ident limiter: X-Forwarded-For's first hop behind nginx) and against all
// clients together:
//   - a client past freeTries wrong ones waits backoffMs, doubled for each
//     further wrong one, at most backoffMaxMs; a right one clears it;
//   - globalPerMin wrong ones from everyone in a minute lock the login for
//     everyone globalLockMs;
//   - a client's count is forgotten forgetMs after its last wrong one.
// blocked(key) is true while that client (or everyone) waits.
/* Final fix wave I3: AdminFeed's own limit is per socket (ADMIN_TRIES, then
   close), so a reconnect started over. The numbers are relay numbers
   (src/config/relay-numbers.cjs); the clock comes in. State per instance. */
"use strict";
const N = require("../../src/config/relay-numbers.cjs");

const WINDOW_MS = 60000;

class AdminGuard {
  constructor({ clock, freeTries = N.ADMIN_FAIL_FREE, backoffMs = N.ADMIN_BACKOFF_MS,
                backoffMaxMs = N.ADMIN_BACKOFF_MAX_MS, globalPerMin = N.ADMIN_GLOBAL_PER_MIN,
                globalLockMs = N.ADMIN_GLOBAL_LOCK_MS, forgetMs = N.ADMIN_FORGET_MS }) {
    this.clock = clock;               // { now }
    this.freeTries = freeTries;
    this.backoffMs = backoffMs;
    this.backoffMaxMs = backoffMaxMs;
    this.globalPerMin = globalPerMin;
    this.globalLockMs = globalLockMs;
    this.forgetMs = forgetMs;
    this.byKey = new Map();           // key -> { n: wrong ones, at: the last, until }
    this.window = { at: 0, n: 0 };    // everyone's wrong ones this minute
    this.allUntil = 0;                // everyone waits until then
    this.sweptAt = 0;
  }

  blocked(key) {
    const now = this.clock.now();
    this.sweep(now);
    const e = this.byKey.get(key);
    return now < this.allUntil || (!!e && now < e.until);
  }

  fail(key) {
    const now = this.clock.now();
    const e = this.byKey.get(key) || { n: 0, at: now, until: 0 };
    e.n++; e.at = now;
    const over = e.n - this.freeTries;
    if (over >= 0) e.until = now + Math.min(this.backoffMaxMs, this.backoffMs * 2 ** Math.min(over, 30));
    this.byKey.set(key, e);
    if (now - this.window.at >= WINDOW_MS) this.window = { at: now, n: 0 };
    if (++this.window.n >= this.globalPerMin) this.allUntil = now + this.globalLockMs;
  }

  ok(key) { this.byKey.delete(key); }

  // the counts of clients quiet forgetMs go, once a minute, so the map stays small
  sweep(now) {
    if (now - this.sweptAt < WINDOW_MS) return;
    this.sweptAt = now;
    for (const [k, e] of this.byKey) if (now - e.at >= this.forgetMs && now >= e.until) this.byKey.delete(k);
  }
}

module.exports = { AdminGuard };
