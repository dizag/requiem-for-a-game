// write-budget.cjs — WriteBudget: the Firestore doc writes of one UTC day.
// take(n) books n writes, or returns false when they would pass max (nothing
// booked); the count starts again at UTC midnight. One log line when the
// day's writes reach warnPct % of max, one when a take is first refused.
/* containers-login Task 9 (FS_DAILY_WRITES, FS_WARN_PCT in relay-numbers.cjs,
   passed in by the caller). */
"use strict";

const DAY_MS = 86400000;

class WriteBudget {
  constructor({ max, warnPct, clock, log }) {
    this.max = max;
    this.warnAt = Math.ceil(max * warnPct / 100);
    this.clock = clock;   // now() in ms
    this.log = log;
    this.day = null;
    this.used = 0;
    this.warned = false;
    this.refused = false;
  }

  take(n) {
    this.rollDay();
    if (this.used + n > this.max) {
      if (!this.refused) this.log("store: daily write budget spent (" + this.max + "); writes wait for the next UTC day");
      this.refused = true;
      return false;
    }
    this.used += n;
    if (!this.warned && this.used >= this.warnAt) {
      this.warned = true;
      this.log("store: " + this.used + " of " + this.max + " daily writes used");
    }
    return true;
  }

  rollDay() {
    const day = Math.floor(this.clock.now() / DAY_MS);
    if (day === this.day) return;
    this.day = day;
    this.used = 0;
    this.warned = false;
    this.refused = false;
  }
}

module.exports = { WriteBudget };
