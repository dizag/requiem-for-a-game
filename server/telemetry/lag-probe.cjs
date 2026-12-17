// lag-probe.cjs — LagProbe: the seats' lag episodes, cuts, socket closes
// and returns as netlog lines. It is Seats' lag watcher (the port
// {hold, free, cut}: lagSweep tells it what it saw, never asks) and listens
// on the relay's event bus ("seatOut", "joined", "giveSeat", "roomEmpty",
// "roomWiped"); it keeps every episode itself, Seats keeps none.
//  - an episode: from the sweep's first hold of a seat (the lead waits on
//    it) to its free (caught up / gone) or its cut. maxHeldMs is the
//    longest the lead waited in it — what LAG_CUT is compared with — so a
//    what-if for another LAG_CUT reads it directly; a cut episode is
//    censored at LAG_CUT, and its seat.back (cut -> the seat's resume) says
//    how much longer it would have needed.
//  - an episode the sweep stops seeing (the room slept, one seat left) ends
//    "quiet" at the next flush; a room's end forgets the room.
"use strict";

const { quiet } = require("./telemetry-port.cjs");

class LagProbe {
  // minMs: an episode shorter than this is only counted (short, on the next line)
  // quietMs: an episode not seen by the sweep this long ends "quiet"
  constructor({ sink, clock, minMs = 50, quietMs = 500 }) {
    this.sink = sink; this.clock = clock; this.minMs = minMs; this.quietMs = quietMs;
    this.eps = new Map();           // "room,seat" -> the open episode
    this.short = new Map();         // "room,seat" -> short episodes since the last line
    this.tr = new Map();            // "room,seat" -> the seat's transport ("ws"; "udp" later)
    this.cuts = new Map();          // "room,seat" -> {at, why} the last cut, until its back
    this.hold = quiet(this.hold.bind(this));
    this.free = quiet(this.free.bind(this));
    this.cut = quiet(this.cut.bind(this));
  }

  // the transport a seat plays on, for its cut lines (netlog's offer tells it)
  noteSeat(room, seat, tr) { this.tr.set(room + "," + seat, tr); }

  attach(events) {
    events.on("seatOut", quiet((e) => this.sink.emit("seat.out", { room: e.r.code, seat: e.seat, dead: !!e.dead })));
    events.on("joined", quiet((e) => this.sink.emit("seat.join", { room: e.r.code, seat: e.seat })));
    events.on("giveSeat", quiet((r, ws, seat, pd, back) => this.onGiven(r, seat, !!back)));
    events.on("roomEmpty", quiet((r) => this.forget(r.code)));
    events.on("roomWiped", quiet((e) => this.forget(e.code)));
  }

  // lagSweep: the lead waits on seat s — o: {now, at, last, behind, top, lead, paused}
  hold(r, s, o) {
    const k = r.code + "," + s;
    const e = this.eps.get(k);
    const heldMs = o.now - o.last;
    if (!e) {
      this.eps.set(k, { room: r.code, seat: s, since: o.at, seen: o.now, maxBehind: o.behind,
                        maxHeldMs: heldMs, paused: o.paused, top: o.top, lead: o.lead });
      return;
    }
    e.seen = o.now; e.top = o.top; e.lead = o.lead;
    if (o.behind > e.maxBehind) e.maxBehind = o.behind;
    if (heldMs > e.maxHeldMs) e.maxHeldMs = heldMs;
    if (o.paused) e.paused = true;
  }

  // lagSweep: seat s no longer holds the lead — why "caught" | "gone"
  free(r, s, now, why) { this.end(r.code + "," + s, now, why); }

  // Seats.cutSeat: info {why: "lag"|"closed"|"other", from, now, heldMs?, behind?, top?, lead?, paused?}
  cut(r, s, info) {
    const k = r.code + "," + s, now = info.now;
    const e = this.end(k, now, "cut");
    this.cuts.set(k, { at: now, why: info.why });
    const { now: _n, ...f } = info;
    this.sink.emit("seat.cut", { room: r.code, seat: s, ...f, tr: this.tr.get(k) || null,
                                 episodeMs: e ? now - e.since : null, maxBehind: e ? e.maxBehind : null });
  }

  // a seat given back (resume after a cut or a close): how long it was away
  onGiven(r, seat, back) {
    const k = r.code + "," + seat, c = this.cuts.get(k);
    if (!c) return;
    this.cuts.delete(k);
    this.sink.emit("seat.back", { room: r.code, seat, backMs: this.clock.now() - c.at, cutWhy: c.why, back });
  }

  end(k, now, why) {
    const e = this.eps.get(k);
    if (!e) return null;
    this.eps.delete(k);
    const ms = now - e.since;
    if (ms < this.minMs && why !== "cut") {
      this.short.set(k, (this.short.get(k) || 0) + 1);
      return e;
    }
    const short = this.short.get(k) || 0;
    this.short.delete(k);
    this.sink.emit("lag.end", { room: e.room, seat: e.seat, ms, maxHeldMs: Math.round(e.maxHeldMs),
                                maxBehind: e.maxBehind, paused: e.paused, top: e.top, lead: e.lead, why, short });
    return e;
  }

  // every second (netlog's flush): episodes the sweep stopped seeing end "quiet"
  flush() {
    const now = this.clock.now();
    for (const [k, e] of Array.from(this.eps)) if (now - e.seen > this.quietMs) this.end(k, e.seen, "quiet");
  }

  // a room's end: its episodes, counts, cuts and transports are dropped
  forget(code) {
    const pre = code + ",";
    for (const m of [this.eps, this.short, this.tr, this.cuts])
      for (const k of Array.from(m.keys())) if (k.startsWith(pre)) m.delete(k);
  }

  // a seated socket closed: code / reason as the transport gave them
  onClose(ws, code, reason, info = {}) {
    const r = ws.room;
    if (!r || ws.watch || !(ws.idx >= 0)) return;
    this.sink.emit("seat.drop", { room: r.code, seat: ws.idx, code: code === undefined ? null : code,
                                  reason: String(reason || "").slice(0, 120), left: !!ws.left,
                                  tr: info.tr || null, ageMs: info.at ? this.clock.now() - info.at : null });
  }
}

module.exports = { LagProbe };
