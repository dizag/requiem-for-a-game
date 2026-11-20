// profile-book.cjs — ProfileBook: the accounts' profiles in memory, each
// change to the store without waiting (putProfile; a failure is logged).
/* containers-login Task 5. A pid with a profile is an account; a guest
   never gets one (ensure is called only at login, Task 8). The Profile
   shape is store-data.cjs's: {lastSeen, stats: STATS -> int, history:
   [{code, x, y, kind, at}] (oldest first, newest historyKeep kept),
   achievements: [{id, at}]}. seen(pid) writes lastSeen at most once per
   seenStepMs; it is called only at an account's ident and at its socket's
   close, never from the lockstep path. */
"use strict";
const { STATS } = require("../store/store-data.cjs");

const zeroStats = () => Object.fromEntries(STATS.map((k) => [k, 0]));
const logErr = (e) => console.log("[профил] записът не мина — " + e.message);

class ProfileBook {
  constructor({ store, clock, seenStepMs, historyKeep, onStoreErr = logErr }) {
    this.store = store;             // the store port (putProfile)
    this.clock = clock;
    this.seenStepMs = seenStepMs;   // lastSeen is written at most this often
    this.historyKeep = historyKeep; // the newest history entries kept
    this.onStoreErr = onStoreErr;   // e -> a failed write's log line
    this.book = new Map();          // pid -> Profile
  }

  // the stored profiles ({pid: Profile}, store.loadProfiles), at the start
  load(map) {
    this.book = new Map(Object.entries(map || {}));
  }
  isAccount(pid) { return this.book.has(pid); }
  ensure(pid) {
    if (!this.book.has(pid)) {
      this.book.set(pid, { lastSeen: this.clock.now(), stats: zeroStats(), history: [], achievements: [] });
      this.save(pid);
    }
    return this.book.get(pid);
  }
  seen(pid) {
    const p = this.book.get(pid);
    if (!p) return;
    const now = this.clock.now();
    if (now - p.lastSeen < this.seenStepMs) return;
    p.lastSeen = now;
    this.save(pid);
  }
  bump(pid, stat, n = 1) { this.apply(pid, { bumps: { [stat]: n } }); }
  addHistory(pid, entry) { this.apply(pid, { history: entry }); }
  /* Task 6: one game event is one write — its bumps ({stat: n}; n a
     positive integer, else ignored: a bad count would fail isProfile and
     every later write) and its history entry ({code, x, y, kind}) */
  apply(pid, { bumps = {}, history = null }) {
    const p = this.book.get(pid);
    if (!p) return;
    const ok = Object.entries(bumps).filter(([k, n]) => STATS.includes(k) && Number.isInteger(n) && n > 0);
    for (const [k, n] of ok) p.stats[k] += n;
    if (history) this.push(p, history);
    if (ok.length || history) this.save(pid);
  }
  push(p, { code, x, y, kind }) {
    p.history.push({ code, x, y, kind, at: this.clock.now() });
    if (p.history.length > this.historyKeep) p.history.splice(0, p.history.length - this.historyKeep);
  }
  // a copy for its own socket only; null for a pid with no profile
  view(pid) {
    const p = this.book.get(pid);
    if (!p) return null;
    return structuredClone({ stats: p.stats, history: p.history, achievements: p.achievements,
                             lastSeen: p.lastSeen });
  }
  // the store port's methods are async: a failure is a rejection, logged
  save(pid) {
    this.store.putProfile(pid, structuredClone(this.book.get(pid))).catch(this.onStoreErr);
  }
}

module.exports = { ProfileBook };
