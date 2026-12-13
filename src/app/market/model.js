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
// Market part 2, T6: the state's missions / carrying / targets / courier
// (server/market/market-view.cjs) ->
//   panel().missions: a row per listing / courier job ({id, key, args: the
//     destination, action buy|take|unsell, button, can, why, cost, cargo,
//     reward, left}); missionAct(id) -> {action, id, price} | null (off);
//   panel().sell: the box for the package in my hand ({show, price, can, why,
//     get: what I get after the fee}); setSellPrice(v); sellOf() -> {can, price};
//   panel().courier: the send-an-artifact form ({targets, min, minLine,
//     reward, n, type, types, sendable per type, can, why}); setCourier(part)
//     ({dest: "x,y", type, n, reward}; a reward never set follows the min);
//     courierOf() -> {can, dest, type, n, reward};
//   tell(key): a line that is not a refusal (a courier's end); final review
//     fix 3: it survives the relay's states (a push, a refusal), only my own
//     next action (tell("")) or close() clears it;
//   courierNote(m): {t:"courier", why}'s key (delivered or back).
// A disabled button names its reason in the relay's own order (final fix 4:
// a row with toMe, to my own maze, is refused.missionOwnDest).
import { quote } from "../../plugins/market/price.js";
import { sendable } from "../../plugins/market/cargo.js";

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
const arr = (a) => (Array.isArray(a) ? a : []);
const isObj = (o) => o !== null && typeof o === "object";
// T6: a mission row's parts by its kind (a sale has a price, a courier a cargo)
const KIND = {
  sale:    { cost: (r) => ({ key: "market.cost", args: { cost: num(r.price) } }), cargo: () => null },
  courier: { cost: () => null,
             cargo: (r) => ({ key: "market.cargo", args: { count: num(r.cargo.count), name: { key: "art." + r.cargo.type } } }) },
};
const isMission = (r) => isObj(r) && typeof r.id === "string" && own.call(KIND, r.kind) && isObj(r.dest)
  && (r.kind !== "courier" || (isObj(r.cargo) && typeof r.cargo.type === "string"));
const isTarget = (o) => isObj(o) && Number.isSafeInteger(o.x) && Number.isSafeInteger(o.y);
const courierOfState = (c) => ({ max: num(isObj(c) ? c.max : NONE), open: num(isObj(c) ? c.open : NONE) });
const CLOSED = Object.freeze({ open: false, code: null, exits: {}, kit: kitOf(null), points: 0, prices: {}, feePct: 0,
  missions: [], carrying: null, targets: [], courier: courierOfState(null) });

