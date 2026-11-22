// seat-since.cjs — SeatSince: per round, the tick from which each seat's
// pack reports are its current player's (artifacts plan Task 10 fix 1,
// spec §6.9 "never doubles"). A pack report is an absolute overwrite of
// the seat's player's kit, and the relay names that player when the
// report is agreed. A seat that changed hands inside the lag window would
// otherwise get a report of the old player's hero (a tick before the new
// player's kit stamp) written into the new player's book — the old pack,
// counted twice. KitBook marks the tick of each join's kit stamp (or, with
// no stamp, the tick a stamp would land at) and drops a report of an
// earlier tick. Keyed by the round's archive (r.cmds), as SeatMarks: a new
// round starts with no marks; a seat with no mark takes every report.
"use strict";

class SeatSince {
  constructor() {
    this.rounds = new WeakMap();    // r.cmds -> Map seat -> tick
  }

  of(r) {
    let m = this.rounds.get(r.cmds);
    if (!m) this.rounds.set(r.cmds, (m = new Map()));
    return m;
  }

  // the seat's current player starts at `tick` (an integer; else no mark)
  mark(r, seat, tick) {
    if (r.cmds && Number.isSafeInteger(tick)) this.of(r).set(seat, tick);
  }

  // a report of `tick` on `seat` is the current player's
  owns(r, seat, tick) {
    if (!r.cmds) return true;
    const since = this.of(r).get(seat);
    return since === undefined || tick >= since;
  }
}

module.exports = { SeatSince };
