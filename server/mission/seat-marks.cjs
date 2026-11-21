// seat-marks.cjs — SeatMarks: per round of a room, the seats whose hero is
// KNOWN to hold nothing of one kind (KitBook: no paid kit; MissionCarry: no
// package, carry 0). A join stamps the absolute value only where the seat
// is not known clear (economy T9/T10 fix ruling 1b, T11 ruling).
/* A round is one r.cmds (a new room or a wake makes a new archive), so
   the marks are a WeakMap by r.cmds: a gone round's marks go with it. A
   fresh round (no base: no snapshot under its heroes) starts with every
   seat marked; a round woken on a snapshot (RoomWake: its base starts at
   the wake tick, r.baseAt) with none: its heroes may be stale. Decided at
   the round's first look, so a later accepted snap (moveBase) never
   changes it. Final review I1: an owned maze on its close snap (MY MAZE,
   steps-new-room: r.base with r.savedBase, no r.baseAt) is read as a woken
   round is — its heroes hold what the owner left there (paid bombs, a
   rescue, a safe end tick, a package). A landed zero stamp marks the seat; a non-zero
   stamp or a give (anything that may put the kind on the hero) clears it.
   One instance per kind: the marks of two kinds never mix.
   Economy T16: a woken round also starts with the seats whose hero holds
   nothing of the kind in the round's base snapshot (clearIn(base, seat),
   the kind's own reading; without one, none): the relay knows them as
   well as a fresh round's, so their zero stamp is skipped too (the owner's
   tests that pin a woken room's commands, before this plan, stay as they
   were). A base it cannot read counts as not clear. */
"use strict";

// by "the room starts fresh": the seats marked when the round starts
const seatsOf = (r) => Array.from({ length: r.N }, (_, i) => i);
const START = {
  true:  (r) => seatsOf(r),
  false: (r, clearIn) => seatsOf(r).filter((i) => clearIn(r.base, i) === true),
};
const NONE_CLEAR = () => false;
// the round starts on a snapshot its heroes may hold things in: a wake
// (r.baseAt) or the owner's saved close snap (r.savedBase)
const readsBase = (r) => Number.isInteger(r.baseAt) || r.savedBase === true;
// by "the seat is known clear now"
const MARK = {
  true:  (known, seat) => { known.add(seat); },
  false: (known, seat) => { known.delete(seat); },
};

class SeatMarks {
  constructor(clearIn = NONE_CLEAR) {
    this.rounds = new WeakMap();    // r.cmds -> Set of seats
    this.clearIn = clearIn;         // (base, seat) -> the hero holds none of the kind
  }

  of(r) {
    let known = this.rounds.get(r.cmds);
    if (!known) this.rounds.set(r.cmds, (known = new Set(START[!readsBase(r)](r, this.clearIn))));
    return known;
  }
  has(r, seat) { return this.of(r).has(seat); }
  // the seat is (on) or is no longer (!on) known clear in r's round
  set(r, seat, on) { MARK[!!on](this.of(r), seat); }
}

module.exports = { SeatMarks, readsBase };
