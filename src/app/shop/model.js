// src/app/shop/model.js — economy Task 14: the shop window's state, as plain
// data. Pure: no DOM, no socket, no time.
//   apply(msg) takes the relay's {t:"shop", points, kit, prices, max,
//   refused?} (another type changes nothing) -> the state
//   {open, points, kit, prices, max, refused};
//   canBuy(item): one more of that ware fits under its cap and the points
//   pay for it (false: the BUY button greys out);
//   panel(): what the view shows, as lang keys ({key, args}), never text.
// The wares are the relay's (server/mission/shop-items.cjs): each item's
// field in a kit and its name's key. The prices and caps come from the
// relay's message (config's numbers there).

const WARES = Object.freeze({
  bomb:   Object.freeze({ field: "bombs",  name: "shop.bomb" }),
  rescue: Object.freeze({ field: "rescue", name: "shop.rescue" }),
});
const wareOf = (item) => (typeof item === "string" && Object.hasOwn(WARES, item) ? WARES[item] : null);
const num = (v) => (Number.isFinite(v) ? v : 0);
const numbers = (o) => Object.fromEntries(Object.keys(WARES)
  .filter((k) => o && Number.isFinite(o[k])).map((k) => [k, o[k]]));
const kitOf = (k) => Object.fromEntries(Object.values(WARES).map((w) => [w.field, num(k && k[w.field])]));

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
    return s.kit[w.field] + 1 <= s.max[item] && s.points >= s.prices[item];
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
