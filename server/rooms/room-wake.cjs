// room-wake.cjs — RoomWake: the first entry into a sleeping room
// (wakeRoom) and the watchers' bundles: of a sleeping room (sleepBundleOf,
// watchAsleep) and of a running one (watchRunning).
/* SOLID split Task 11. The sleep side (the last seat gone, kill, wipe,
   the owned maze's room) is RoomSleep (room-sleep.cjs). This class is the
   higher one: it takes SnapJudge (endSwap), Lockstep (relayCmd), Outcomes
   (noteFrom), OwnerCommands, Seats and RoomMaps, all built before it.
   SnapJudge's siegeNow wakes the owned maze through the "wakeRoom" event
   on RelayEvents, which the composition root hands to this.wakeRoom.
   refuseC comes from server/protocol/wire.cjs (Task 13), passed in.
   Economy Task 7 (F5): a wake that seats its entrant (a join's, an owned
   maze's, siegeNow's) emits "joined"; a missing bus is NO_EVENTS. */
"use strict";
const { NO_EVENTS, emitJoined } = require("../events.cjs");

class RoomWake {
  constructor({ snapJudge, queries, roomMaps, lockstep, ownerCommands, timeline, outcomes, seats,
                refuseC, xcHoldMs, events = NO_EVENTS }) {
    this.snapJudge = snapJudge;     // SnapJudge (endSwap)
    this.queries = queries;         // SeatQueries (reserved)
    this.roomMaps = roomMaps;       // RoomMaps (mapOptsOf, bundleOf)
    this.lockstep = lockstep;       // Lockstep (relayCmd)
    this.ownerCommands = ownerCommands; // OwnerCommands (the XC queue at the wake)
    this.timeline = timeline;       // RoomTimeline (pushLog, seedTop)
    this.outcomes = outcomes;       // Outcomes (noteFrom)
    this.seats = seats;             // Seats (seatsChanged)
    this.refuseC = refuseC;         // (ws, key, args) -> {t:"C", refused}
    this.xcHoldMs = xcHoldMs;       // XC_HOLD_MS: a carried XC's hold
    this.events = events;           // RelayEvents ("joined")
  }

