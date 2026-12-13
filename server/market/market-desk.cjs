// market-desk.cjs — MarketDesk (Market T6): the relay's market desk.
//   {t:"marketIn", code, from, side}  the player steps from square `from`
//     onto the market `code` through its `side`: `code` must be a market and
//     `from` its neighbour on that side, else {t:"market", refused:
//     "refused.marketIn"}. A stay begins (MarketStays), a package in hand
//     waits there with no clock (MissionCarry.holdAtMarket) — only when the
//     hero has no live seat (KitBook.seatOf; final fix I2); the answer is
//     the state.
//   {t:"market"}  the state at the player's market, or {t:"market", code:null}.
//   {t:"swap", give, take, cost}  one swap (price.js quote / swapKit). The
//     refusals in their order: not at a market (refused.marketAway), the
//     quote's own — a live seat counts as away too (final fix I2: the room's
//     hero keeps the old kit, a bait + pack report would copy artifacts;
//     checked on swap, not marketIn: the client closes the room socket right
//     before marketIn on the lobby socket) — a cost that is not the relay's (refused.marketPrice), a
//     wallet that cannot pay (refused.marketFunds). Else the wallet pays
//     first ("market", ref give>take), then the kit is saved. One turn, no
//     await: a second identical swap sees the first's kit. The answer is
//     always the state (+ refused).
//   "joined"  any join ends the player's stay.
//   "socketClosed" (ws)  the stay is carried by its marketIn's socket plus
//     every socket of the cid that asked {t:"market"} since (a reload, a
//     second tab: each new lobby line asks); the LAST of them closing is
//     leaving the market: onLeft(fn(cid, code)) hears it (the listing comes
//     down). A second tab closing while the market tab stands is not. The
//     stay itself stays, so a reload asks where I am and the market page
//     comes back (final fix I1); any other socket of the cid is ignored.
// Final review fix 2: the actor's own answer carries ack: its message's t
//   (swap here; sellMission ... through doneAt), so the page ends its one wait
//   only on its own answer; a push to the others has no ack.
// Final review fix 6: onMoved(fn) hears a stay that moves market to market
//   (fn(cid, oldCode)); MissionSale drops the listing left at the old one.
/* State: {t:"market", code, exits:{N,E,S,W: to|null}, kit, points,
   prices:{type: price}, counts:{type: count}, feePct}; exits[side] is
   PortalEntry.toOf of that neighbour. Every number is config's (the
   catalog's prices and counts, numbers.js MARKET_FEE_*). */
"use strict";

const { CATALOG } = require("../../src/plugins/artifacts/catalog.js");
const { quote, swapKit, feePctOf } = require("../../src/plugins/market/price.js");
const { ZERO_KIT, copyKit } = require("../mission/shop-items.cjs");

const send = (ws, m) => ws.send(JSON.stringify(m));
const own = Object.prototype.hasOwnProperty;
// every catalog type with a price -> f(row)
const PRICED = Object.entries(CATALOG.types).filter(([, row]) => typeof row.price === "number");
const byType = (f) => Object.fromEntries(PRICED.map(([type, row]) => [type, f(row)]));
const PRICES = byType((row) => row.price);
const COUNTS = byType((row) => (own.call(row, "count") ? row.count : 1));

class MarketDesk {
  constructor({ homes, portal, kits, wallets, carry, stays, events, nums, heldOf, send: sendTo = send, view = null, tell = () => {} }) {
    this.homes = homes;             // HomeSquares (grid: byCode, neighbour; world.sides)
    this.portal = portal;           // PortalEntry (toOf)
    this.kits = kits;               // KitBook (kitOf, save, seatOf)
    this.wallets = wallets;         // relay-wallet.cjs (points, add)
    this.carry = carry;             // MissionCarry (holdAtMarket)
    this.stays = stays;             // MarketStays
    this.nums = nums;               // MARKET_FEE_PCT / _STEP_PCT / _MIN_PCT
    this.heldOf = heldOf;           // cid -> the mazes it holds (owner-stats.cjs held)
    this.send = sendTo;             // (ws, msg) -> the reply
    this.view = view;               // optional { viewOf(pid, code) -> fields spread into the state }
    this.tell = tell;               // (cid, msg) -> every socket of cid
    // a swap's refusals in their order: [key of c, holds(c)], the first that holds answers
    this.REFUSALS = [
      [() => "refused.marketAway", (c) => !c.code || this.seated(c.pid)],
      [(c) => c.q.refused, (c) => !!c.q.refused],
      [() => "refused.marketPrice", (c) => c.m.cost !== c.q.cost],
      [() => "refused.marketFunds", (c) => this.wallets.points(c.pid) < c.q.cost],
    ];
    this.movers = [];               // fn(cid, oldCode) per onMoved
    this.leavers = [];              // fn(cid, code) per onLeft
    this.carriers = new Map();      // cid -> Set of the sockets that carry its stay (marketIn, then each {t:"market"})
    events.on("joined", ({ cid }) => { if (cid){ this.stays.drop(cid); this.carriers.delete(cid); } });
    // closing the tab that carried the stay is leaving the market (owner's answer 3);
    // another socket of the same cid (a room tab) closing is not
    events.on("socketClosed", (ws) => this.onSocketClosed(ws));
  }

