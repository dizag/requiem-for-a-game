// src/app/shop/model.js — economy Task 14: the shop window's state, as plain
// data. Pure: no DOM, no socket, no time.
//   apply(msg) takes the relay's {t:"shop", points, kit, prices, max,
//   refused?} (another type changes nothing) -> the state
//   {open, points, kit, prices, max, refused};
//   canBuy(item): one more of that ware fits under its cap and the points
//   pay for it (false: the BUY button greys out);
//   panel(): what the view shows, as lang keys ({key, args}), never text.
// The wares are the relay's (server/mission/shop-items.cjs): each item, how
// many of it a kit holds and its name's key. The prices and caps come from
// the relay's message (config's numbers there).
// Artifacts plan T10: a kit is {pack, hp, rescue}; a priced artifact type is
// a ware named by its type ("bombs"), held as the count of its pack slot.

const NONE = 0;
const num = (v) => (Number.isFinite(v) ? v : NONE);
const slotCount = (kit, type) => num((kit.pack.find((s) => s.type === type) || {}).count);
// how a kit holds a ware: by its field
const HELD = Object.freeze({
  pack:   (kit, w) => slotCount(kit, w.type),
  rescue: (kit) => kit.rescue,
});
const WARES = Object.freeze({
  bombs:  Object.freeze({ field: "pack", type: "bombs", name: "shop.bomb" }),
  rescue: Object.freeze({ field: "rescue", name: "shop.rescue" }),
});
const wareOf = (item) => (typeof item === "string" && Object.hasOwn(WARES, item) ? WARES[item] : null);
const numbers = (o) => Object.fromEntries(Object.keys(WARES)
  .filter((k) => o && Number.isFinite(o[k])).map((k) => [k, o[k]]));
const isSlot = (s) => s !== null && typeof s === "object" && typeof s.type === "string";
// the relay's kit as plain data: {pack: [{type, count}], rescue}
const kitOf = (k) => ({
  pack: (k && Array.isArray(k.pack) ? k.pack : []).filter(isSlot).map((s) => ({ type: s.type, count: num(s.count) })),
  rescue: num(k && k.rescue),
});
const heldOf = (kit, w) => HELD[w.field](kit, w);

export class ShopModel {
  #s = { open: false, points: 0, kit: kitOf(null), prices: {}, max: {}, refused: "" };

  get state(){ return this.#s; }

  apply(m){
    if (!m || m.t !== "shop") return this.#s;
    this.#s = { ...this.#s, points: num(m.points), kit: kitOf(m.kit), prices: numbers(m.prices),
                max: numbers(m.max), refused: typeof m.refused === "string" ? m.refused : "" };
    return this.#s;
  }

  setOpen(v){ this.#s = { ...this.#s, open: !!v }; }

  canBuy(item){
    const w = wareOf(item), s = this.#s;
    if (!w || !Object.hasOwn(s.prices, item) || !Object.hasOwn(s.max, item)) return false;
    return heldOf(s.kit, w) + 1 <= s.max[item] && s.points >= s.prices[item];
  }

  panel(){
    const s = this.#s;
    const wares = Object.keys(WARES).filter((item) => Object.hasOwn(s.prices, item)).map((item) => ({
      item, name: { key: WARES[item].name }, price: { key: "shop.price", args: { price: s.prices[item] } },
      can: this.canBuy(item),
    }));
    return { open: s.open, balance: { key: "shop.balance", args: { points: s.points } }, wares, refused: s.refused };
  }
}
