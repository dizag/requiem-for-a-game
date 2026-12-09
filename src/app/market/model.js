// src/app/market/model.js — Market T8: the market page's state, as plain
// data. Pure: no DOM, no socket, no time.
//   onState(m) takes the relay's {t:"market"} (server/market/market-desk.cjs):
//     a code (string) = I am at that market: the page opens with its state
//     ({code, exits, kit, points, prices, feePct, refused?});
//     code null = I am not at a market: the page closes;
//     no code field = a marketIn refusal: only its line shows.
//   selectGive(type): the pack slot I give (by default the first one).
//   quoteOf(take): price.js quote() for my give/take pair, at the relay's
//     feePct (the one price module the relay uses too) -> {cost, can, why,
//     gives, takes} (final fix M3: a ware row says what one press moves).
//   note(key): a line of the page's own (final fix M4: no connection); the
//     next state from the relay clears it.
//   exitTo(side, how): the square beyond the side, if that side offers how.
//   panel(): what the view shows, as lang keys ({key, args}), never text.
import { quote } from "../../plugins/market/price.js";

const own = Object.prototype.hasOwnProperty;
const NONE = 0;
const num = (v) => (Number.isFinite(v) ? v : NONE);
const SIDES = Object.freeze(["N", "E", "S", "W"]);
const isSlot = (s) => s !== null && typeof s === "object" && typeof s.type === "string";
const kitOf = (k) => ({ ...(k || {}), pack: (k && Array.isArray(k.pack) ? k.pack : []).filter(isSlot) });
const pricesOf = (p) => Object.fromEntries(Object.entries(p && typeof p === "object" ? p : {})
  .filter(([, v]) => Number.isFinite(v)));
// the fee is the relay's feePct as it is (its own step and floor already in)
const feeNums = (pct) => ({ MARKET_FEE_PCT: pct, MARKET_FEE_STEP_PCT: 0, MARKET_FEE_MIN_PCT: 0 });
const NOTHING = Object.freeze({ refused: "refused.marketGive" });   // an empty pack gives nothing
const CLOSED = Object.freeze({ open: false, code: null, exits: {}, kit: kitOf(null), points: 0, prices: {}, feePct: 0 });

// a state by what its code says: a market, none, or a refusal only
const STATE = {
  market: (s, m) => ({ ...s, open: true, code: m.code, exits: m.exits && typeof m.exits === "object" ? m.exits : {},
                       kit: kitOf(m.kit), points: num(m.points), prices: pricesOf(m.prices), feePct: num(m.feePct) }),
  none:   () => ({ ...CLOSED }),
  reply:  (s) => s,
};
const kindOf = (m) => (!own.call(m, "code") ? "reply" : typeof m.code === "string" && m.code ? "market" : "none");

// an exit row's buttons, by whose the square beyond is
const go = (how) => () => [{ how, key: "market.exit.go", can: true }];
const transitOf = (to, points) => {
  const fee = num(to.fee), can = points >= fee;
  return { how: "transit", key: "portal.transit", can,
           ...(can ? {} : { why: { key: "portal.fee", args: { fee, you: points } } }) };
};
const BUTTONS = {
  foreign: (to, points) => [{ how: "attack", key: "portal.attack", can: true }, transitOf(to, points)],
  mine:    go("own"),
  empty:   go("enter"),
  market:  go("market"),
};
const LABEL = {
  foreign: (to) => ({ key: "portal.whose", args: { name: to.label } }),
  mine:    () => ({ key: "portal.mine" }),
  empty:   () => ({ key: "portal.empty" }),
  market:  () => ({ key: "market.exit.market" }),
};
const whoseOf = (to) => (to && typeof to === "object" && own.call(BUTTONS, to.whose) ? to.whose : null);

function exitRow(side, to, points){
  const whose = whoseOf(to);
  const base = { side, sideName: { key: "market.side." + side } };
  if (whose === null) return { ...base, closed: true, label: { key: "market.exit.closed" }, buttons: [] };
  return { ...base, closed: false, label: LABEL[whose](to), buttons: BUTTONS[whose](to, points) };
}

export class MarketModel {
  #s = { ...CLOSED, refused: "" };
  #give = null;

  get state(){ return this.#s; }
  get code(){ return this.#s.code; }
  get give(){ return this.#give; }

  onState(m){
    if (!m || m.t !== "market") return this.#s;
    this.#s = { ...STATE[kindOf(m)](this.#s, m), refused: typeof m.refused === "string" ? m.refused : "" };
    this.#keepGive();
    return this.#s;
  }

  close(){ this.#s = { ...CLOSED, refused: "" }; this.#give = null; }

  note(key){ this.#s = { ...this.#s, refused: key }; }

  selectGive(type){ if (this.#givable().includes(type)) this.#give = type; }

  quoteOf(take){
    const s = this.#s;
    const q = this.#give === null ? NOTHING : quote(s.kit, this.#give, take, 0, feeNums(s.feePct));
    if (q.refused) return { cost: null, can: false, why: q.refused, gives: null, takes: null };
    const can = s.points >= q.cost;
    return { cost: q.cost, can, why: can ? "" : "refused.marketFunds", gives: q.gives, takes: q.takes };
  }

  exitTo(side, how){
    const s = this.#s;
    if (!s.open || !SIDES.includes(side)) return null;
    const to = s.exits[side];
    const row = exitRow(side, to, s.points);
    return row.buttons.some((b) => b.how === how && b.can) ? to : null;
  }

  panel(){
    const s = this.#s;
    const kit = this.#rows().map((r) => ({ ...r, name: { key: "art." + r.type }, given: r.type === this.#give }));
    const wares = Object.keys(s.prices).filter((take) => take !== this.#give).map((take) => {
      const q = this.quoteOf(take);
      return { take, name: { key: "art." + take }, can: q.can, why: q.why,
               cost: q.cost === null ? null : { key: "market.cost", args: { cost: q.cost } },
               deal: q.gives === null ? null : { key: "market.deal", args: { gives: q.gives, takes: q.takes } } };
    });
    return { open: s.open, code: s.code,
             points: { key: "market.points", args: { points: s.points } },
             fee: { key: "market.fee", args: { pct: s.feePct } },
             kit, wares, exits: SIDES.map((side) => exitRow(side, s.exits[side], s.points)),
             home: { key: "market.home" }, refused: s.refused };
  }

  // the pack's priced types, each once, with its count
  #rows(){
    const s = this.#s, out = new Map();
    for (const slot of s.kit.pack)
      if (own.call(s.prices, slot.type) && num(slot.count) > 0) out.set(slot.type, (out.get(slot.type) || 0) + num(slot.count));
    return [...out].map(([type, count]) => ({ type, count }));
  }
  #givable(){ return this.#rows().map((r) => r.type); }
  #keepGive(){
    const g = this.#givable();
    if (!g.includes(this.#give)) this.#give = g.length ? g[0] : null;
  }
}
