// market-listings.cjs — MarketListings (Market part 2, T2): the mission
// packages offered at markets now, id (the mission's) -> {id, seller, code,
// price}. In memory only: a restart forgets them, the package stays in
// its seller's hand (held at the market, no clock).
"use strict";

class MarketListings {
  constructor() {
    this.byId = new Map();          // mission id -> listing
  }
  put({ id, seller, code, price }) { this.byId.set(id, { id, seller, code, price }); }
  get(id) { const l = this.byId.get(id); return l ? { ...l } : null; }
  ofSeller(cid) { return this.all().find((l) => l.seller === cid) || null; }
  drop(id) { this.byId.delete(id); }
  // the seller's listing is gone -> it, or null
  dropSeller(cid) {
    const l = this.ofSeller(cid);
    if (l) this.byId.delete(l.id);
    return l;
  }
  at(code) { return this.all().filter((l) => l.code === code); }
  all() { return [...this.byId.values()].map((l) => ({ ...l })); }
}

module.exports = { MarketListings };
