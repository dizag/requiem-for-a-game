// market-stays.cjs — MarketStays (Market T6): who stands at a market now,
// cid -> the market's square code. In memory only: a restart or a join
// (MarketDesk on "joined") ends a stay.
"use strict";

class MarketStays {
  constructor() {
    this.byCid = new Map();         // cid -> market code
  }
  set(cid, code) { this.byCid.set(cid, code); }
  codeOf(cid) { return this.byCid.get(cid) ?? null; }
  // the cids standing at market `code` now
  cidsAt(code) { return [...this.byCid].filter(([, c]) => c === code).map(([cid]) => cid); }
  drop(cid) { this.byCid.delete(cid); }
}

module.exports = { MarketStays };
