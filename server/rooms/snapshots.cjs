// snapshots.cjs — SnapJudge: the steward's world snaps. A snap is checked
// (onSnap), judged against the other live seats' hashes (noteH,
// judgeSnap), refused or accepted (refuseSnap, acceptSnap), and an
// accepted one becomes the room's base (moveBase). The owner's win snap
// turns its live room into the owned maze (siegeNow), with a swap guard on
// its socket (swapDrops, endSwap).
/* SOLID split Task 9. Built after Seats (siegeNow clears the room's
   timers with seats.clearRoomTimers); who plays now is SeatQueries. The
   relay numbers come in through the constructor. buildOwnedRoom
   (RoomSleep's, built before) and wakeRoom (the root emits "wakeRoom",
   which RoomWake, built later, takes: Task 11) come in as functions. */
"use strict";

// Siege Task 18 fix round 1: the messages the swap guard holds back
const SWAP_T = new Set(["I", "F", "H", "N", "p", "X", "XC", "O", "snap"]);

class SnapJudge {
  constructor({ registry, timeline, clock, queries, records, ownerCommands, roomMaps, createWorld,
                seats, buildOwnedRoom, wakeRoom, snapMax, oWait, hrecMax, swapMs, siegeSeats, dly }) {
    this.registry = registry;       // RoomRegistry (get, set, clearEnded)
    this.timeline = timeline;       // RoomTimeline (pushLog)
    this.clock = clock;             // { now, setTimeout, clearTimeout }
    this.queries = queries;         // SeatQueries (seatLive)
    this.records = records;         // MazeRecords (ownedRec, saveRec)
    this.ownerCommands = ownerCommands; // OwnerCommands (carrierOf: the steward)
    this.roomMaps = roomMaps;       // RoomMaps (mapOptsOf)
    this.createWorld = createWorld; // the core's createWorld
    this.seats = seats;             // Seats (clearRoomTimers)
    this.buildOwnedRoom = buildOwnedRoom; // (rec, live) -> the owned maze's room
    this.wakeRoom = wakeRoom;       // (r, ws, nick) -> the entrant wakes a sleeping room
    this.snapMax = snapMax;         // SNAP_MAX: JSON length of a snap's data
    this.oWait = oWait;             // O_WAIT: how long a snap waits for the others
    this.hrecMax = hrecMax;         // HREC_MAX: ticks of hashes kept per room
    this.swapMs = swapMs;           // SWAP_MS: the swap guard's longest life
    this.siegeSeats = siegeSeats;   // SIEGE_SEATS: the seats of an owned maze
    this.dly = dly;                 // DLY: the codes of the new lock's preload I
  }

