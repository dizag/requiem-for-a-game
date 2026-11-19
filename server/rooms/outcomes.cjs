// outcomes.cjs — Outcomes: a room's outcome {t:"O"} (net §6.5). The
// seats' committed frontier (oFrontier, oLowest), a stalled seat, the
// state of an open report (oState), a seat's first own tick (noteFrom),
// a frontier that moved (noteTop), the report itself (onOutcome) and its
// settlement (settleO): one value goes to Conquest, more is a desync.
/* SOLID split Task 10. Built after Seats/SnapJudge (it takes SnapJudge
   for noteH and Conquest for the two wins). killRoom is still a closure
   function of the relay (Task 11: RoomSleep), passed in. The numbers come
   in through the constructor (module constants of net-server.js). */
"use strict";

class Outcomes {
  constructor({ registry, timeline, clock, queries, snapJudge, records, conquests, killRoom,
                oWait, oLag, oAhead, oPoll, cmdMax }) {
    this.registry = registry;       // RoomRegistry (get)
    this.timeline = timeline;       // RoomTimeline (topOf, pushLog)
    this.clock = clock;             // { now, setTimeout, clearTimeout, ... }
    this.queries = queries;         // SeatQueries (seatLive)
    this.snapJudge = snapJudge;     // SnapJudge (noteH)
    this.records = records;         // MazeRecords (ownedRec)
    this.conquests = conquests;     // Conquest (winGrey, winOwned)
    this.killRoom = killRoom;       // (r, why) -> the room closes
    this.oWait = oWait;             // O_WAIT: ms with no new codes = stalled
    this.oLag = oLag;               // O_LAG: ticks past T that dissent
    this.oAhead = oAhead;           // O_AHEAD: ticks past the lowest frontier
    this.oPoll = oPoll;             // O_POLL: ms between re-checks of a report
    this.cmdMax = cmdMax;           // CMD_MAX: the longest message
  }

  /* net §6.5: {t:"O", tick, r, h} — a result the seat's world produced at
     tick (w.out). r is {k:"conquered"} (conquest rooms) or {k:"owner",
     seat}; h is the seat's wireHash at that tick. Only seated sockets; a
     malformed O is dropped silently. The key is tick|k: once every live
     seat reported, or O_WAIT after the first report, the reports must be
     one value — else the room closes as a desync. */
  /* Fix round 3 (I2, controller ruling; replaces round 2's "nothing past T
     by O_WAIT"). O(T) is held until every live seat seated at T has sent an
     equal O(T), committed codes past T + O_LAG (a dissent: desync), or
     stalled — committed no new codes for O_WAIT. A seat that keeps
     progressing always reaches T + O_LAG, however far ahead T is. A lone
     live seat agrees with itself. */
  oFrontier(r) {
    let f = -1;
    for (let i = 0; i < r.N; i++)
      if (this.queries.seatLive(r, i) && this.timeline.topOf(r, i) > f) f = this.timeline.topOf(r, i);
    return f;
  }

  oLowest(r) {
    let f = Infinity;
    for (let i = 0; i < r.N; i++)
      if (this.queries.seatLive(r, i) && this.timeline.topOf(r, i) < f) f = this.timeline.topOf(r, i);
    return f === Infinity ? -1 : f;
  }

  stalled(p, now) { return now - (p.topAt || 0) >= this.oWait; }

  // "dissent" | "open" (a counted seat still progresses short of T + O_LAG) | "done"
  oState(r, key, rep) {
    const T = Number(key.split("|")[0]), now = this.clock.now();
    let open = false;
    for (let i = 0; i < r.N; i++) {
      if (!this.queries.seatLive(r, i) || rep.by.has(i)) continue;
      const p = r.players[i];
      if (Number.isInteger(p.oFrom) && p.oFrom > T) continue;   // seated after T
      if (this.timeline.topOf(r, i) > T + this.oLag) return "dissent";
      if (this.stalled(p, now)) continue;                       // not counted
      open = true;
    }
    return open ? "open" : "done";
  }

  // a seat's committed frontier moved: settle what it decides
  noteTop(r) {
    if (!r.oRep || !r.oRep.size) return;
    for (const [key, rep] of Array.from(r.oRep))
      if (this.oState(r, key, rep) !== "open") this.settleO(r, key);
  }

  // the first tick a socket's seat is its own (its codes from there on)
  noteFrom(r, ws, t) {
    if (Number.isInteger(t)) ws.oFrom = Math.max(Number.isInteger(ws.oFrom) ? ws.oFrom : 0, t);
    // seated = the stall clock starts. Fix round 4 (I2): every seating
    // (join, resume/takeover, a taker's BACK) restarts it — a taker that
    // waited for its first input is not stalled when BACK seats it; a lobby
    // seat's clock restarts again in doStart.
    ws.topAt = this.clock.now();
    ws.seatAt = ws.topAt;             // net §6.7: the LAG_CUT clock too
  }

