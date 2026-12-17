// rtt-pinger.cjs — RttPinger: the relay's own round trip to each seat that
// was offered telemetry ({t:"tele"}): {t:"tp", s} out every period, the
// page's {t:"tq", s, c} back (c: the page's clock, for the offset) -> one
// "rtt" line. An application message, so any transport measures the same.
// Every ping is kept until its pong or lostMs: a late pong is still an
// "rtt" line (with how many pings it was behind), an unanswered one an
// "rtt.lost" line — so the slow trips are not dropped from the numbers.
"use strict";

class RttPinger {
  constructor({ sink, clock, send, lostMs = 10000 }) {
    this.sink = sink; this.clock = clock; this.lostMs = lostMs;
    this.send = send;               // (ws, msg) -> the transport's send
    this.peers = new Map();         // ws -> Map(s -> at) the pings out
    this.seq = 0;
  }

  add(ws) { if (!this.peers.has(ws)) this.peers.set(ws, new Map()); }

  tick() {
    const now = this.clock.now();
    for (const [ws, out] of this.peers) {
      if (ws.readyState !== 1) { this.peers.delete(ws); continue; }
      for (const [s, at] of out)
        if (now - at > this.lostMs) { out.delete(s); this.lost(ws, now - at); }
      const s = ++this.seq;
      out.set(s, now);
      this.send(ws, { t: "tp", s });
    }
  }

  lost(ws, ms) {
    const r = ws.room;
    this.sink.emit("rtt.lost", { room: r ? r.code : null, seat: ws.idx, ms });
  }

  onPong(ws, m) {
    const out = this.peers.get(ws);
    if (!out || !out.has(m.s)) return;
    const at = out.get(m.s);
    out.delete(m.s);
    let older = 0;
    for (const s of out.keys()) if (s < m.s) older++;
    const r = ws.room;
    this.sink.emit("rtt", { room: r ? r.code : null, seat: ws.idx, ms: this.clock.now() - at,
                            c: Number.isFinite(m.c) ? m.c : null, ...(older ? { older } : {}) });
  }
}

module.exports = { RttPinger };
