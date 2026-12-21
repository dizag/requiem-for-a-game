// record-queue.cjs — RecordQueue: the player records' writes, coalesced by
// key and written behind, each doc booked on the shared daily WriteBudget.
//   add(key, doc)  queues doc (a newer doc of the same key replaces it);
//   flush()        books one write per queued doc with budget.take(1, kindOf(doc)):
//                  refused + "guest"  -> the doc is dropped, dropped++;
//                  refused + other    -> the doc stays for the next flush;
//                  taken              -> write(key, doc); a write that rejects
//                                        is refunded and kept (unless a newer
//                                        doc of the key came meanwhile);
//   kindOf         "guest" stays guest; any other answer books as "account";
//   start()        flushes every flushMs (clock.setTimeout);
//   stop()         stops the timer, then one last flush.
// Flushes run one at a time; a flush that throws rejects its own caller only
// (logged once), the next flush runs as usual. Logs carry no doc content.
/* players-admin Task 4 (constraints: the guest reserve holds; a refused
   account write is never lost). */
"use strict";

// a refused take: kind -> what happens to the doc ("guest" drops, others wait)
const ON_REFUSED = {
  guest: (q, key) => { q.pending.delete(key); q.dropped++; },
};
const keep = () => {};
// kindOf's answer -> the budget kind (only "guest" is capped below the reserve)
const KIND = { guest: "guest" };
const kindOfAnswer = (k) => KIND[k] || "account";

class RecordQueue {
  constructor({ write, budget, kindOf, flushMs, clock, log }) {
    this.write = write;     // (key, doc) -> Promise
    this.budget = budget;   // WriteBudget: take(n, kind), refund(n)
    this.kindOf = kindOf;   // doc -> "guest" | "account"
    this.flushMs = flushMs;
    this.clock = clock;
    this.log = log;
    this.pending = new Map();
    this.dropped = 0;
    this.failing = false;
    this.running = Promise.resolve();
    this.timer = null;
    this.started = false;
  }

  add(key, doc) { this.pending.set(key, doc); }

  flush() {
    const p = this.running.then(() => this.drain());
    this.running = p.catch((e) => this.log("players: record flush failed: " + e.message));
    return p;
  }

  async drain() {
    for (const [key, doc] of [...this.pending]) {
      const kind = kindOfAnswer(this.kindOf(doc));
      if (!this.budget.take(1, kind)) { (ON_REFUSED[kind] || keep)(this, key); continue; }
      this.pending.delete(key);
      try {
        await this.write(key, doc);
        this.failing = false;
      } catch (e) {
        this.budget.refund(1);
        if (!this.pending.has(key)) this.pending.set(key, doc);
        if (!this.failing) this.log("players: record write failed, retrying at the next flush: " + e.message);
        this.failing = true;
      }
    }
  }

  start() {
    this.started = true;
    this.schedule();
  }

  schedule() {
    if (!this.started) return;
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      this.flush().catch(() => {}).finally(() => this.schedule());   // logged by flush's chain
    }, this.flushMs);
    if (this.timer && this.timer.unref) this.timer.unref();
  }

  stop() {
    this.started = false;
    if (this.timer) this.clock.clearTimeout(this.timer);
    this.timer = null;
    return this.flush();
  }
}

module.exports = { RecordQueue };
