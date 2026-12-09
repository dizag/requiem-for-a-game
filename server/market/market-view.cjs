// market-view.cjs — MarketView (Market part 2, T5): the missions part of the
// market state, viewOf(pid, code) -> fields MarketDesk spreads into stateOf.
//   missions  every listing at this market (kind "sale") and every courier
//             record posted here (kind "courier", price 0); mine = seller / poster;
//             toMe = the destination is pid's own maze (final fix 4, own-dest.cjs)
//   carrying  the package in pid's hand (+ listed), or null
//   targets   pid's known, owned, non-market squares: dist from this market, min reward
//   courier   {max, open}: the poster's limit and open count
// left is max(0, until - now) in ms. Guests see all of it.
"use strict";

const { ownsDest } = require("./own-dest.cjs");

const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

class MarketView {
  constructor({ book, listings, knowledge, homes, clock, nums }) {
    this.book = book;               // MissionBook (find, get, carriedBy)
    this.listings = listings;       // MarketListings (at, ofSeller)
    this.knowledge = knowledge;     // MapKnowledge (knownOf, ownerOf, labelOf)
    this.homes = homes;             // HomeSquares (grid.at, grid.byCode)
    this.clock = clock;             // () -> ms
    this.nums = nums;               // MISSION_PER_SQUARE, MARKET_COURIER_MAX
  }

  viewOf(pid, code) {
    const now = this.clock();
    const m = this.book.carriedBy(pid);
    return {
      missions: [...this.sales(pid, code, now), ...this.couriers(pid, code, now)],
      carrying: m && m.where === "hand" ? { id: m.id, dest: this.destOf(m.dest), reward: m.reward, left: this.left(m, now),
                                            listed: !!this.listings.ofSeller(pid) } : null,
      targets: this.targets(pid, code),
      courier: { max: this.nums.MARKET_COURIER_MAX, open: this.book.find((r) => r.poster === pid).length },
    };
  }

  left(m, now) { return Math.max(0, m.until - now); }
  destOf(d) {
    const sq = this.homes.grid.at(d.x, d.y);
    return { x: d.x, y: d.y, label: sq ? this.knowledge.labelOf(sq) : "" };
  }
  sales(pid, code, now) {
    return this.listings.at(code).map((l) => ({ l, m: this.book.get(l.id) })).filter(({ m }) => !!m)
      .map(({ l, m }) => ({ id: l.id, kind: "sale", dest: this.destOf(m.dest), reward: m.reward, left: this.left(m, now),
                            price: l.price, cargo: null, mine: l.seller === pid, toMe: ownsDest(this, pid, m.dest) }));
  }
  couriers(pid, code, now) {
    return this.book.find((m) => m.where === "market" && m.code === code).map((m) => ({
      id: m.id, kind: "courier", dest: this.destOf(m.dest), reward: m.reward, left: this.left(m, now), price: 0,
      cargo: { type: m.cargo.type, count: m.cargo.count }, mine: m.poster === pid, toMe: ownsDest(this, pid, m.dest) }));
  }
  targets(pid, code) {
    const mk = this.homes.grid.byCode(code), per = this.nums.MISSION_PER_SQUARE;
    return this.knowledge.knownOf(pid).map((k) => ({ k, sq: this.homes.grid.at(k.x, k.y) }))
      .filter(({ sq }) => !!sq && sq.kind !== "market" && !!this.knowledge.ownerOf(sq))
      .map(({ k, sq }) => ({ x: k.x, y: k.y, label: this.knowledge.labelOf(sq), dist: manhattan(mk, k),
                             min: per * manhattan(mk, k) }));
  }
}

module.exports = { MarketView };