  /* Task 19 fix round 1 (net §6.4.5, §6.8; siege §7.3): the watcher of an
     empty maze (the commander from the lobby's WATCH) sees it standing on
     its snap. The bundle is the snap itself: T0 = C = at, no tail, no open
     seat, no line, no cmds — the watcher's feed has nothing to run, so its
     world stands still, and the room stays asleep (nothing here touches
     its archive, clock or queue). It is built on a shim room (the woken
     entrant's shape: a hole [0, at), the same base) so the world, map and
     plugin envelope come out exactly as the wake bundle's; then the
     entrant's parts are dropped. The wake later sends the watchers the
     wake bundle as before, and the page restarts from it. */
  sleepBundleOf(r, mo) {
    const sn = r.snap, at = sn && sn.at;
    if (!Number.isInteger(at) || at < 1) return { ok: false, why: "без снимка" };
    const shim = { seed: r.seed, N: r.N, worldOpts: r.worldOpts, plugins: r.plugins,
                   rules: r.rules, mode: r.mode, base: sn.data, baseAt: at, baseTick: sn.wtick,
                   arch: new Map(), free: new Set(), cmds: new Map(), vac: new Map() };
    shim.vac.set(0, [[0, at]]);
    for (let i = 1; i < r.N; i++) shim.free.add(i);
    const b = this.roomMaps.bundleOf(shim, mo);
    if (!b.ok) return b;
    b.msg.tail = b.msg.tail.map(() => []);
    b.msg.out = []; b.msg.tl = []; b.msg.hs = []; b.msg.cmds = [];
    b.msg.asleep = 1;
    return b;
  }
  /* Task 9 (net §6.8): the first entry into a sleeping room. A fresh
     archive starts at the snap's next tick `at`: the entrant's hole is
     [0, at) (its hero comes in at at), every other seat is a hole from at;
     the bundle is the snap itself (T0 = C = at, fresh: the relay's top is
     at - 1). The owner gets its seat back; anybody else the lowest seat
     that is not reserved. Then the steward and the XC queue (in arrival
     order) go to the entrant. */
  wakeRoom(r, ws, nick) {
    this.snapJudge.endSwap(ws);                          // final review m1: a new lock
    const sn = r.snap, at = sn.at;
    let seat = -1;
    if (Number.isInteger(r.ownerSeat) && r.owner && ws.cid === r.owner) seat = r.ownerSeat;
    else for (let i = 0; i < r.N; i++) if (!this.queries.reserved(r, i, ws)) { seat = i; break; }
    if (seat < 0) { ws.send(JSON.stringify({ t: "full", runд: false })); return; }
    const mo = this.roomMaps.mapOptsOf(r);
    if (mo === null) { this.refuseC(ws, "refused.noMap", { map: r.map }); return; }
    r.arch = new Map(); r.vac = new Map(); r.cmds = new Map(); r.top = new Map();
    r.takers = new Map(); r.pending = new Map(); r.oRep = new Map(); r.oDone = new Map();
    r.hrec = new Map(); r.free = new Set(); r.players = new Array(r.N).fill(null);
    r.leadAt = new Map(); r.lead = undefined;      // net §6.7: a fresh clock
    for (let i = 0; i < r.N; i++) {
      if (i === seat) { r.vac.set(i, [[0, at]]); continue; }
      r.free.add(i);
      r.vac.set(i, [[at, null]]);
    }
    r.maxT = at; r.base = sn.data; r.baseAt = at; r.baseTick = sn.wtick;
    r.players[seat] = ws;
    ws.nick = nick; ws.room = r; ws.idx = seat; ws.__idx = seat;
    ws.rx = 0; ws.tx = 0; ws.dropFor = 0;
    // world-map Task 8 (R3): the portalIn at the wake tick (in the bundle)
    this.lockstep.relayCmd(r, at, seat, ws);
    // final review: a queued XC that targets the entrant's seat is never
    // its to carry — the relay stamps it at the wake tick (in the bundle)
    if (r.xc) for (const e of Array.from(r.xc.values()))
      if (!e.late && e.target === seat) this.ownerCommands.selfStampXC(r, e, at, false);
    const b = this.roomMaps.bundleOf(r, mo);
    if (!b.ok) {
      r.players[seat] = null; ws.room = null; ws.idx = -1;
      r.free.add(seat); r.vac.set(seat, [[at, null]]);
      this.timeline.pushLog(r, { q: ++r.seq, t: "C", refused: b.why });
      console.log("[stая " + r.code + "] събуждане: отказ — " + b.why);
      this.refuseC(ws, "refused.archive");
      return;
    }
    r.sleeping = false;
    this.ownerCommands.noteSeatCid(r, seat, ws);
    this.timeline.seedTop(r, seat, at - 1);
    this.outcomes.noteFrom(r, ws, at);
    const wm = JSON.stringify(b.msg);
    b.msg.seat = seat; b.msg.resumeAt = at; b.msg.fresh = 1;
    /* Fix round 1 (net §6.4.5): the queued XC ride in the wake bundle as
       carry [{id, seat, c}] in arrival order, handed to the entrant here.
       It stamps them at `at` before its first I frame; an XR after the
       bundle would reach it behind that frame and land at at + D. */
    const carry = [];
    if (r.xc) for (const e of r.xc.values()) {
      if (e.late || this.ownerCommands.holds(r, e)) continue;   // late: carryXC drops it below
      e.cws = ws;
      this.ownerCommands.armXC(r, e, true);
      this.ownerCommands.holdXC(r, e, true);
      carry.push({ id: e.id, seat: e.seat, c: e.c, hold: this.xcHoldMs });
    }
    if (carry.length) b.msg.carry = carry;
    ws.send(JSON.stringify(b.msg));
    if (r.owner && ws.cid === r.owner) ws.send(JSON.stringify({ t: "owned", tick: r.ownedAt }));
    for (let s = 0; s < r.N; s++)
      if (s !== seat) ws.send(JSON.stringify({ t: "V", seat: s, from: at, codes: [] }));
    for (const wt of (r.watch || [])) if (wt.readyState === 1) wt.send(wm);
    this.timeline.pushLog(r, { q: ++r.seq, t: "WAKE", seat: seat, at: at, wtick: sn.wtick });
    console.log("[stая " + r.code + "] събуждане: седалка " + seat + " от снимката (тик " + at + ")");
    this.seats.seatsChanged(r, ws);
    emitJoined(this.events, r, seat, ws);          // economy Task 7: the seat is live
  }
  /* Task 19 fix round 1: the watcher of an empty (asleep) maze — the
     frozen snap bundle first (the page builds the standing maze and the
     commander panel), then the steward line that says the maze is empty.
     The room sleeps on. true = the socket now watches. */
  watchAsleep(r, ws) {
    const mo = this.roomMaps.mapOptsOf(r);
    const b = mo === null ? { ok: false, why: "карта " + r.map } : this.sleepBundleOf(r, mo);
    if (!b.ok) {
      this.timeline.pushLog(r, { q: ++r.seq, t: "C", refused: b.why });
      console.log("[stая " + r.code + "] наблюдател на празен лабиринт: отказ — " + b.why);
      this.refuseC(ws, mo === null ? "refused.noMap" : "refused.archive", mo === null ? { map: r.map } : undefined);
      return false;
    }
    ws.watch = true; ws.room = r;
    (r.watch = r.watch || []).push(ws);
    ws.send(JSON.stringify(b.msg));
    ws.send(JSON.stringify({ t: "steward", seat: -1, live: 0 }));
    return true;
  }
  /* late-join v1 (MECH §2, P3-lite): the watcher of a running room. The
     bundle comes FROM THE ARCHIVE: snapshot at T0 + the tail to the last
     full coverage. A hole or too short an archive = a refusal, never a
     patch of zeros. true = the socket now watches. */
  watchRunning(r, ws) {
    const mo = this.roomMaps.mapOptsOf(r);
    if (mo === null) {
      this.timeline.pushLog(r, { q: ++r.seq, t: "C", refused: "карта " + r.map });
      this.refuseC(ws, "refused.noMap", { map: r.map });
      console.log("[stая " + r.code + "] late join: отказ — карта " + r.map);
      return false;
    }
    const b = this.roomMaps.bundleOf(r, mo);
    if (!b.ok) {
      this.timeline.pushLog(r, { q: ++r.seq, t: "C", refused: b.why });
      console.log("[staya " + r.code + "] late join: отказ — " + b.why);
      this.refuseC(ws, "refused.archive");
      return false;
    }
    ws.watch = true; ws.room = r;
    (r.watch = r.watch || []).push(ws);
    const kb = (JSON.stringify(b.msg).length / 1024).toFixed(1);
    this.timeline.pushLog(r, { q: ++r.seq, t: "C", надб: kb + "KB T0=" + b.T0 +
                  " tail=" + (b.C - b.T0) });
    console.log("[stая " + r.code + "] late join: bundle " + kb +
                "KB (T0=" + b.T0 + ", опашка " + (b.C - b.T0) +
                " кода) — наблюдател без седалка");
    ws.send(JSON.stringify(b.msg));
    return true;
  }
}

module.exports = { RoomWake };
