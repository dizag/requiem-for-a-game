// src/app/fee/model.js — economy Task 14: the owner's transit fee field, as
// plain data. Pure: no DOM, no socket, no time.
//   parse(text) -> the fee the owner typed, digits only, else null (the
//   relay clamps it to transit.feeMin..feeMax);
//   apply(msg): the relay's {t:"fee", code, fee, refused?} answer;
//   bad(code): the owner typed no number for that maze;
//   codeFor(place, s): the square the field at `place` is for, "" = none
//   (the field hides: the player owns no square there);
//   asked(code) -> true once per code (the wiring's first read of it);
//   panel(place, s, nums) -> {show, code, v, min, max, step, note} — owner
//   2026-12-08: a slider TRANSIT_FEE_MIN..MAX, v = the fee as the relay
//   last said (TRANSIT_FEE before any answer); a read's answer has no note.
//   s: PageState's readings {cur, curCode, homeCode, mine}.

const DIGITS = /^\d+$/;

// the maze I own: my MY MAZE when it is mine, else the first one I hold
const firstOwned = (s) => (s.mine.has(s.homeCode) ? s.homeCode : (s.mine.values().next().value || ""));
// the maze I play in, when it is mine
const ownMaze = (s) => (s.cur && s.mine.has(s.curCode) ? s.curCode : "");
// a field's place -> the square it sets the fee of. The map's field sits
// right above the HUD's: in my own maze the HUD's field is the one (the map's
// hides, else the box shows twice); elsewhere the map's sets my first maze
const PLACES = {
  lobby: (s) => firstOwned(s),
  map: (s) => (ownMaze(s) ? "" : firstOwned(s)),
  hud: (s) => ownMaze(s),
};
// the same places hold the owner's tempo slider (src/app/tempo/model.js)
export const OWNED_PLACES = PLACES;
// a reply -> the field's note
const NOTE = {
  saved: (r) => ({ key: "fee.saved", args: { fee: r.fee } }),
  refused: (r) => ({ key: r.refused }),
};

export class FeeModel {
  #notes = new Map();   // code -> {fee, refused, read}
  #asked = new Set();   // the codes read once

  parse(text){
    const s = typeof text === "string" ? text.trim() : "";
    return DIGITS.test(s) ? Number(s) : null;
  }

  apply(m){
    if (!m || m.t !== "fee" || typeof m.code !== "string") return;
    const old = this.#notes.get(m.code);
    // a refusal for no square carries no fee: the last one stays
    const fee = Number.isFinite(m.fee) ? m.fee : (old ? old.fee : null);
    this.#notes.set(m.code, { fee, refused: typeof m.refused === "string" ? m.refused : "", read: m.read === true });
  }

  bad(code){
    const old = this.#notes.get(code);
    this.#notes.set(code, { fee: old ? old.fee : null, refused: "refused.feeValue", read: false });
  }

  asked(code){
    if (this.#asked.has(code)) return false;
    this.#asked.add(code);
    return true;
  }

  codeFor(place, s){ return Object.hasOwn(PLACES, place) ? PLACES[place](s) : ""; }

  panel(place, s, nums){
    const code = this.codeFor(place, s), r = code ? this.#notes.get(code) : null;
    return { show: !!code, code, v: r && r.fee !== null ? r.fee : nums.TRANSIT_FEE,
             min: nums.TRANSIT_FEE_MIN, max: nums.TRANSIT_FEE_MAX, step: nums.TRANSIT_FEE_STEP,
             note: r && !r.read ? NOTE[r.refused ? "refused" : "saved"](r) : null };
  }
}
