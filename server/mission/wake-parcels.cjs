// wake-parcels.cjs — WakeParcels: economy final review I2. A round that
// starts on a snapshot (a wake, or MY MAZE's saved close snap: readsBase)
// draws the packages of that snapshot, which may be older than what the
// relay's MissionBook knows: a package placed after it is missing, one
// taken after it is back. At the round's first join the snapshot's parcels
// are set against the book's floor missions of the room's code:
//   a parcel no floor mission lies on -> pkgClear (room-wide);
//   a floor mission whose cell is not a parcel (or is not known yet)
//     -> "lost", so MissionCarry.placeLost places it again.
// A base it cannot read (no mission layer) changes nothing. Once a round
// (WeakSet by r.cmds, as SeatMarks).
"use strict";

const { CELL_KEY } = require("../../src/core/units.js");
const { readsBase } = require("./seat-marks.cjs");

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const keyOf = (c) => c.x * CELL_KEY + c.y;
const cellOf = (k) => ({ x: Math.trunc(k / CELL_KEY), y: k % CELL_KEY });
const LOST = { where: "lost", cell: null, cid: null, seat: null, handUntil: null };

// the parcel keys of a snapshot's mission layer, or null when unreadable
function parcelsIn(base) {
  const L = isObj(base) && isObj(base.layers) ? base.layers.mission : null;
  if (!isObj(L) || !Array.isArray(L.parcels)) return null;
  return new Set(L.parcels.filter(Number.isInteger));
}

class WakeParcels {
  constructor({ book, stamps }) {
    this.book = book;               // MissionBook (find, set)
    this.stamps = stamps;           // RoomStamps (stamp)
    this.done = new WeakSet();      // r.cmds of the rounds already set
  }

  // r's round: its base's parcels against the book's floor missions (once)
  onJoin(r) {
    if (!r.cmds || this.done.has(r.cmds) || !readsBase(r)) return;
    this.done.add(r.cmds);
    const left = parcelsIn(r.base);
    if (!left) return;
    for (const m of this.book.find((o) => o.where === "floor" && o.code === r.code)) {
      if (m.cell && left.delete(keyOf(m.cell))) continue;
      this.book.set(m.id, LOST);
    }
    for (const k of left) this.stamps.stamp(r, null, { k: "pkgClear", ...cellOf(k) });
  }
}

module.exports = { WakeParcels, parcelsIn };
