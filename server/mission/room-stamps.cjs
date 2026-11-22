// room-stamps.cjs — RoomStamps: the relay stamps its own command into a
// running room (economy plan, Task 7). The command goes in at the room's
// revival tick (the measured edge of the live pages + margin), is archived
// in r.cmds, logged {t:"RS"} and sent as an X to every seat and watcher —
// as OwnerCommands.selfStampXC stamps an owner's command.
/* Economy Task 7 (preflight F8): a command is archived under a live seat,
   never under a null one (a page applies cmd with that seat; a null seat
   fails cmdRights). A seat's command (kit, give, carry) is stamped by that
   seat and only while it is live. A room-wide one (seat null: pkgPlace,
   pkgClear, pkgDrop) is stamped by the first live seat; its target is read
   from the command alone. The kinds it stamps are relay-only
   (relay-limits.cjs RELAY_ONLY), so no page may send them itself. */
"use strict";

// stateless: the room plays its round now (started, awake, with its archive)
const isRunning = (r) => !!(r && r.started && !r.sleeping && r.cmds);

class RoomStamps {
  constructor({ timeline, clock, queries, sendX }) {
    this.timeline = timeline;       // RoomTimeline (revivalTick, pushLog)
    this.clock = clock;             // { now }
    this.queries = queries;         // SeatQueries (seatLive)
    this.sendX = sendX;             // (r, tick, seat, c, but) -> the relay's own X to the room
  }

  // the seat that stamps c: the seat itself if live, else (seat null) the
  // first live seat; -1 = none
  stamperOf(r, seat) {
    if (seat === null || seat === undefined) {
      for (let i = 0; i < r.N; i++) if (this.queries.seatLive(r, i)) return i;
      return -1;
    }
    return Number.isInteger(seat) && seat >= 0 && seat < r.N && this.queries.seatLive(r, seat) ? seat : -1;
  }

  // the tick a stamp into r would land at now, or null (not running);
  // artifacts T10 fix 1: KitBook's SeatSince mark on an unstamped join
  tickOf(r) {
    return isRunning(r) ? this.timeline.revivalTick(r, this.clock.now(), null).at : null;
  }

  // c into the running room r -> the tick it lands at, or null (not stamped)
  stamp(r, seat, c) {
    if (!isRunning(r)) return null;
    const by = this.stamperOf(r, seat);
    if (by < 0) return null;
    const tick = this.timeline.revivalTick(r, this.clock.now(), null).at;
    let list = r.cmds.get(tick);
    if (!list) r.cmds.set(tick, (list = []));
    list.push([by, c]);
    this.timeline.pushLog(r, { q: ++r.seq, t: "RS", k: c.k, tk: tick, за: by });
    this.sendX(r, tick, by, c, null);
    return tick;
  }
}

module.exports = { RoomStamps, isRunning };
