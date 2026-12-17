// seat-probe.cjs — SeatNetProbe: how a seat's input frames arrive. A reader
// only: it is told of each frame (onFrame, from the tap on the router's
// table) and reads the room's tops; it never changes a room.
//  - late: an I frame's arrival against its tick's due time. The anchor
//    (t0, tick0) is the earliest-so-far arrival (it moves to the minimum),
//    so no clocks are compared: late is relative, 0 = as early as seen.
//    It resets after a pause frame or a silence over resetMs.
//  - gap: the time between two I frames (the jitter).
//  - behind: the furthest seated top minus this seat's top, in ticks.
//  - bufOut: what the transport still holds for this seat (bufferedOut port).
// Every second (flush) one "seat.sec" line per seat that is still open; at
// level "frames" also one "frame.in" line per I.
"use strict";

const { quantile, round } = require("./stats.cjs");

class SeatNetProbe {
  constructor({ sink, clock, timeline, tickMs = 50, level = "summary",
                bufferedOut = () => 0, onFirst = () => {}, resetMs = 2000 }) {
    this.sink = sink;               // TelemetrySink
    this.clock = clock;             // { now }
    this.timeline = timeline;       // RoomTimeline (topOf)
    this.tickMs = tickMs;
    this.frames = level === "frames";
    this.bufferedOut = bufferedOut; // ws -> bytes not yet sent
    this.onFirst = onFirst;         // ws -> the seat's first frame (the tele offer)
    this.resetMs = resetMs;
    this.seats = new Map();         // ws -> this second's numbers
  }

  stateOf(ws) {
    let st = this.seats.get(ws);
    if (!st) {
      st = { n: 0, nI: 0, gaps: [], lates: [], lastAt: 0, t0: 0, tick0: 0, anchored: false,
             behindMax: 0, bufMax: 0, p: 0 };
      this.seats.set(ws, st);
      this.onFirst(ws);
    }
    return st;
  }

  // the room's furthest seated top minus seat s's (0 when alone)
  behindOf(r, s) {
    let max = -Infinity;
    for (let i = 0; i < (r.N || r.players.length); i++)
      if (r.players[i] && !(r.free && r.free.has(i))) max = Math.max(max, this.timeline.topOf(r, i));
    const top = this.timeline.topOf(r, s);
    return Number.isFinite(max) ? Math.max(0, max - top) : 0;
  }

  onFrame(ws, m) {
    const r = ws.room;
    if (!r || ws.watch || !(ws.idx >= 0) || r.players[ws.idx] !== ws) return;
    const now = this.clock.now(), st = this.stateOf(ws);
    st.n++;
    if (m.t === "p") { st.p = m.on ? 1 : 0; st.anchored = false; return; }
    if (m.t !== "I" || !Number.isInteger(m.tick)) return;
    const hi = m.tick + (Array.isArray(m.codes) ? Math.max(0, m.codes.length - 1) : 0);
    const gap = st.lastAt ? now - st.lastAt : null;
    if (gap !== null && gap > this.resetMs) st.anchored = false;
    if (gap !== null) st.gaps.push(gap);
    st.lastAt = now;
    let late = now - (st.t0 + (hi - st.tick0) * this.tickMs);
    if (!st.anchored || late < 0) { st.t0 = now; st.tick0 = hi; st.anchored = true; late = 0; }
    st.lates.push(late);
    st.nI++;
    const behind = this.behindOf(r, ws.idx);
    if (behind > st.behindMax) st.behindMax = behind;
    const buf = this.bufferedOut(ws);
    if (buf > st.bufMax) st.bufMax = buf;
    if (this.frames)
      this.sink.emit("frame.in", { room: r.code, seat: ws.idx, tk: m.tick, hi, late: round(late),
                                   gap: round(gap), behind, buf });
  }

  // one second's line per open seat; a closed or unseated socket is forgotten
  flush() {
    for (const [ws, st] of this.seats) {
      const r = ws.room;
      if (ws.readyState !== 1 || !r || r.players[ws.idx] !== ws) { this.seats.delete(ws); continue; }
      const buf = this.bufferedOut(ws);
      const sum = st.lates.reduce((a, b) => a + b, 0);
      this.sink.emit("seat.sec", {
        room: r.code, seat: ws.idx, n: st.n, nI: st.nI,
        gap50: round(quantile(st.gaps, 0.5)), gap95: round(quantile(st.gaps, 0.95)),
        gapMax: st.gaps.length ? round(Math.max(...st.gaps)) : null,
        lateMin: st.lates.length ? round(Math.min(...st.lates)) : null,
        lateAvg: st.lates.length ? round(sum / st.lates.length) : null,
        lateMax: st.lates.length ? round(Math.max(...st.lates)) : null,
        behind: this.behindOf(r, ws.idx), behindMax: st.behindMax,
        top: this.timeline.topOf(r, ws.idx), lead: r.lead === undefined ? null : r.lead,
        bufOut: buf, bufMax: Math.max(buf, st.bufMax), p: st.p,
        idleMs: st.lastAt ? this.clock.now() - st.lastAt : null });
      st.n = 0; st.nI = 0; st.gaps = []; st.lates = []; st.behindMax = 0; st.bufMax = 0;
    }
  }
}

module.exports = { SeatNetProbe };
