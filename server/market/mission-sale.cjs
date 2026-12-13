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
// A seller's join, leaving (market socket closed), or the mission's end, drops the listing (+ pushAt).
// The answer to a refusal is the market state + refused (desk.refusedState);
// to a success every player at the market gets the state (desk.pushAt).
// Final review fixes: the actor's answer carries ack (desk.doneAt); a listed or
// sold package has no hand clock (holdAtMarket, handUntil null); a package to
// the buyer's own maze is refused.missionOwnDest; a seated buyer is away; a
// seller moving market to market leaves no listing behind (desk.onMoved).
"use strict";

const { feePctOf } = require("../../src/plugins/market/price.js");
const { ownsDest } = require("./own-dest.cjs");

const gone = (id) => ({ t: "mission", id, gone: true });
const inHand = (m, cid) => !!m && m.where === "hand" && m.cid === cid;

class MissionSale {
  constructor({ book, carry, listings, stays, wallets, desk, knowledge, homes, nums, events }) {
    this.book = book;               // MissionBook (carriedBy, get, set, onEnd)
    this.carry = carry;             // MissionCarry (tell: the mission window)
    this.listings = listings;       // MarketListings
    this.stays = stays;             // MarketStays
    this.wallets = wallets;         // relay-wallet.cjs (points, add)
    this.desk = desk;               // MarketDesk (seated, held: the fee's mazes, refusedState, pushAt, tell)
    this.nums = nums;               // MARKET_FEE_*
    this.where = { knowledge, homes }; // MapKnowledge (ownerOf), HomeSquares (grid.at): ownsDest
    // by their order: [key, holds(c)] — the first that holds answers
    this.SELL_NO = [
      ["refused.marketAway", (c) => !c.code || this.desk.seated(c.pid)],
      ["refused.missionNoPack", (c) => !(c.m && c.m.where === "hand")],
      ["refused.missionPrice", (c) => !Number.isInteger(c.price) || c.price < 1],
    ];
    this.BUY_NO = [
      ["refused.marketAway", (c) => !c.code || this.desk.seated(c.pid)],
      ["refused.missionGone", (c) => !c.l || c.l.code !== c.code || !inHand(c.m, c.l.seller)],
      ["refused.missionOwn", (c) => c.l.seller === c.pid],
      ["refused.missionOwnDest", (c) => ownsDest(this.where, c.pid, c.m.dest)],
      ["refused.missionHands", (c) => !!this.book.carriedBy(c.pid)],
      ["refused.marketPrice", (c) => c.price !== c.l.price],
      ["refused.missionFunds", (c) => this.wallets.points(c.pid) < c.l.price],
    ];
    events.on("joined", ({ cid }) => { if (cid) this.pushDropped(this.listings.dropSeller(cid)); });
    book.onEnd((m) => this.onEnded(m));
    desk.onMoved((cid) => this.pushDropped(this.listings.dropSeller(cid)));
    // the market socket closed (the tab shut): no unattended listing; the parcel stays in hand
    desk.onLeft((cid) => this.pushDropped(this.listings.dropSeller(cid)));
  }

  // {t:"sellMission", price}
  onSell(ws, msg) {
    const { price } = msg || {};
    const pid = ws.cid;
    if (!pid) return;
    const code = this.stays.codeOf(pid), m = this.book.carriedBy(pid);
    const c = { pid, code, m, price };
    const no = this.SELL_NO.find(([, holds]) => holds(c));
    if (no) { this.desk.refusedState(ws, pid, no[0]); return; }
    this.carry.holdAtMarket(pid);   // a late seatOut's hand clock never drops a listed package
    this.listings.put({ id: m.id, seller: pid, code, price });
    this.desk.doneAt(ws, pid, "sellMission", code);
  }

  // {t:"unsellMission"}
  onUnsell(ws) {
    const pid = ws.cid;
    if (!pid) return;
    const l = this.listings.dropSeller(pid);
    this.desk.doneAt(ws, pid, "unsellMission", l ? l.code : null);
  }

  // {t:"buyMission", id, price}
  onBuy(ws, msg) {
    const { id, price } = msg || {};
    const pid = ws.cid;
    if (!pid) return;
    const l = this.listings.get(id), code = this.stays.codeOf(pid);
    const c = { pid, code, l, m: l ? this.book.get(l.id) : null, price };
    const no = this.BUY_NO.find(([, holds]) => holds(c));
    if (no) { this.desk.refusedState(ws, pid, no[0]); return; }
    this.move(ws, c);
  }

  // the sale, in one turn: no await
  move(ws, { pid, l, code }) {
    const fee = Math.ceil((l.price * feePctOf(this.desk.held(l.seller), this.nums)) / 100);
    this.wallets.add(pid, 0 - l.price, "missionBuy", l.id);
    this.wallets.add(l.seller, l.price - fee, "missionSale", l.id);
    const m = this.book.set(l.id, { cid: pid, handUntil: null });
    this.listings.drop(l.id);
    this.carry.tell(pid, m);
    this.desk.tell(l.seller, gone(l.id));
    this.desk.doneAt(ws, pid, "buyMission", code);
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