// a state by what its code says: a market, none, or a refusal only
const STATE = {
  market: (s, m) => ({ ...s, open: true, code: m.code, exits: m.exits && typeof m.exits === "object" ? m.exits : {},
                       kit: kitOf(m.kit), points: num(m.points), prices: pricesOf(m.prices), feePct: num(m.feePct),
                       missions: arr(m.missions).filter(isMission), carrying: isObj(m.carrying) ? m.carrying : null,
                       targets: arr(m.targets).filter(isTarget), courier: courierOfState(m.courier) }),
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

// T6: a mission row's action by its kind and whose it is (my own sale is taken back)
const ACTION = { "sale,true": "unsell", "sale,false": "buy", "courier,true": "take", "courier,false": "take" };
const BUTTON = { buy: "market.buy", take: "market.takeFree", unsell: "market.unsell" };
// by the action: [reason, holds(row, state)] in the relay's order (mission-sale.cjs / courier.cjs)
const ROW_NO = {
  buy:    [["refused.missionOwnDest", (r) => r.toMe === true], ["refused.missionHands", (r, s) => s.carrying !== null],
           ["refused.missionFunds", (r, s) => s.points < num(r.price)]],
  take:   [["refused.missionOwn", (r) => r.mine === true], ["refused.missionOwnDest", (r) => r.toMe === true],
           ["refused.missionHands", (r, s) => s.carrying !== null]],
  unsell: [],
};
const MIN_MS = 60000;
const whyOf = (list, ...a) => (list.find(([, holds]) => holds(...a)) || [""])[0];
const actionOf = (r) => ACTION[r.kind + "," + (r.mine === true)];

// a destination with no name is shown by its coordinates
const DEST_LINE = {
  named:   (d) => ({ key: "mission.to", args: { label: String(d.label) } }),
  nameless: (d) => ({ key: "market.toSquare", args: { x: d.x, y: d.y } }),
};
const destLine = (d) => DEST_LINE[d.label ? "named" : "nameless"](d);
// the distance line: one square or many
const TARGET_KEY = { one: "market.targetOne", many: "market.target" };

function missionRow(r, s){
  const action = actionOf(r), why = whyOf(ROW_NO[action], r, s);
  return { id: r.id, kind: r.kind, ...destLine(r.dest),
           action, button: { key: BUTTON[action] }, can: why === "", why,
           cost: KIND[r.kind].cost(r), cargo: KIND[r.kind].cargo(r),
           reward: { key: "mission.reward", args: { reward: num(r.reward) } },
           left: { key: "market.missionLeft", args: { min: Math.ceil(num(r.left) / MIN_MS) } } };
}

// T6: the sell box — shown for a package in hand that is not listed yet
const isInt = (v) => Number.isInteger(v);
const isPrice = (v) => isInt(v) && v >= 1;
const afterFee = (price, pct) => price - Math.ceil((price * pct) / 100);
const SELL_GET = {
  true:  (price, pct) => ({ key: "market.sellGet", args: { get: afterFee(price, pct) } }),
  false: () => null,
};

// T6: the courier form; its reasons in courier.cjs's order
const sqKey = (o) => o.x + "," + o.y;
const COURIER_NO = [
  ["refused.courierMax", (c) => c.open >= c.max],
  ["refused.courierDest", (c) => c.target === null],
  ["refused.courierCargo", (c) => c.type === null || !isInt(c.n) || c.n < 1 || c.n > c.sendable[c.type]],
  ["refused.courierReward", (c) => !isInt(c.reward) || c.reward < c.min],
  ["refused.missionFunds", (c) => c.points < c.reward],
];
const NO_FORM = Object.freeze({ dest: null, type: null, n: 1, reward: null });

// T6: {t:"courier", id, why} -> the poster's line
const NOTE = { true: "courier.delivered", false: "courier.back" };
export const courierNote = (m) => NOTE[isObj(m) && m.why === "delivered"];

export class MarketModel {
  #s = { ...CLOSED, refused: "" };
  #give = null;
  #sellPrice = null;   // null: the package's reward
  #form = NO_FORM;

  get state(){ return this.#s; }
  get code(){ return this.#s.code; }
  get give(){ return this.#give; }

  onState(m){
    if (!m || m.t !== "market") return this.#s;
    const hand = this.#s.carrying;
    this.#s = { ...STATE[kindOf(m)](this.#s, m), refused: typeof m.refused === "string" ? m.refused : "",
                notice: this.#s.notice || "" };
    this.#keepGive();
    if (!hand || !this.#s.carrying || hand.id !== this.#s.carrying.id) this.#sellPrice = null;   // a new package
    return this.#s;
  }

  close(){ this.#s = { ...CLOSED, refused: "", notice: "" }; this.#give = null; this.#sellPrice = null; this.#form = NO_FORM; }

  note(key){ this.#s = { ...this.#s, refused: key }; }

  tell(key){ this.#s = { ...this.#s, notice: key }; }

  missionAct(id){
    const r = this.#s.missions.find((x) => x.id === id);
    const row = r ? missionRow(r, this.#s) : null;
    return row && row.can ? { action: row.action, id, price: num(r.price) } : null;
  }

  setSellPrice(v){ this.#sellPrice = v; }

  sellOf(){ const q = this.#sell(); return { can: q.can, price: q.price }; }

  #sell(){
    const hand = this.#s.carrying;
    const show = hand !== null && hand.listed !== true;
    const price = this.#sellPrice === null && hand ? num(hand.reward) : this.#sellPrice;
    return { show, price, can: show && isPrice(price) };
  }

  setCourier(part){ this.#form = { ...this.#form, ...(isObj(part) ? part : {}) }; }

  courierOf(){
    const c = this.#courier();
    return { can: c.why === "", dest: c.target ? { x: c.target.x, y: c.target.y } : null,
             type: c.type, n: c.n, reward: c.reward };
  }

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
             home: { key: "market.home" }, refused: s.refused, notice: s.notice || "",
             missions: s.missions.map((r) => missionRow(r, s)), sell: this.#sellPanel(), courier: this.#courierPanel() };
  }

  #sellPanel(){
    const q = this.#sell();
    return { show: q.show, price: q.price, can: q.can, why: q.can || !q.show ? "" : "refused.missionPrice",
             get: SELL_GET[q.can](q.price, this.#s.feePct) };
  }

  // the form as the relay would read it
  #courier(){
    const s = this.#s, f = this.#form;
    const target = s.targets.find((o) => sqKey(o) === f.dest) || s.targets[0] || null;
    const min = target ? num(target.min) : 0;
    const counts = Object.fromEntries(this.#rows().map((r) => [r.type, sendable(s.kit, r.type)]));
    const offered = Object.keys(counts).filter((type) => counts[type] > 0);
    const type = offered.includes(f.type) ? f.type : (offered[0] || null);
    const c = { open: s.courier.open, max: s.courier.max, target, min, sendable: counts, offered, type,
                n: f.n, reward: f.reward === null ? min : f.reward, points: s.points };
    return { ...c, why: whyOf(COURIER_NO, c) };
  }

  #courierPanel(){
    const c = this.#courier();
    return { targets: this.#s.targets.map((o) => ({ value: sqKey(o), selected: o === c.target,
                                                   text: { key: TARGET_KEY[num(o.dist) === 1 ? "one" : "many"], args: { label: String(o.label || ""), dist: num(o.dist) } } })),
             types: c.offered.map((type) => ({ value: type, name: { key: "art." + type }, max: c.sendable[type], selected: type === c.type })),
             sendable: c.sendable, nothing: c.offered.length === 0, type: c.type, n: c.n, reward: c.reward, min: c.min,
             minLine: { key: "market.courierMin", args: { min: c.min } }, can: c.why === "", why: c.why };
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
