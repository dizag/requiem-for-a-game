// seat-ack.cjs — SeatAck: the ack a of a seat's frame link (UDP plan §3):
// a <= the relay's top of the seat, and every tick <= a is in the seat's
// archive (contig: scanned up from where the link opened). The page widens
// its batch tail back to a+1 and keeps its X window under it
// (relay-link.js). No archive (a room without rules): a = top.
"use strict";

const GIVE_UP = 120;   // a hole that old is no longer healed: a = top

class SeatAck {
  /** topOf(r, idx), archOf(r, idx) -> Map tick->code | undefined */
  constructor({ topOf, archOf }) {
    this.topOf = topOf; this.archOf = archOf;
    this.contig = new WeakMap();   // ws -> its contiguous archive frontier
  }
  // ws's seat now, or null (a watcher, a socket that left its seat)
  seatOf(ws) {
    const r = ws.room;
    if (!r || ws.watch || !(ws.idx >= 0) || !r.players || r.players[ws.idx] !== ws) return null;
    return r;
  }
  /** the link opened: the scan starts at today's top */
  open(ws) {
    const r = this.seatOf(ws);
    this.contig.set(ws, r ? this.topOf(r, ws.idx) : -1);
  }
  /** -> a (an integer >= -1), or null when ws holds no seat */
  ackOf(ws) {
    const r = this.seatOf(ws);
    if (!r) return null;
    const top = this.topOf(r, ws.idx);
    const arch = this.archOf(r, ws.idx);
    if (!arch) return top;
    let c = this.contig.has(ws) ? this.contig.get(ws) : top;
    while (c < top && arch.has(c + 1)) c++;
    if (top - c > GIVE_UP) c = top;
    this.contig.set(ws, c);
    return Math.min(top, c);
  }
}

module.exports = { SeatAck, GIVE_UP };
