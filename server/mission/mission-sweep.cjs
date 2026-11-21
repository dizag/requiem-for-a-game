// mission-sweep.cjs — MissionSweep: every `every` ms the relay looks at the
// open missions' clocks (economy plan, Task 11). Past its deadline (until)
// a mission ends "expired" wherever it is (MissionCarry.expire); a package
// in hand past handUntil (the carrier left a maze alive and joined none in
// time, pre-flight F6) drops in its room (MissionCarry.handOver).
/* The timer is started by the composition root (Task 12), not here. */
"use strict";

// the first rule a mission meets at `now` decides its step
const RULES = Object.freeze([
  { due: (m, now) => m.until <= now, step: (carry, m) => carry.expire(m) },
  { due: (m, now) => m.where === "hand" && m.handUntil !== null && m.handUntil <= now,
    step: (carry, m) => carry.handOver(m) },
]);

class MissionSweep {
  constructor({ book, carry, clock, every }) {
    this.book = book;               // MissionBook
    this.carry = carry;             // MissionCarry (expire, handOver)
    this.clock = clock;             // { now, setInterval, clearInterval }
    this.every = every;             // ms between two sweeps
    this.timer = null;
  }

  // economy Task 12: a second start keeps the one timer (stop clears it)
  start() {
    if (this.timer) return;
    this.timer = this.clock.setInterval(() => this.sweep(this.clock.now()), this.every);
    this.timer.unref();
  }
  stop() { if (this.timer) this.clock.clearInterval(this.timer); this.timer = null; }

  sweep(now) {
    if (!this.book.loaded) return;
    for (const m of this.book.open()) {
      const rule = RULES.find((x) => x.due(m, now));
      if (rule) rule.step(this.carry, m);
    }
  }
}

module.exports = { MissionSweep };
