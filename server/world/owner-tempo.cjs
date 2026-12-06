// owner-tempo.cjs — OwnerTempo: the owner's tempo slider of a maze (maze
// tempo plan, Task 5). {t:"tempo", code} reads it, {t:"tempo", code, v}
// sets it: only the owner of the maze at `code` (its record's CID), only a
// value sliderFits (tempo.min..max on tempo.step), and a change at most
// once per tempo.cooldown per maze. The slider lands on the square
// (grid.setTempo) and goes to the store (saveGrid); the running room hears
// it from `sync` (TempoSync.change), the maps that know the square are sent
// again (the badge).
// The answer is always {t:"tempo", code, v, pct, wait}: v the slider as it
// stands (TEMPO_PCT with none; null for no square), pct the maze's final
// percent (tempoOf), wait the whole seconds until the next change is
// allowed (0 = now). A refusal adds refused: the key — refused.tempoOwner,
// refused.tempoValue, refused.tempoWait (with n: the seconds).
// A set to the value it already has is answered as it stands: nothing is
// stored, no cooldown starts.
/* Ids: the owner is ws.cid. A socket without one gets no answer. The
   cooldown is the relay's memory only (a Map by code): a restart forgets
   it. */
"use strict";

const { DEFAULTS } = require("../../src/config/numbers.js");
const { TEMPO_PCT, tempoOf, sliderFits } = require("../../src/config/tempo.js");

const sendTo = (ws, m) => ws.send(JSON.stringify(m));
const SEC_MS = 1000;
const own = Object.prototype.hasOwnProperty;
// by "the message carries a value": a set, or a read
const isSet = (m) => own.call(m, "v");

class OwnerTempo {
  constructor({ records, homes, knowledge, sync, clock, nums = DEFAULTS, send = sendTo }) {
    this.records = records;         // MazeRecords (recAt: the maze's owner)
    this.homes = homes;             // HomeSquares (grid.byCode, grid.setTempo, saveGrid)
    this.knowledge = knowledge;     // MapKnowledge (pushKnowers: the maps repaint)
    this.sync = sync;               // TempoSync (change: the running room hears it)
    this.clock = clock;             // { now }
    this.nums = nums;               // TEMPO_MIN / MAX / STEP / COOLDOWN, the bases
    this.send = send;               // (ws, msg) -> the reply
    this.changedAt = new Map();     // code -> clock.now() of its last accepted change
    // the refusals in their order: the first that holds is the answer
    this.REFUSALS = [
      ["refused.tempoOwner", (pid, sq) => !this.owns(pid, sq)],
      ["refused.tempoValue", (pid, sq, m) => isSet(m) && !sliderFits(m.v, this.nums)],
      ["refused.tempoWait", (pid, sq, m) => this.changes(sq, m) && this.waitOf(sq.code) > 0,
       (sq) => ({ n: this.waitOf(sq.code) })],
    ];
  }

  owns(pid, sq) {
    const rec = sq ? this.records.recAt(sq) : null;
    return !!rec && rec.cid === pid;
  }
  sliderOf(sq) { return sq.tempo ?? TEMPO_PCT; }
  // a set to another value than the square's
  changes(sq, m) { return isSet(m) && m.v !== this.sliderOf(sq); }
  // whole seconds until the maze at `code` may change again
  waitOf(code) {
    if (!this.changedAt.has(code)) return 0;
    const left = this.changedAt.get(code) + this.nums.TEMPO_COOLDOWN - this.clock.now();
    return Math.max(0, Math.ceil(left / SEC_MS));
  }
  // the answer for the square as it stands (no square: nulls)
  stateOf(code, sq) {
    if (!sq) return { t: "tempo", code, v: null, pct: null, wait: 0 };
    const v = this.sliderOf(sq);
    return { t: "tempo", code, v, pct: tempoOf(sq.form, v, this.nums), wait: this.waitOf(sq.code) };
  }

  // {t:"tempo", code[, v]}
  onTempo(ws, m) {
    const pid = ws.cid;
    if (!pid || !m) return;
    const code = m.code, grid = this.homes.grid;
    const sq = (typeof code === "string" && grid) ? grid.byCode(code) : null;
    const no = this.REFUSALS.find(([, holds]) => holds(pid, sq, m));
    if (no) {
      const more = no[2] ? no[2](sq) : {};
      this.send(ws, { ...this.stateOf(code, sq), refused: no[0], ...more });
      return;
    }
    if (this.changes(sq, m)) this.change(grid, sq, m.v);
    this.send(ws, this.stateOf(code, grid.byCode(code)));   // byCode copies: read it again
  }

  // the accepted change: stored, the cooldown starts, the room and the maps hear
  change(grid, sq, v) {
    grid.setTempo(sq.code, v);
    this.homes.saveGrid();
    this.changedAt.set(sq.code, this.clock.now());
    this.sync.change(sq.code);
    this.knowledge.pushKnowers(sq.x, sq.y);
  }
}

module.exports = { OwnerTempo };
