// mission-reports.cjs — MissionReports: a room's mission reports {t:"K"}
// (economy Task 5 sends them; w.reports of each net tick). Every live seat
// reports what its world did; once they agree the relay acts once
// ("report"), on different values it drops the report (K-DROP). A report
// never closes the room: the money side waits for agreement, the world
// itself stays checked by O and the snaps.
/* Economy Task 6. Modelled on Outcomes.onOutcome / settleO: the same
   guards (size cap, seated, not a watcher, room live, round started) and
   the same judgement Outcomes.oState — a seat that has not reported is
   waited for while it still progresses short of T + O_LAG; stalled (no
   new codes for O_WAIT) or seated after T it is not counted; past
   T + O_LAG without a report it dissents. A page replaying bundles
   (catch-up, resume) sends no K for the replay: such a seat either is
   seated after T, or stalls, or passes T + O_LAG — never waited for
   forever (in the last case the report is dropped). Nothing here awaits
   the store (pre-flight F11): the listener of "report" decides. */
"use strict";

const { REPORT_OPEN_MAX } = require("../../src/config/relay-numbers.cjs");

// the kinds the core reports (src/ports/net.js sendReport; "pack": artifacts T9/T10;
// "baitTook" / "baitBack": ghost command, the owner's bait, server/world/owner-bait.cjs)
const KINDS = new Set(["pkgPlaced", "pkgTaken", "pkgDropped", "carried", "spent", "capped", "pack", "atGoal",
                       "baitTook", "baitBack"]);

// one report's identity: the tick and what it is about; any other field
// is part of the value, so a difference there is a dissent
const reportKey = (tick, e) => `${tick}|${e.k}|${e.seat ?? "-"}|${e.ref ?? ""}`;

class MissionReports {
  constructor({ registry, queries, outcomes, events, timeline, clock, oPoll, oAhead, cmdMax,
                openMax = REPORT_OPEN_MAX }) {
    this.registry = registry;       // RoomRegistry (get)
    this.queries = queries;         // SeatQueries (seatLive)
    this.outcomes = outcomes;       // Outcomes (oState)
    this.events = events;           // RelayEvents: "report" {r, tick, e}
    this.timeline = timeline;       // RoomTimeline (pushLog)
    this.clock = clock;             // { now, setTimeout, clearTimeout }
    this.oPoll = oPoll;             // O_POLL: ms between re-checks of a report
    this.oAhead = oAhead;           // O_AHEAD: ticks past the lowest frontier
    this.cmdMax = cmdMax;           // CMD_MAX: the longest message
    this.openMax = openMax;         // REPORT_OPEN_MAX: open (and done) keys a room keeps
  }

  // {t:"K", tick, r, h}: r one entry of w.reports, h the seat's wireHash
  onReport(ws, m, buf) {
    const r = ws.room;
    if (!r || this.registry.get(r.code) !== r || !r.rules || ws.watch || ws.idx < 0 ||
        r.players[ws.idx] !== ws || !this.queries.seatLive(r, ws.idx) || !r.started) return;
    if (!buf || buf.length > this.cmdMax || !Number.isInteger(m.tick) || m.tick < 0 ||
        typeof m.h !== "number" || !m.r || typeof m.r !== "object" || !KINDS.has(m.r.k)) return;
    const key = reportKey(m.tick, m.r);
    r.kDone = r.kDone || new Map();
    if (r.kDone.has(key)) return;               // settled: a repeat (a resumed page)
    // fix round 1: as O-FAR — a far-future K would stay open and fill kRep
    if (!(r.kRep && r.kRep.has(key)) && m.tick > this.outcomes.oLowest(r) + this.oAhead) {
      this.timeline.pushLog(r, { q: ++r.seq, t: "K-FAR", от: ws.idx, k: key, фронт: this.outcomes.oLowest(r) });
      return;
    }
    r.kRep = r.kRep || new Map();
    let rep = r.kRep.get(key);
    if (!rep) {
      if (r.kRep.size >= this.openMax) {
        this.timeline.pushLog(r, { q: ++r.seq, t: "K-FULL", от: ws.idx, k: key });
        return;
      }
      rep = { by: new Map(), timer: 0 };
      const poll = () => {
        if (this.registry.get(r.code) !== r || !r.kRep || r.kRep.get(key) !== rep) return;
        if (this.outcomes.oState(r, key, rep) !== "open") this.settle(r, key);
        else rep.timer = this.clock.setTimeout(poll, this.oPoll);
      };
      rep.timer = this.clock.setTimeout(poll, this.oPoll);
      r.kRep.set(key, rep);
    }
    rep.by.set(ws.idx, JSON.stringify(m.r) + "#" + (m.h >>> 0));
    this.timeline.pushLog(r, { q: ++r.seq, t: "K", от: ws.idx, k: key, h: m.h >>> 0 });
    if (this.outcomes.oState(r, key, rep) !== "open") this.settle(r, key);
  }

  // a seat's committed frontier moved: settle what it decides
  noteTop(r) {
    if (!r.kRep || !r.kRep.size) return;
    for (const [key, rep] of Array.from(r.kRep))
      if (this.outcomes.oState(r, key, rep) !== "open") this.settle(r, key);
  }

  // one value: "report" once; more, or a dissent: dropped, the room lives on
  settle(r, key) {
    const rep = r.kRep && r.kRep.get(key);
    if (!rep || this.registry.get(r.code) !== r) return;
    this.clock.clearTimeout(rep.timer);
    r.kRep.delete(key);
    this.markDone(r, key);
    const vals = new Set(rep.by.values());
    if (vals.size !== 1 || this.outcomes.oState(r, key, rep) === "dissent") {
      this.timeline.pushLog(r, { q: ++r.seq, t: "K-DROP", k: key });
      return;
    }
    const v = vals.values().next().value;
    const e = JSON.parse(v.slice(0, v.lastIndexOf("#")));
    this.events.emit("report", { r, tick: Number(key.split("|")[0]), e });
  }

  // a settled key (sent or dropped) is never reopened by a late repeat
  markDone(r, key) {
    r.kDone = r.kDone || new Map();
    r.kDone.set(key, true);
    if (r.kDone.size > this.openMax) r.kDone.delete(r.kDone.keys().next().value);
  }
}

module.exports = { MissionReports, reportKey, REPORT_KINDS: KINDS };
