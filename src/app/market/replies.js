// src/app/market/replies.js — Market T8: where a {t:"market"} from the relay
// goes. Pure: no DOM, no socket; time is o.after(ms, f).
//   ask({code}, send) -> Promise of the reply to a marketIn (Market T7's
//     askMarket): send() puts the marketIn out; the answer is the next
//     {t:"market"} with no code (a refusal) or with that code (the state).
//     A second ask settles the first as refused; after o.ms the ask counts
//     as refused and is cleared, so a late answer is not taken as the
//     answer of a later ask.
//   onMsg(m): a pending ask takes its answer; anything else (the reload
//     answer, every swap's answer) goes to o.page(m), the market page.
//     Market part 2 T6: so does the answer to a sellMission / unsellMission /
//     buyMission / takeCourier / postCourier: the new state, or the state +
//     refused (mission-sale.cjs / courier.cjs through refusedState), as a
//     swap's. The poster's {t:"courier"} is not a {t:"market"}: main.js's
//     econ table hands it to the market wiring (onCourier).
const NO = Object.freeze({ refused: "refused.marketIn" });
const own = Object.prototype.hasOwnProperty;
// is m the pending ask's answer: a refusal (no code) or its market's state
const answers = (p, m) => !own.call(m, "code") || m.code === p.code;
// by "is it the ask's answer": who takes the message
const ROUTE = {
  true:  (r, m) => r.settle(m),
  false: (r, m) => r.page(m),
};

export class MarketReplies {
  #ms; #after; #page;
  #pending = null;   // {code, resolve}

  constructor({ ms, after, page }){
    this.#ms = ms; this.#after = after; this.#page = page;
  }

  ask({ code }, send){
    this.#settle(NO);   // a second ask settles the first
    return new Promise((resolve) => {
      const p = { code, resolve };
      this.#pending = p;
      this.#after(this.#ms, () => { if (this.#pending === p) this.#settle(NO); });
      send();
    });
  }

  onMsg(m){
    if (!m) return;
    ROUTE[!!this.#pending && answers(this.#pending, m)]({ settle: (x) => this.#settle(x), page: this.#page }, m);
  }

  #settle(m){
    const p = this.#pending;
    this.#pending = null;
    if (p) p.resolve(m);
  }
}
