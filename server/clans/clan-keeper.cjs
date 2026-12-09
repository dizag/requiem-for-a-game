// clan-keeper.cjs — ClanKeeper: the clans' record in memory, written behind
// (at most once per saveMs, never on the message path). It gives the clan
// desk its store port (statePort), the CID table (ids) and the delivered
// packages per pseudonym. A record that cannot be read leaves the keeper
// broken: nothing is ever written over it.
"use strict";
const { ClanIds } = require("./clan-ids.cjs");

class ClanKeeper {
  constructor({ record, clock, saveMs, onErr }) {
    this.record = record;
    this.clock = clock;
    this.saveMs = saveMs;
    this.onErr = onErr;           // (Error) -> a log line
    this.state = null;
    this.ids = new ClanIds();
    this.counts = new Map();      // pseudonym -> delivered packages
    this.broken = null;
    this.timer = null;
    this.writing = Promise.resolve();
  }
  async load() {
    try {
      const rec = await this.record.read();
      this.state = rec && rec.state ? rec.state : null;
      this.ids = new ClanIds(rec && rec.ids);
      this.counts = new Map(Object.entries((rec && rec.delivered) || {}));
    } catch (e) {
      this.broken = e;
      this.onErr(e);
    }
  }
  statePort() {
    return {
      load: async () => (this.state ? structuredClone(this.state) : null),
      save: async (s) => { this.state = s; this.dirty(); },
    };
  }
  delivered(p) { return this.counts.get(p) || 0; }
  addDelivered(p) { this.counts.set(p, this.delivered(p) + 1); this.dirty(); }
  dirty() {
    if (this.broken || this.timer) return;
    this.timer = this.clock.setTimeout(() => { this.timer = null; this.flush(); }, this.saveMs);
  }
  flush() {
    if (this.broken) return this.writing;
    const rec = { state: this.state, ids: this.ids.dump(), delivered: Object.fromEntries(this.counts) };
    this.writing = this.writing.then(() => this.record.write(rec)).catch((e) => this.onErr(e));
    return this.writing;
  }
  flushed() { return this.writing; }
  stop() {
    if (this.timer) { this.clock.clearTimeout(this.timer); this.timer = null; return this.flush(); }
    return this.writing;
  }
}

module.exports = { ClanKeeper };
