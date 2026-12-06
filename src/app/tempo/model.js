// src/app/tempo/model.js — maze tempo Task 8: the owner's tempo slider, as
// plain data. Pure: no DOM, no socket, no time.
//   apply(msg): the relay's {t:"tempo", code, v, pct, wait, refused?, n?};
//   codeFor(place, s): the square the slider at `place` is for, "" = none
//   (the same places as the fee field, fee/model.js OWNED_PLACES);
//   asked(code) -> true once per code (the wiring's first read of it);
//   keep(mine): forgets the mazes that are no longer mine;
//   waitOf(code) -> the seconds the relay last said to wait (0 = none);
//   panel(place, s, nums) -> {show, code, v, min, max, step, locked, note}
//   — v: the slider as the relay last said (TEMPO_PCT before any answer),
//   locked: a change must wait, note: {key, args}|null.
//   s: PageState's readings {cur, curCode, homeCode, mine}.
import { OWNED_PLACES } from "../fee/model.js";
import { TEMPO_PCT } from "../../config/tempo.js";

// what an answer says, in the order looked at: the first that holds
const KINDS = [
  ["refused", (a) => !!a.refused],
  ["saved", (a) => a.wait > 0 && a.moved],
  ["wait", (a) => a.wait > 0],
  ["none", () => true],
];
// an answer's kind -> the slider's note
const NOTE = {
  refused: (a) => ({ key: a.refused, args: { n: a.n } }),
  saved: (a) => ({ key: "tempo.saved", args: { pct: a.pct } }),
  wait: (a) => ({ key: "tempo.wait", args: { n: a.wait } }),
  none: () => null,
};
const kindOf = (a) => KINDS.find(([, holds]) => holds(a))[0];
const secs = (v) => (Number.isFinite(v) && v > 0 ? Math.ceil(v) : 0);

export class TempoModel {
  #last = new Map();    // code -> {v, pct, wait, refused, n, moved}
  #asked = new Set();   // the codes read once

  apply(m){
    if (!m || m.t !== "tempo" || typeof m.code !== "string") return;
    const old = this.#last.get(m.code);
    // a refusal for no square carries no slider: the last one stays
    const v = Number.isInteger(m.v) ? m.v : (old ? old.v : TEMPO_PCT);
    this.#last.set(m.code, {
      v, pct: Number.isInteger(m.pct) ? m.pct : v, wait: secs(m.wait),
      refused: typeof m.refused === "string" ? m.refused : "", n: secs(m.n),
      moved: !old || old.v !== v,
    });
  }

  codeFor(place, s){ return Object.hasOwn(OWNED_PLACES, place) ? OWNED_PLACES[place](s) : ""; }

  asked(code){
    if (this.#asked.has(code)) return false;
    this.#asked.add(code);
    return true;
  }

  keep(mine){
    for (const c of [...this.#asked]) if (!mine.has(c)) this.#asked.delete(c);
    for (const c of [...this.#last.keys()]) if (!mine.has(c)) this.#last.delete(c);
  }

  waitOf(code){ const a = this.#last.get(code); return a ? a.wait : 0; }

  panel(place, s, nums){
    const code = this.codeFor(place, s), a = code ? this.#last.get(code) : null;
    return { show: !!code, code, v: a ? a.v : TEMPO_PCT,
             min: nums.TEMPO_MIN, max: nums.TEMPO_MAX, step: nums.TEMPO_STEP,
             locked: !!a && a.wait > 0, note: a ? NOTE[kindOf(a)](a) : null };
  }
}