  onMoved(fn) { this.movers.push(fn); }
  onLeft(fn) { this.leavers.push(fn); }

  onSocketClosed(ws) {
    const cid = ws && ws.cid;
    const set = cid && this.carriers.get(cid);
    if (!set || !set.delete(ws) || set.size) return;
    this.carriers.delete(cid);
    const code = this.stays.codeOf(cid);
    if (code) this.leavers.forEach((fn) => fn(cid, code));
  }

  addCarrier(pid, ws) {
    const set = this.carriers.get(pid);
    if (set) set.add(ws); else this.carriers.set(pid, new Set([ws]));
  }

  kitOf(pid) { return this.kits.kitOf(pid) || copyKit(ZERO_KIT); }
  held(pid) { return Number(this.heldOf(pid)) || 0; }
  seated(pid) { return !!this.kits.seatOf(pid); }

  // the market state of pid at market `code` (a square code)
  stateOf(pid, code) {
    const grid = this.homes.grid, sq = grid.byCode(code);
    const exits = Object.fromEntries(Object.keys(this.homes.world.sides).map((side) => {
      const nb = grid.neighbour(sq.x, sq.y, side);
      return [side, nb ? this.portal.toOf(nb, pid) : null];
    }));
    return { t: "market", code, exits, kit: this.kitOf(pid), points: this.wallets.points(pid),
             prices: { ...PRICES }, counts: { ...COUNTS }, feePct: feePctOf(this.held(pid), this.nums),
             ...(this.view ? this.view.viewOf(pid, code) : {}) };
  }

  // the state to every cid standing at market `code`
  pushAt(code) {
    for (const cid of this.stays.cidsAt(code)) this.tell(cid, this.stateOf(cid, code));
  }

  // a refused request's reply: the state + refused (or {code:null} away)
  refusedState(ws, pid, refused) { this.answer(ws, pid, { refused }); }

  // a done request: the actor's ws gets its state + ack, every other cid at `code` the state
  doneAt(ws, pid, ack, code) {
    this.answer(ws, pid, { ack });
    for (const cid of this.stays.cidsAt(code)) if (cid !== pid) this.tell(cid, this.stateOf(cid, code));
  }

  // the actor's reply: its state (or {code:null} away) + extra
  answer(ws, pid, extra) {
    const code = this.stays.codeOf(pid);
    this.send(ws, code ? { ...this.stateOf(pid, code), ...extra } : { t: "market", code: null, ...extra });
  }

  // {t:"marketIn", code, from, side}
  onMarketIn(ws, m) {
    const pid = ws.cid;
    if (!pid) return;
    const grid = this.homes.grid;
    const sq = grid ? grid.byCode(String(m && m.code)) : null;
    const nb = sq && sq.kind === "market" ? grid.neighbour(sq.x, sq.y, String(m.side)) : null;
    if (!nb || nb.code !== m.from) { this.send(ws, { t: "market", refused: "refused.marketIn" }); return; }
    const was = this.stays.codeOf(pid);
    this.stays.set(pid, sq.code);
    this.carriers.set(pid, new Set([ws]));   // a new stay: carried by this socket
    if (was && was !== sq.code) this.movers.forEach((fn) => fn(pid, was));
    if (!this.seated(pid)) this.carry.holdAtMarket(pid);
    this.send(ws, this.stateOf(pid, sq.code));
  }

  // {t:"market"}
  onMarket(ws) {
    const pid = ws.cid;
    if (!pid) return;
    const code = this.stays.codeOf(pid);
    if (code) this.addCarrier(pid, ws);   // the reloaded tab (or a second one) carries the stay too
    this.send(ws, code ? this.stateOf(pid, code) : { t: "market", code: null });
  }

  // {t:"swap", give, take, cost}: synchronous, the wallet before the kit
  onSwap(ws, m) {
    const pid = ws.cid;
    if (!pid) return;
    const code = this.stays.codeOf(pid);
    const kit = this.kitOf(pid);
    const c = { pid, code, m: m || {}, kit,
                q: code ? quote(kit, m && m.give, m && m.take, this.held(pid), this.nums) : {} };
    const no = this.REFUSALS.find(([, holds]) => holds(c));
    const refused = no ? no[0](c) : this.pay(c);
    if (refused) {
      this.refusedState(ws, pid, refused);
      return;
    }
    this.kits.save(pid, swapKit(kit, c.m.give, c.m.take));
    this.answer(ws, pid, { ack: "swap" });
  }

  // the wallet pays the quote -> null, or the refusal when it cannot
  pay(c) {
    return this.wallets.add(c.pid, 0 - c.q.cost, "market", c.m.give + ">" + c.m.take) ? null : "refused.marketFunds";
  }
}

module.exports = { MarketDesk, PRICED };
