// rtc-host.cjs — RtcHost: the relay's end of the pages' frame channels
// (UDP plan §1-4). One WebRTC DataChannel per seated socket (unordered, no
// retransmits), all on one UDP port (ICE UDP mux). The channel is tied to
// a socket that already holds a seat and dies with it. One job: the
// channels' life (offer, answer, candidates, open, close), their sends
// (sendFrame: a forwarded frame with the fence count and the seat's ack)
// and the bare ack / keepalive beat. What comes in goes to the
// DatagramIngress; the ack is SeatAck's. The native peer (node-datachannel)
// is injected (ndc), so is everything else.
//
// Signalling on the socket: {t:"rtc-offer", sdp, n} and {t:"rtc-ice", c,
// mid} from the page; {t:"rtc-answer", sdp, n}, {t:"rtc-ice", c, mid} and
// {t:"rtc-off"} (no channel for this socket) from here; {t:"rtc-close"}
// from the page when it went back to its socket.
"use strict";
const { wrapFrame } = require("../../src/adapters/net-link/link-codec.js");
const { createLinkStats } = require("../../src/adapters/net-link/link-stats.js");
const { txOf } = require("../../src/adapters/net-link/ws-count.js");

const SDP_MAX = 16000;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

// a candidate line as the page should see it: an IPv4 host candidate gets
// the relay's public address (behind Docker the relay sees only its own);
// other kinds are left out then (the page reaches the public one)
function publicCandidate(c, publicIp) {
  if (!publicIp) return c;
  const p = String(c).split(" ");
  if (p.length < 8 || p[7] !== "host" || !IPV4.test(p[4])) return null;
  p[4] = publicIp;
  return p.join(" ");
}
function publicSdp(sdp, publicIp) {
  if (!publicIp) return sdp;
  const seen = new Set(), out = [];
  for (const line of String(sdp).split(/\r?\n/)) {
    if (line.startsWith("a=candidate:")) {
      const c = publicCandidate(line.slice(2), publicIp);
      if (!c || seen.has(c)) continue;
      seen.add(c); out.push("a=" + c);
    } else out.push(line);
  }
  return out.join("\r\n");
}

class RtcHost {
  /* ndc: node-datachannel; port: the UDP port (mux); bind: its address
     (null: all); publicIp: the address the pages reach it at; ingress:
     DatagramIngress; seatAck: SeatAck; netlog: its transport(ws, tr);
     clock {now, setInterval, clearInterval}; loss: 0..1 of the datagrams
     dropped both ways (tests only: PAC_UDP_LOSS); rand: () -> [0, 1) */
  constructor({ ndc, port, bind = null, publicIp = null, ingress, seatAck, netlog, clock,
                loss = 0, rand = Math.random, openMs = 10000, ackMs = 100, keepMs = 500, log = console.log }) {
    Object.assign(this, { ndc, port, bind, publicIp, ingress, seatAck, netlog, clock, loss, rand,
                          openMs, ackMs, keepMs, log });
    this.links = new Map();     // ws -> link
    this.ids = 0;
    this.beat = clock.setInterval(() => this.tick(), ackMs);
    if (loss > 0) log("[udp] ВНИМАНИЕ: тестова загуба " + Math.round(loss * 100) + "% на датаграмите (PAC_UDP_LOSS)");
  }
  // the router's handlers of the signalling (message-table.cjs)
  get table() {
    return {
      "rtc-offer": (ws, m) => this.onOffer(ws, m),
      "rtc-ice": (ws, m) => this.onIce(ws, m),
      "rtc-close": (ws) => this.drop(ws, "page"),
    };
  }
  sendWs(ws, m) { if (ws.readyState === 1) ws.send(JSON.stringify(m)); }