  /* Task 9 (was B0 final fix 2a + 3, from the owner's ownedSnap): an
     accepted steward snap {at, wtick, h, data} becomes the room's base AT
     THE NET TICK AFTER IT (r.base, r.baseAt = at; r.baseTick = the world's
     own tick, which steps only in play/cool): every later bundle (resume /
     BACK / watcher / wake) rebuilds from it. Only when the relay can stand
     on it: it is not older than the base it replaces, and the archive of
     every seated seat already covers [0, at) (so C >= baseAt). Then the
     cmds below baseAt are pruned: no bundle starts below it any more. (The
     snap's restore and hash were checked when it arrived.) */
  moveBase(r, s) {
    if (!r.rules || !r.cmds || !s || !Number.isInteger(s.at)) return false;
    if (Number.isInteger(r.baseAt) && s.at < r.baseAt) return false;
    for (let i = 0; i < r.N; i++) {
      if (r.free && r.free.has(i)) continue;
      const a = r.arch && r.arch.get(i);
      if (!a) return false;
      let mx = -1;
      for (const k of a.keys()) if (k > mx) mx = k;
      if (mx + 1 < s.at) return false;
    }
    r.base = s.data;
    r.baseAt = s.at;
    r.baseTick = s.wtick;
    for (const t of Array.from(r.cmds.keys())) if (t < s.at) r.cmds.delete(t);
    this.timeline.pushLog(r, { q: ++r.seq, t: "BASE", tick: s.wtick, hash: s.h >>> 0, at: s.at });
    return true;
  }
  // Task 9: a seat's hash for a tick (H, or O.h) — what a snap is checked against
  noteH(r, seat, tick, h) {
    if (!r.rules || !Number.isInteger(tick) || tick < 0 || typeof h !== "number") return;
    r.hrec = r.hrec || new Map();
    let e = r.hrec.get(tick);
    if (!e) {
      r.hrec.set(tick, (e = new Map()));
      while (r.hrec.size > this.hrecMax) r.hrec.delete(r.hrec.keys().next().value);
    }
    e.set(seat, h >>> 0);
    if (r.snapWait && r.snapWait.tick === tick) this.judgeSnap(r, false);
  }
  // Task 9: the waiting snap against the other live seats' hashes. final =
  // O_WAIT passed: a seat still silent no longer holds it back
  judgeSnap(r, final) {
    const sw = r.snapWait;
    if (!sw || this.registry.get(r.code) !== r) return;
    const e = r.hrec && r.hrec.get(sw.tick);
    let others = 0, heard = 0, agree = false, differ = false;
    for (let i = 0; i < r.N; i++) {
      if (i === sw.seat || !this.queries.seatLive(r, i)) continue;
      others++;
      const v = e && e.get(i);
      if (v === undefined) continue;
      heard++;
      if (v === sw.h) agree = true; else differ = true;
    }
    let verdict = "";
    if (agree || others === 0) verdict = "ok";
    else if (heard === others) verdict = "mismatch";
    else if (final) verdict = differ ? "mismatch" : "unverified";
    if (!verdict) return;
    this.clock.clearTimeout(sw.timer);
    r.snapWait = null;
    if (verdict === "ok") this.acceptSnap(r, sw);
    else this.refuseSnap(r, sw.ws, verdict, sw.tick);
  }
  refuseSnap(r, ws, why, tick) {
    if (r) this.timeline.pushLog(r, { q: ++r.seq, t: "SNAP-", tick: tick, why: why });
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: "snapRefused", why: why }));
  }
  acceptSnap(r, sw) {
    const s = { tick: sw.tick, at: sw.tick + 1, wtick: sw.wtick, h: sw.h, data: sw.data };
    if (!this.moveBase(r, s)) { this.refuseSnap(r, sw.ws, "base", sw.tick); return; }
    r.snap = s;
    this.timeline.pushLog(r, { q: ++r.seq, t: "SNAP", tick: s.tick, hash: s.h, wtick: s.wtick });
    // the private maze's owner keeps it for the next MY MAZE (spec §3.6):
    // only an owned world, the page restores it as one (loop.js fromSnap)
    const own = this.records.ownedRec(r);
    if (own && own.seed === r.seed && sw.mode === "owned") {
      own.snap = { tick: s.wtick, hash: s.h, data: s.data };
      this.records.saveRec(own);   // world-map Task 6: the record goes to the store
    }
    r.snapMode = sw.mode;
    /* Siege Task 18 fix round 1 (I1): the owner's win snap turns its live
       1-seat room into the maze's owned room at once (siegeNow). */
    if (r.kind === "conquest" && !r.sieged && own && own.code === r.code && own.rules &&
        Number.isInteger(r.ownedAt) && s.tick >= r.ownedAt && sw.ws && sw.ws.cid === r.owner &&
        r.players[sw.ws.idx] === sw.ws && sw.ws.idx === own.ownerSeat &&
        r.players.every((p, i) => i === sw.ws.idx || !this.queries.seatLive(r, i)))
      this.siegeNow(r, own, s, sw.ws);
  }
  /* Siege Task 18 fix round 1 (I1, spec §7.2): a won maze is an owned maze
     while its owner is still in it. The room of the record is built from
     the win snap itself (buildOwnedRoom(rec, live): restored into
     SIEGE_SEATS heroes and grown, the clock kept) and replaces the live
     1-seat room under the same code; the owner wakes it at once (wakeRoom:
     a fresh seat bundle at the snap's net tick, ownerSeat). The page takes
     the bundle as any wake (relay-net onSeatBundle -> resume): the same
     win world, 8 seats, the win screen and COMMAND unchanged. The room is
     sieged: listed in /rooms, open to attackers, alerts on. Frames the old
     lock already sent are dropped until the new lock's preload I at the
     bundle's tick (ws.swapFrom). */
  // final review m1 (M-new-2): the swap guard lives only until this
  // socket's next seat bundle, its leave or its close
  endSwap(ws) { delete ws.swapFrom; delete ws.swapUntil; }
  /* Siege Task 18 fix round 1 (the router's guard, Task 14): after siegeNow
     the old lock's frames still in flight belong to the 1-seat room —
     dropped (true) until the new lock's preload I at the wake tick (or
     swapMs). Final review I1: the preload is D codes at the wake tick; the
     old lock's batch {tick: T-B+1, codes: B+D} can start at that tick too
     (400 ms on) and does not end the swap. */
  swapDrops(ws, m) {
    if (ws.swapFrom === undefined || !SWAP_T.has(m.t)) return false;
    if (this.clock.now() > ws.swapUntil ||
        (m.t === "I" && m.tick === ws.swapFrom &&
         Array.isArray(m.codes) && m.codes.length === this.dly)) {
      this.endSwap(ws);
      return false;
    }
    return true;
  }
  siegeNow(r, rec, s, ws) {
    const nr = this.buildOwnedRoom(rec, s);
    if (!nr) return;
    this.seats.clearRoomTimers(r);
    if (r.lobbyTimer) { this.clock.clearTimeout(r.lobbyTimer); r.lobbyTimer = null; }
    if (r.pending) {
      for (const pd of r.pending.values()) { this.clock.clearInterval(pd.iv); this.clock.clearTimeout(pd.timer); }
      r.pending = new Map();
    }
    nr.watch = (r.watch || []).filter((wt) => wt.readyState === 1);
    for (const wt of nr.watch) wt.room = nr;
    r.watch = [];
    r.players[ws.idx] = null;
    ws.room = null; ws.idx = -1;
    this.registry.set(r.code, nr);
    this.registry.clearEnded(r.code);
    this.timeline.pushLog(r, { q: ++r.seq, t: "SIEGE", at: nr.snap.at });
    this.wakeRoom(nr, ws, ws.nick);
    if (ws.room !== nr) return;
    ws.swapFrom = nr.snap.at;
    ws.swapUntil = this.clock.now() + this.swapMs;
    console.log("[stая " + r.code + "] спечелена → завладян лабиринт с " + this.siegeSeats +
                " места (тик " + nr.snap.at + ")");
  }
  /* Task 9: {t:"snap", tick, h, data} from the steward. Not the steward of
     a started rules room -> "not steward"; malformed (tick not an integer
     >= 0, h not a number, data not an object) -> dropped silently; JSON of
     data > SNAP_MAX -> "too big"; data that does not restore (the room's
     map and rules) to a world with wireHash h -> "mismatch". Then judged
     against the other live seats (judgeSnap); a new snap replaces a
     waiting one. */
  onSnap(ws, m) {
    const r = ws.room, registry = this.registry;
    if (!(r && registry.get(r.code) === r && r.rules && r.started && !r.sleeping &&
          !ws.watch && ws.idx >= 0 && r.players[ws.idx] === ws && this.ownerCommands.carrierOf(r) === ws)) {
      this.refuseSnap(r && registry.get(r.code) === r ? r : null, ws, "not steward", m && m.tick);
      return;
    }
    if (!Number.isInteger(m.tick) || m.tick < 0 || typeof m.h !== "number" ||
        m.data === null || typeof m.data !== "object") return;
    if (JSON.stringify(m.data).length > this.snapMax) { this.refuseSnap(r, ws, "too big", m.tick); return; }
    const mo = this.roomMaps.mapOptsOf(r);
    let w = null;
    if (mo !== null) try {
      // spread, as catch-up and the page merge worldOpts (net §6.8)
      const o = { ...(r.worldOpts || {}), plugins: r.pluginSet, seed: r.seed >>> 0, nHeroes: r.N };
      if (mo.layout) o.layout = mo.layout;
      if (mo.cols) { o.cols = mo.cols; o.rows = mo.rows; }
      w = this.createWorld(o);
      w.restore(m.data);
      // net §6.3: the hash is the page's wireHash (plugin layers in)
      if ((w.wireHash() >>> 0) !== (m.h >>> 0)) w = null;
    } catch (e) { w = null; }
    if (!w) { this.refuseSnap(r, ws, "mismatch", m.tick); return; }
    if (r.snapWait) { this.clock.clearTimeout(r.snapWait.timer); r.snapWait = null; }
    const sw = { ws: ws, seat: ws.idx, tick: m.tick, h: m.h >>> 0, data: m.data,
                 wtick: w.tick, mode: w.mode, timer: 0 };
    r.snapWait = sw;
    sw.timer = this.clock.setTimeout(() => { if (r.snapWait === sw) this.judgeSnap(r, true); }, this.oWait);
    this.judgeSnap(r, false);
  }
}

module.exports = { SnapJudge };
