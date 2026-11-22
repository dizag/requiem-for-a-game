// shop.cjs — Shop: the relay's shop (economy plan, Task 9). {t:"shop"}
// answers the shop state {t:"shop", points, kit, prices, max}; {t:"buy",
// item, n} buys n of one ware for points. A purchase is refused before any
// charge (the state comes back with refused: the key): an unknown item or
// an n that is not an integer in 1..SHOP_BUY_MAX (refused.shopItem), a kit
// that would go over the ware's cap (refused.shopMax), a wallet that cannot
// pay (refused.shopFunds). Otherwise the wallet pays ("shop", ref the
// item), the kit grows, and when the buyer has a live seat the ware is
// stamped there as give{seat, type, count} or give{seat, rescue} (artifacts
// T10: the wares are shop-items.cjs's, every catalog type with a price
// going into the backpack; in a mission room only:
// elsewhere it is an out-of-maze buy). A stamp that does not land
// (the seat left at that moment, the room is not running) leaves the ware
// in the kit, charged once: the next seat's kit stamp gives it.
/* Ids: the buyer is ws.cid, the id the wallets use. A socket without one
   gets no answer. Every number is config's (a type's price and cap: the
   artifacts catalog row; rescue: numbers.js through shop-nums.cjs;
   relay-numbers.cjs: SHOP_BUY_MAX). */
"use strict";

const { SHOP_NUMS } = require("./shop-nums.cjs");
const { SHOP_BUY_MAX } = require("../../src/config/relay-numbers.cjs");
const { ITEMS, itemOf, ZERO_KIT, priceOf, maxOf, heldIn, giveOf, copyKit } = require("./shop-items.cjs");

const send = (ws, m) => ws.send(JSON.stringify(m));
const isN = (n) => Number.isInteger(n) && n >= 1 && n <= SHOP_BUY_MAX;
// {item: f(item row)} over every ware
const byItem = (f) => Object.fromEntries(Object.entries(ITEMS).map(([name, it]) => [name, f(it)]));

class Shop {
  constructor({ kits, wallets, nums = SHOP_NUMS, send: sendTo = send }) {
    this.kits = kits;               // KitBook (kitOf, add, seatOf, giveAt: the give stamp)
    this.wallets = wallets;         // relay-wallet.cjs (points, add)
    this.nums = nums;               // SHOP_RESCUE_PRICE, SHOP_RESCUE_MAX
    this.send = sendTo;             // (ws, msg) -> the reply
    // the refusals in their order: the first that holds is the answer
    this.REFUSALS = [
      ["refused.shopItem", (pid, it, n) => !it || !isN(n)],
      ["refused.shopMax", (pid, it, n) => heldIn(this.kitOf(pid), it) + n > maxOf(it, this.nums)],
      ["refused.shopFunds", (pid, it, n) => this.wallets.points(pid) < this.costOf(it, n)],
    ];
  }

  kitOf(pid) { return this.kits.kitOf(pid) || copyKit(ZERO_KIT); }
  costOf(it, n) { return n * priceOf(it, this.nums); }

  // the shop state of pid
  stateOf(pid) {
    const n = this.nums;
    return { t: "shop", points: this.wallets.points(pid), kit: this.kitOf(pid),
             prices: byItem((it) => priceOf(it, n)), max: byItem((it) => maxOf(it, n)) };
  }

  onShop(ws) {
    if (ws.cid) this.send(ws, this.stateOf(ws.cid));
  }

  // {t:"buy", item, n}
  onBuy(ws, m) {
    const pid = ws.cid;
    if (!pid) return;
    const it = itemOf(m && m.item), n = m && m.n;
    const no = this.REFUSALS.find(([, holds]) => holds(pid, it, n));
    if (no || !this.wallets.add(pid, -this.costOf(it, n), "shop", m.item)) {
      this.send(ws, { ...this.stateOf(pid), refused: no ? no[0] : "refused.shopFunds" });
      return;
    }
    const give = giveOf(it, n);
    this.kits.add(pid, give);
    // a seat in a room without the mission plugin is an out-of-maze buy:
    // the ware stays in the kit, unstamped (KitBook.giveAt)
    const at = this.kits.seatOf(pid);
    if (at) this.kits.giveAt(at.r, at.seat, give);
    this.send(ws, this.stateOf(pid));
  }
}

module.exports = { Shop };