  onOffer(ws, m) {
    if (!this.seatAck.seatOf(ws) || typeof m.sdp !== "string" || m.sdp.length > SDP_MAX ||
        !Number.isInteger(m.n) || m.n < 1) { this.sendWs(ws, { t: "rtc-off" }); return; }
    this.drop(ws, "new offer");
    const id = ++this.ids;
    let pc;
    try {
      pc = new this.ndc.PeerConnection("seat" + id, {
        iceServers: [], enableIceUdpMux: true, portRangeBegin: this.port, portRangeEnd: this.port,
        ...(this.bind ? { bindAddress: this.bind } : {}),
      });
    } catch (e) { this.log("[udp] peer: " + e.message); this.sendWs(ws, { t: "rtc-off" }); return; }
    const l = { id, pc, ch: null, open: false, q: 0, sentAt: 0, lastA: null, at: this.clock.now(),
                stats: createLinkStats(), cands: new Set() };
    this.links.set(ws, l);
    this.ingress.open(ws, m.n);
    pc.onLocalDescription((sdp, type) => {
      if (this.links.get(ws) !== l || type !== "answer") return;
      this.sendWs(ws, { t: "rtc-answer", sdp: publicSdp(sdp, this.publicIp), n: txOf(ws) + 1 });
    });
    pc.onLocalCandidate((c, mid) => {
      if (this.links.get(ws) !== l) return;
      const pub = publicCandidate(c, this.publicIp);
      if (!pub || l.cands.has(pub)) return;
      l.cands.add(pub);
      this.sendWs(ws, { t: "rtc-ice", c: pub, mid: mid || "0" });
    });
    pc.onStateChange((s) => { if (s === "failed" || s === "closed") this.drop(ws, "pc-" + s); });
    pc.onDataChannel((ch) => {
      if (this.links.get(ws) !== l || l.ch) { try { ch.close(); } catch (e) {} return; }
      l.ch = ch;
      ch.onMessage((d) => {
        if (this.links.get(ws) !== l || this.dropped()) return;
        this.ingress.onDatagram(ws, d);
      });
      ch.onClosed(() => this.drop(ws, "dc-closed"));
      const opened = () => {
        if (l.open || this.links.get(ws) !== l) return;
        l.open = true;
        this.seatAck.open(ws);
        this.netlog.transport(ws, "udp");
        this.bare(ws, l);          // the first ack at once
      };
      if (ch.isOpen()) opened(); else ch.onOpen(opened);
    });
    try { pc.setRemoteDescription(m.sdp, "offer"); }
    catch (e) { this.drop(ws, "offer"); this.sendWs(ws, { t: "rtc-off" }); }
  }
  onIce(ws, m) {
    const l = this.links.get(ws);
    if (!l || typeof m.c !== "string" || m.c.length > 512) return;
    try { l.pc.addRemoteCandidate(m.c, typeof m.mid === "string" ? m.mid : "0"); } catch (e) {}
  }

  dropped() { return this.loss > 0 && this.rand() < this.loss; }
  // a datagram out on l: {q, f, a, m}
  out(ws, l, mStr) {
    const a = this.seatAck.ackOf(ws);
    const d = wrapFrame(l.q + 1, txOf(ws), a, mStr);
    if (d === null) return false;
    l.q++; l.sentAt = this.clock.now(); l.lastA = a;
    l.stats.noteTx();
    if (this.dropped()) return true;    // the test's loss: sent as far as we know
    try { return l.ch.sendMessage(d) !== false; } catch (e) { return false; }
  }
  bare(ws, l) { this.out(ws, l, null); }
  /** FrameOut's link of ws: a frame by its channel, or false (the socket) */
  linkOf(ws) {
    const l = this.links.get(ws);
    if (!l || !l.open || !l.ch || !l.ch.isOpen()) return null;
    return { sendFrame: (str) => this.out(ws, l, str) };
  }
  // the beat: a moved ack goes at once, a quiet channel hears a keepalive;
  // a channel that never opened is given up
  tick() {
    const t = this.clock.now();
    for (const [ws, l] of this.links) {
      if (!l.open) { if (t - l.at > this.openMs) this.drop(ws, "timeout"); continue; }
      if (!l.ch.isOpen()) { this.drop(ws, "dc-gone"); continue; }
      const quiet = t - l.sentAt;
      if (quiet >= this.keepMs || (quiet >= this.ackMs && this.seatAck.ackOf(ws) !== l.lastA)) this.bare(ws, l);
    }
  }
  /** the socket's channel ends (its socket closed, the page left it …) */
  drop(ws, why) {
    const l = this.links.get(ws);
    if (!l) return;
    this.links.delete(ws);
    try { if (l.ch) l.ch.close(); } catch (e) {}
    try { l.pc.close(); } catch (e) {}
    if (l.open) {
      this.netlog.transport(ws, "ws");
      const o = l.stats.snapshot(), i = this.ingress.stats(ws);
      this.log("[udp] канал " + l.id + " затворен (" + why + "): навън " + o.tx + ", навътре " +
               (i ? i.rx + " · загуба " + Math.round(i.loss * 1000) / 10 + "%" : "?"));
    }
    this.ingress.close(ws);
  }
  stats(ws) {
    const l = this.links.get(ws);
    return l ? { open: l.open, out: l.stats.snapshot(), in: this.ingress.stats(ws) } : null;
  }
  stop() {
    this.clock.clearInterval(this.beat);
    for (const ws of [...this.links.keys()]) this.drop(ws, "stop");
    try { this.ndc.cleanup(); } catch (e) {}
  }
}

module.exports = { RtcHost, publicCandidate, publicSdp };
