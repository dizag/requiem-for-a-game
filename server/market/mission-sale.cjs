// mission-sale.cjs — MissionSale (Market part 2, T2): a player at a market
// puts the package in their hand up for sale; another player at the same
// market buys it.
//   {t:"sellMission", price}   list the package in hand at the seller's market
//   {t:"unsellMission"}        take it back
//   {t:"buyMission", id, price}  one buy, in one turn: the buyer pays, the
//     seller gets the price less the fee (the seller's feePct), the package
//     moves to the buyer (same deadline and reward), the listing goes, the
//     buyer gets the mission window, the seller "gone", the market the state.
// The refusals in their order (first that holds): see SELL_NO / BUY_NO.
// A seller's join, or the mission's end, drops the listing (+ pushAt).
// The answer to a refusal is the market state + refused (desk.refusedState);
// to a success every player at the market gets the state (desk.pushAt).
"use strict";

const { feePctOf } = require("../../src/plugins/market/price.js");

const gone = (id) => ({ t: "mission", id, gone: true });
const inHand = (m, cid) => !!m && m.where === "hand" && m.cid === cid;

class MissionSale {
  constructor({ book, carry, listings, stays, wallets, desk, heldOf, nums, events }) {
    this.book = book;               // MissionBook (carriedBy, get, set, onEnd)
    this.carry = carry;             // MissionCarry (tell: the mission window)
    this.listings = listings;       // MarketListings
    this.stays = stays;             // MarketStays
    this.wallets = wallets;         // relay-wallet.cjs (points, add)
    this.desk = desk;               // MarketDesk (seated, refusedState, pushAt, tell)
    this.heldOf = heldOf;           // cid -> the mazes it holds (the fee)
    this.nums = nums;               // MARKET_FEE_*
    // by their order: [key, holds(c)] — the first that holds answers
    this.SELL_NO = [
      ["refused.marketAway", (c) => !c.code || this.desk.seated(c.pid)],
      ["refused.missionNoPack", (c) => !(c.m && c.m.where === "hand")],
      ["refused.missionPrice", (c) => !Number.isInteger(c.price) || c.price < 1],
    ];
    this.BUY_NO = [
      ["refused.marketAway", (c) => !c.code],
      ["refused.missionGone", (c) => !c.l || c.l.code !== c.code || !inHand(c.m, c.l.seller)],
      ["refused.missionOwn", (c) => c.l.seller === c.pid],
      ["refused.missionHands", (c) => !!this.book.carriedBy(c.pid)],
      ["refused.marketPrice", (c) => c.price !== c.l.price],
      ["refused.missionFunds", (c) => this.wallets.points(c.pid) < c.l.price],
    ];
    events.on("joined", ({ cid }) => { if (cid) this.pushDropped(this.listings.dropSeller(cid)); });
    book.onEnd((m) => this.onEnded(m));
  }

  // {t:"sellMission", price}
  onSell(ws, { price } = {}) {
    const pid = ws.cid;
    if (!pid) return;
    const code = this.stays.codeOf(pid), m = this.book.carriedBy(pid);
    const c = { pid, code, m, price };
    const no = this.SELL_NO.find(([, holds]) => holds(c));
    if (no) { this.desk.refusedState(ws, pid, no[0]); return; }
    this.listings.put({ id: m.id, seller: pid, code, price });
    this.desk.pushAt(code);
  }

  // {t:"unsellMission"}
  onUnsell(ws) {
    const pid = ws.cid;
    if (pid) this.pushDropped(this.listings.dropSeller(pid));
  }

  // {t:"buyMission", id, price}
  onBuy(ws, { id, price } = {}) {
    const pid = ws.cid;
    if (!pid) return;
    const l = this.listings.get(id), code = this.stays.codeOf(pid);
    const c = { pid, code, l, m: l ? this.book.get(l.id) : null, price };
    const no = this.BUY_NO.find(([, holds]) => holds(c));
    if (no) { this.desk.refusedState(ws, pid, no[0]); return; }
    this.move(c);
  }

  // the sale, in one turn: no await
  move({ pid, l, code }) {
    const fee = Math.ceil((l.price * feePctOf(Number(this.heldOf(l.seller)) || 0, this.nums)) / 100);
    this.wallets.add(pid, 0 - l.price, "missionBuy", l.id);
    this.wallets.add(l.seller, l.price - fee, "missionSale", l.id);
    const m = this.book.set(l.id, { cid: pid });
    this.listings.drop(l.id);
    this.carry.tell(pid, m);
    this.desk.tell(l.seller, gone(l.id));
    this.desk.pushAt(code);
  }

  pushDropped(l) { if (l) this.desk.pushAt(l.code); }
  // a listed mission ended (expired, ...): its listing goes
  onEnded(m) {
    const l = this.listings.get(m.id);
    this.listings.drop(m.id);
    this.pushDropped(l);
  }
}

module.exports = { MissionSale };
