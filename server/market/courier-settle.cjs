// courier-settle.cjs — CourierSettle (Market part 2, T4): what a courier
// mission's end does with its cargo and prepaid reward. It hears every ended
// record (MissionBook.onEnd) and ignores those without a poster (game missions).
//   delivered   the cargo goes to whoever owns the target maze NOW (giftTo, up
//               to the catalog max); the surplus, or all of it when the target
//               has no owner, goes back to the poster. The carrier's pay is
//               MissionCarry.deliver's (the reward the poster prepaid).
//   any other   (expired, noRoom, ...) the reward and the whole cargo go back.
// Pieces the poster cannot hold (cap) are paid in whole points: worthOf(type, left).
// The poster is told {t:"courier", id, why}.
"use strict";

const { giftTo } = require("./kit-gift.cjs");

class CourierSettle {
  constructor({ book, kits, wallets, knowledge, homes, tell, worthOf, warn = console.warn }) {
    this.kits = kits;               // KitBook (kitOf, add, seatOf, giveAt)
    this.wallets = wallets;         // relay-wallet.cjs (add)
    this.knowledge = knowledge;     // MapKnowledge (ownerOf)
    this.homes = homes;             // HomeSquares (grid.at)
    this.tell = tell;               // (cid, msg) -> void
    this.worthOf = worthOf;         // (type, n) -> whole points for n pieces (price.js), or null
    this.warn = warn;               // (text) -> void
    // by why: the money and cargo step; every other why is a refund
    this.WHY = { delivered: (e) => this.deliver(e) };
    book.onEnd((e) => this.settle(e));
  }

  settle(e) {
    if (!e.poster) return;
    const fn = Object.hasOwn(this.WHY, e.why) ? this.WHY[e.why] : (x) => this.refund(x);
    fn(e);
    this.tell(e.poster, { t: "courier", id: e.id, why: e.why });
  }

  deliver({ poster, id, dest, cargo: { type, count } }) {
    const owner = this.knowledge.ownerOf(this.homes.grid.at(dest.x, dest.y) || dest);
    const given = owner ? giftTo(this.kits, owner, type, count) : 0;
    this.back(poster, id, type, count - given);
  }

  refund({ poster, id, reward, cargo: { type, count } }) {
    this.pay(poster, reward, id);
    this.back(poster, id, type, count);
  }

  // n pieces to pid; what the pack cannot hold is paid in points
  back(pid, id, type, n) {
    const left = n - giftTo(this.kits, pid, type, n);
    if (left < 1) return;
    const worth = this.worthOf(type, left);
    if (worth === null) { this.warn("courier " + id + ": " + type + " has no price, " + left + " lost"); return; }
    this.pay(pid, worth, id);
  }

  pay(pid, points, id) {
    if (!this.wallets.add(pid, points, "courierRefund", id)) this.warn("courier " + id + ": refund of " + points + " to " + pid + " refused");
  }
}

module.exports = { CourierSettle };
