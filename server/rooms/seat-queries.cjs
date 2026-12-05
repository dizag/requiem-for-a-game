// seat-queries.cjs — SeatQueries: who plays now. A seat with a live socket
// that is not a hole (a taker counts), the owner's reserved seat, and the
// number of live seats; seatState, the one answer to "where is my seat?".
/* SOLID split Task 9. These read only the room and its sockets: no state,
   no collaborators. They are apart from Seats (the seat lifecycle) because
   OwnerCommands and Conquest need them and are built before Seats, which
   in turn needs OwnerCommands, Transits, Cooldowns and Conquest: built
   first, this class breaks that cycle without a forward reference. */
"use strict";

// another socket than `ws` holds seat s and is open
const liveOther = (r, s, ws) => {
  const p = r.players[s];
  return !!p && p !== ws && p.readyState === 1;
};

/* Seat states (2026-12-05): the rules in order, the first that holds wins.
   Each is (r, seat, ws, now) -> bool; r is a started, awake room. */
const STATE_RULES = [
  // net §6.3а: the owner's seat is never another identity's, cut or not
  ["taken", (r, s, ws, now, q) => q.reserved(r, s, ws)],
  ["away", (r, s) => !!(r.pending && r.pending.get(s) && r.pending.get(s).cut)],
  // final review I3: my own stale socket (same identity) still looks live —
  // the seat is handed to the asking socket, never refused as taken
  ["handover", (r, s, ws) => liveOther(r, s, ws) && !!ws.cid && r.players[s].cid === ws.cid],
  ["taken", (r, s, ws) => liveOther(r, s, ws)],
  ["paused", (r, s, ws, now) => (!!r.pending && r.pending.has(s)) ||
                                 ((r.players[s] && r.players[s].pausedUntil) || 0) > now],
  ["free", (r, s) => !!r.free && r.free.has(s)],
];

class SeatQueries {
  // a seat that plays now: a live socket, not a hole (a taker counts)
  seatLive(r, i) {
    const p = r.players[i];
    return !!p && p.readyState === 1 &&
           !(r.free && r.free.has(i) && !(r.takers && r.takers.has(i)));
  }
  // net §6.3а: the owner's seat is never handed to another identity
  reserved(r, s, ws) {
    return Number.isInteger(r.ownerSeat) && s === r.ownerSeat &&
           !!r.owner && ws.cid !== r.owner;
  }
  // Task 9: the steward (= the carrier) and the number of live seats
  liveCount(r) {
    let n = 0;
    for (let i = 0; i < r.N; i++) if (this.seatLive(r, i)) n++;
    return n;
  }
  // "play"|"paused"|"away"|"free"|"taken"|"handover"|"none" — the seat as
  // `ws` would find it ("handover": my identity's other live socket holds it)
  seatState(r, seat, ws, now = Date.now()) {
    if (!r || r.sleeping || !r.started) return "none";
    const hit = STATE_RULES.find(([, holds]) => holds(r, seat, ws, now, this));
    return hit ? hit[0] : "play";
  }
}

module.exports = { SeatQueries };
