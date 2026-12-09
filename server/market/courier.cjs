// courier.cjs — Courier (Market part 2, T3): a player at a market posts a
// courier mission: prepays a reward and sends full artifact pieces to the
// owner of a maze they know. The first other free player at that market takes it.
//   {t:"postCourier", dest:{x,y}, type, n, reward}
//   {t:"takeCourier", id}
// A record waits as {where:"market", code, poster, cargo:{type,count}, cid:null}
// (no spawn cap, no expiry beyond the sweep's end); a take makes it a hand
// mission of the taker (the next room join carries it on, MissionCarry.carryOn).
// The refusals in their order (first that holds): POST_NO / TAKE_NO.
// The answer to a refusal is the market state + refused (desk.refusedState);
// to a success every player at the market gets the state (desk.pushAt).
// Final review fixes: the actor's answer carries ack (desk.doneAt); a seated
// taker is away; a courier to the taker's own maze is refused.missionOwnDest.
"use strict";

const { isGuestId } = require("../identity/guest-id.cjs");
const { PRICED } = require("./market-desk.cjs");
const { sendable, takeFull } = require("./kit-gift.cjs");
const { ownsDest } = require("./own-dest.cjs");

const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const isSq = (d) => !!d && Number.isInteger(d.x) && Number.isInteger(d.y);
const isPriced = (type) => PRICED.some(([t]) => t === type);

class Courier {
  constructor({ book, kits, wallets, knowledge, homes, stays, desk, carry, nums, clock, newId }) {
    this.book = book;               // MissionBook (add, set, find)
    this.kits = kits;               // KitBook (kitOf, save)
    this.wallets = wallets;         // relay-wallet.cjs (points, add)
    this.knowledge = knowledge;     // MapKnowledge (knownOf, ownerOf)
    this.homes = homes;             // HomeSquares (grid.at, grid.byCode)
    this.stays = stays;             // MarketStays (codeOf)
    this.desk = desk;               // MarketDesk (seated, refusedState, pushAt)
    this.carry = carry;             // MissionCarry (tell: the mission window)
    this.nums = nums;               // MARKET_COURIER_MAX, MISSION_PER_SQUARE, MISSION_DEADLINE_MS
    this.clock = clock;             // () -> ms
    this.seq = 0;
    this.newId = newId || ((now) => "c" + now + "-" + (this.seq++));
    // by their order: [key, holds(c)] — the first that holds answers
    this.POST_NO = [
      ["refused.marketAway", (c) => !c.code || this.desk.seated(c.pid)],
      ["refused.marketGuest", (c) => isGuestId(c.pid)],
      ["refused.courierMax", (c) => this.book.find((m) => m.poster === c.pid).length >= this.nums.MARKET_COURIER_MAX],
      ["refused.courierDest", (c) => !this.destOk(c)],
      ["refused.courierCargo", (c) => !isPriced(c.type) || !Number.isInteger(c.n) || c.n < 1 ||
                                      c.n > sendable(this.kits.kitOf(c.pid), c.type)],
      ["refused.courierReward", (c) => !Number.isInteger(c.reward) || c.reward < this.nums.MISSION_PER_SQUARE * this.distOf(c)],
      ["refused.missionFunds", (c) => this.wallets.points(c.pid) < c.reward],
    ];
    this.TAKE_NO = [
      ["refused.marketAway", (c) => !c.code || this.desk.seated(c.pid)],
      ["refused.missionGone", (c) => !c.m || c.m.where !== "market" || c.m.code !== c.code],
      ["refused.missionOwn", (c) => c.m.poster === c.pid],
      ["refused.missionOwnDest", (c) => ownsDest(this, c.pid, c.m.dest)],
      ["refused.missionHands", (c) => !!this.book.carriedBy(c.pid)],
    ];
  }

  marketSq(c) { return this.homes.grid.byCode(c.code); }
  distOf(c) { return manhattan(this.marketSq(c), c.dest); }
  // the destination: a square the poster knows, not a market, with an owner
  destOk({ pid, dest }) {
    if (!isSq(dest)) return false;
    const sq = this.homes.grid.at(dest.x, dest.y);
    const known = this.knowledge.knownOf(pid).some((k) => k.x === dest.x && k.y === dest.y);
    return known && !!sq && sq.kind !== "market" && !!this.knowledge.ownerOf(sq);
  }

  // {t:"postCourier", dest, type, n, reward}
  onPost(ws, msg) {
    const { dest, type, n, reward } = msg || {};
    const pid = ws.cid;
    if (!pid) return;
    const code = this.stays.codeOf(pid);
    const c = { pid, code, dest, type, n, reward };
    const no = this.POST_NO.find(([, holds]) => holds(c));
    if (no) { this.desk.refusedState(ws, pid, no[0]); return; }
    this.post(ws, c);
  }

  // the post, in one turn: no await
  post(ws, { pid, code, dest, type, n, reward }) {
    const mk = this.marketSq({ code }), now = this.clock(), id = this.newId(now);
    this.wallets.add(pid, 0 - reward, "courierPost", id);
    takeFull(this.kits, pid, type, n);
    this.book.add({ id, from: { x: mk.x, y: mk.y }, dest: { x: dest.x, y: dest.y }, dist: manhattan(mk, dest), reward,
                    until: now + this.nums.MISSION_DEADLINE_MS, where: "market", code, cell: null, hint: null,
                    cid: null, seat: null, handUntil: null, poster: pid, cargo: { type, count: n } });
    this.desk.doneAt(ws, pid, "postCourier", code);
  }

  // {t:"takeCourier", id}
  onTake(ws, msg) {
    const { id } = msg || {};
    const pid = ws.cid;
    if (!pid) return;
    const code = this.stays.codeOf(pid);
    const c = { pid, code, m: this.book.get(id) };
    const no = this.TAKE_NO.find(([, holds]) => holds(c));
    if (no) { this.desk.refusedState(ws, pid, no[0]); return; }
    const m = this.book.set(id, { where: "hand", cid: pid, handUntil: null });
    this.carry.tell(pid, m);
    this.desk.doneAt(ws, pid, "takeCourier", code);
  }
}

module.exports = { Courier };
