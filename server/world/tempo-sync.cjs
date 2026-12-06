// tempo-sync.cjs — TempoSync: the relay brings a maze's tempo into its room
// (maze tempo plan, Task 6). The tempo a maze should run at is its
// square's: tempoOf(the map, the owner's slider). The room hears it as the
// relay-only command {k:"tempo", pct, at} (RoomStamps; the tempo plugin
// applies pct from tick `at` on):
//  - change(code): the owner moved the slider — into the room that plays
//    on that square now, with the countdown (at = the landing tick +
//    tempo.countdown);
//  - onJoin(r): a seat was given in a round — when the round does not run
//    at the square's tempo yet (a new round of a maze set earlier, a woken
//    snapshot older than the slider), at once (at 0).
// Nothing is stamped when the round already runs at that percent, so a
// maze at 100 on a map at 100 never gets the command.
/* What a round runs at is kept per r.cmds (a new round or a wake makes a
   new archive; a gone round's entry goes with it): the last percent
   stamped; before any, a round on a snapshot (readsBase: a wake or the
   owner's close snap) is read from the snapshot's tempo layer; one with a
   pending change, or an unreadable one, is unknown (null: it is stamped); a fresh round starts at TEMPO_PCT. A stamp that did not
   land (no live seat, not running) is not remembered: the next join
   brings it. A room without the tempo plugin (an older record) or without
   a square is never stamped. */
"use strict";

const { DEFAULTS } = require("../../src/config/numbers.js");
const { TEMPO_PCT, tempoOf } = require("../../src/config/tempo.js");
const { readsBase } = require("../mission/seat-marks.cjs");

const TEMPO_PLUGIN = "tempo";
const isObj = (v) => !!v && typeof v === "object";
const hasTempo = (r) => Array.isArray(r.plugins) && r.plugins.includes(TEMPO_PLUGIN);
const sameSq = (a, sq) => !!a && a.x === sq.x && a.y === sq.y && a.gen === sq.gen;
const pctOr = (v) => (Number.isInteger(v) ? v : null);
// by "the snapshot has a change that waits": its tick belongs to the round
// the snapshot was taken in (a rebuilt round's clock starts again), so the
// percent is unknown and the square's is stamped at once
const BASE_PCT = {
  true:  () => null,
  false: (L) => pctOr(L.pct),
};
// the percent a snapshot's round runs at, or null (cannot be read)
function baseTempo(base) {
  const L = isObj(base) && isObj(base.layers) ? base.layers.tempo : null;
  if (!isObj(L)) return null;
  return BASE_PCT[isObj(L.next)](L);
}
// by "the round starts on a snapshot": what it runs at before any stamp
const START = {
  true:  (r) => baseTempo(r.base),
  false: () => TEMPO_PCT,
};

class TempoSync {
  constructor({ registry, homes, stamps, nums = DEFAULTS }) {
    this.registry = registry;       // RoomRegistry (values)
    this.homes = homes;             // HomeSquares (grid.byCode, grid.at)
    this.stamps = stamps;           // RoomStamps (stamp, tickOf)
    this.nums = nums;               // TEMPO_COUNTDOWN, the bases
    this.rounds = new WeakMap();    // r.cmds -> { pct } the round runs at
  }

  // the percent r's maze should run at, or null (never stamped)
  want(r) {
    const grid = this.homes.grid;
    if (!r || !r.sq || !grid || !hasTempo(r)) return null;
    const sq = grid.at(r.sq.x, r.sq.y);
    return sq && sq.gen === r.sq.gen ? tempoOf(sq.form, sq.tempo, this.nums) : null;
  }
  // the percent r's round runs at as far as the relay knows (null: unknown)
  have(r) {
    if (!r.cmds) return null;
    let known = this.rounds.get(r.cmds);
    if (!known) this.rounds.set(r.cmds, (known = { pct: START[readsBase(r)](r) }));
    return known.pct;
  }
  // bring r to its square's tempo from tick `at` (a function of the landing tick)
  bring(r, atOf) {
    const want = this.want(r);
    if (want === null || want === this.have(r)) return;
    const now = this.stamps.tickOf(r);
    if (now === null) return;
    const tick = this.stamps.stamp(r, null, { k: "tempo", pct: want, at: atOf(now) });
    if (tick !== null && r.cmds) this.rounds.get(r.cmds).pct = want;
  }

  // the owner changed the slider of the maze at `code`
  change(code) {
    const grid = this.homes.grid, sq = grid ? grid.byCode(code) : null;
    if (!sq) return;
    for (const r of this.registry.values())
      if (sameSq(r.sq, sq)) this.bring(r, (now) => now + this.nums.TEMPO_COUNTDOWN);
  }
  // a seat was given in r's round
  onJoin(r) { this.bring(r, () => 0); }
}

module.exports = { TempoSync };