  onOutcome(ws, m, buf) {
    const r = ws.room;
    if (!r || this.registry.get(r.code) !== r || !r.rules || ws.watch || ws.idx < 0 ||
        r.players[ws.idx] !== ws || !this.queries.seatLive(r, ws.idx)) return;   // §6.7: not a cut seat
    if (!r.started) return;     // fix round 4 (I2): no outcome before the round
    if (buf.length > this.cmdMax || !Number.isInteger(m.tick) || m.tick < 0 ||
        typeof m.h !== "number" || !m.r || typeof m.r !== "object") return;
    let canon;
    const seatOk = Number.isInteger(m.r.seat) && m.r.seat >= 0 && m.r.seat < r.N;
    // world-map Task 7 (R5): a win names the seat that finished it; none = the owner's
    if (m.r.k === "conquered" && r.kind === "conquest" && m.r.seat === undefined) canon = "conquered";
    else if (m.r.k === "conquered" && r.kind === "conquest" && seatOk) canon = "conquered:" + m.r.seat;
    else if (m.r.k === "owner" && seatOk)
      canon = "owner:" + m.r.seat;
    else return;
    const key = m.tick + "|" + m.r.k;
    r.oDone = r.oDone || new Map();
    if (!r.oDone.has(key) && m.tick > this.oLowest(r) + this.oAhead) {   // fix round 3 (I2)
      this.timeline.pushLog(r, { q: ++r.seq, t: "O-FAR", от: ws.idx, tk: m.tick, фронт: this.oLowest(r) });
      return;
    }
    if (r.oDone.has(key)) {
      // a repeat (a page that resumed): the owner hears owned again
      if (r.owner && ws.cid === r.owner) ws.send(JSON.stringify({ t: "owned", tick: r.ownedAt }));
      return;
    }
    r.oRep = r.oRep || new Map();
    let rep = r.oRep.get(key);
    if (!rep) {
      rep = { by: new Map(), timer: 0 };
      // fix round 3: no deadline — re-checked until every counted seat
      // reported, passed T + O_LAG, or stalled
      const poll = () => {
        if (this.registry.get(r.code) !== r || !r.oRep || r.oRep.get(key) !== rep) return;
        if (this.oState(r, key, rep) !== "open") this.settleO(r, key);
        else rep.timer = this.clock.setTimeout(poll, this.oPoll);
      };
      rep.timer = this.clock.setTimeout(poll, this.oPoll);
      r.oRep.set(key, rep);
    }
    rep.by.set(ws.idx, canon + "#" + (m.h >>> 0));
    this.snapJudge.noteH(r, ws.idx, m.tick, m.h);    // Task 9: O.h checks a snap too
    this.timeline.pushLog(r, { q: ++r.seq, t: "O", от: ws.idx, tk: m.tick, r: canon, h: m.h >>> 0 });
    if (this.oState(r, key, rep) !== "open") this.settleO(r, key);
  }

  settleO(r, key) {
    const rep = r.oRep && r.oRep.get(key);
    if (!rep || this.registry.get(r.code) !== r) return;
    this.clock.clearTimeout(rep.timer);
    r.oRep.delete(key);
    const vals = new Set(rep.by.values());
    if (vals.size !== 1 || this.oState(r, key, rep) === "dissent") {
      this.timeline.pushLog(r, { q: ++r.seq, t: "O-DESYNC", k: key, стойности: Array.from(vals).join(" / ") });
      const out = JSON.stringify({ t: "desync", key: "outcome.mismatch" });
      for (const p of r.players) if (p && p.readyState === 1) p.send(out);
      for (const wt of (r.watch || [])) if (wt.readyState === 1) wt.send(out);
      this.killRoom(r, "outcome mismatch " + key);
      return;
    }
    r.oDone.set(key, true);
    if (r.oDone.size > 256) r.oDone.delete(r.oDone.keys().next().value);
    const v = vals.values().next().value;
    const tick = Number(key.split("|")[0]);
    const h = Number(v.split("#")[1]);
    if (v.startsWith("conquered")) {
      /* World-map Task 7 (R5): the winner is the finisher's seat identity
         (r.seatCid), or with no seat the creator, as before */
      const fs = v.split("#")[0].split(":")[1];
      const fSeat = fs === undefined ? null : Number(fs);
      const winner = fSeat === null ? r.creator : (r.seatCid && r.seatCid[fSeat]);
      if (!r.owner && !winner) {
        this.timeline.pushLog(r, { q: ++r.seq, t: "CONQUERED-", seat: fSeat, tick: tick, защо: "no identity" });
        return;
      }
      this.conquests.winGrey(r, fSeat, tick, h, winner);   // Task 8: Conquest
      return;
    }
    /* Fix round 1 (I3): r.ownerSeat and r.owner move together or not at
       all. The identity is the seat's last occupant (r.seatCid, kept after
       its socket closed); none known -> the outcome is refused, both stay. */
    const seat = Number(v.slice("owner:".length).split("#")[0]);
    const cid = r.seatCid && r.seatCid[seat];
    if (!cid) {
      this.timeline.pushLog(r, { q: ++r.seq, t: "OWNER-", seat: seat, tick: tick, защо: "no identity" });
      return;
    }
    /* World-map Task 7: a grey maze on a square has no owner to move (a
       stranger's death there changes nothing), and a seat that came in
       transit never takes the maze it passes through */
    const ownerGate = (r.sq && !this.records.ownedRec(r)) ? "grey" :
                      (r.seatHow && r.seatHow[seat] === "transit") ? "transit" : "";
    if (ownerGate) {
      this.timeline.pushLog(r, { q: ++r.seq, t: "OWNER-", seat: seat, tick: tick, защо: ownerGate });
      return;
    }
    this.conquests.winOwned(r, seat, tick, cid);           // Task 8: Conquest
  }
}

module.exports = { Outcomes };
