// write-budget.cjs — WriteBudget: the Firestore doc writes of one UTC day.
// take(n, kind) books n writes, or returns false when they would pass the
// cap of that kind (nothing booked); the count starts again at UTC midnight.
// One log line when the day's writes reach warnPct % of max, one when a take
// of a kind is first refused.
/* containers-login Task 9 (FS_DAILY_WRITES, FS_WARN_PCT in relay-numbers.cjs,
   passed in by the caller). Final fix wave I1: reservePct % of max is kept
   for account docs — a "guest" take stops at max minus that share (all the
   writes of the day counted), an "account" take (the default) may use all
   of max, so guests alone can never spend the day. M4: refund(n) gives
   back a booked batch whose commit failed (today's only). */
"use strict";

const DAY_MS = 86400000;

class WriteBudget {
  constructor({ max, warnPct, reservePct = 0, clock, log }) {
    this.max = max;
    this.warnAt = Math.ceil(max * warnPct / 100);
    this.clock = clock;   // now() in ms
    this.log = log;
    // kind -> the most writes of the day a take of that kind may reach
    this.capOf = { account: max, guest: max - Math.ceil(max * reservePct / 100) };
    this.day = null;
    this.used = 0;
    this.warned = false;
    this.refused = new Set();   // the kinds refused today (their line is logged)
  }

  take(n, kind = "account") {
    this.rollDay();
    if (this.used + n > this.capOf[kind]) {
      if (!this.refused.has(kind)) this.log("store: daily write budget spent (" + this.used + " of " + this.max + ", " + kind + " docs); writes wait for the next UTC day");
      this.refused.add(kind);
      return false;
    }
    this.used += n;
    if (!this.warned && this.used >= this.warnAt) {
      this.warned = true;
      this.log("store: " + this.used + " of " + this.max + " daily writes used");
    }
    return true;
  }

  // a booked batch that was never written: its writes come back (today's)
  refund(n) {
    if (this.day !== Math.floor(this.clock.now() / DAY_MS)) return;
    this.used = Math.max(0, this.used - n);
  }

  rollDay() {
    const day = Math.floor(this.clock.now() / DAY_MS);
    if (day === this.day) return;
    this.day = day;
    this.used = 0;
    this.warned = false;
    this.refused.clear();
  }
}

module.exports = { WriteBudget };
