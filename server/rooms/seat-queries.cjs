// seat-queries.cjs — SeatQueries: who plays now. A seat with a live socket
// that is not a hole (a taker counts), the owner's reserved seat, and the
// number of live seats.
/* SOLID split Task 9. These read only the room and its sockets: no state,
   no collaborators. They are apart from Seats (the seat lifecycle) because
   OwnerCommands and Conquest need them and are built before Seats, which
   in turn needs OwnerCommands, Transits, Cooldowns and Conquest: built
   first, this class breaks that cycle without a forward reference. */
"use strict";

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
}

module.exports = { SeatQueries };
