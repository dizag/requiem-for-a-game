// datagram-ingress.cjs — DatagramIngress: the frames a page sends by its
// DataChannel, on their way to the router (UDP plan §3-4). One job: a
// datagram is decoded, rate-limited, counted and fenced against the
// page's WebSocket (a frame that counts a socket message not yet here
// waits for it: an X before the I that covers its tick), then handed to
// deliver(ws, text) as if the socket had said it — the same validation,
// the same handlers, the network log's taps.
"use strict";
const { decodeEnv } = require("../../src/adapters/net-link/link-codec.js");
const { createFence } = require("../../src/adapters/net-link/link-fence.js");
const { createLinkStats } = require("../../src/adapters/net-link/link-stats.js");
const { rxOf } = require("../../src/adapters/net-link/ws-count.js");

class DatagramIngress {
  /** deliver(ws, text); now() ms; rate: datagrams a second (burst 2x) */
  constructor({ deliver, now, rate = 200 }) {
    this.deliver = deliver; this.now = now; this.rate = rate;
    this.of = new WeakMap();    // ws -> {fence, stats, off, tokens, at, limited}
  }
  /** the page's offer: n = its socket count with the offer; the socket's
      count here already holds the offer (counted before the router) */
  open(ws, n) {
    const off = rxOf(ws) - n;   // here = page's + off
    const st = { off, stats: createLinkStats(), tokens: this.rate * 2, at: this.now(), limited: 0 };
    st.fence = createFence({ now: this.now, seen: () => rxOf(ws) - st.off,
                             deliver: (env) => { if (this.of.get(ws) === st) this.deliver(ws, JSON.stringify(env.m)); } });
    this.of.set(ws, st);
  }
  close(ws) {
    const st = this.of.get(ws);
    if (st) st.fence.clear();
    this.of.delete(ws);
  }
  onDatagram(ws, data) {
    const st = this.of.get(ws);
    if (!st) return;
    const t = this.now();
    st.tokens = Math.min(this.rate * 2, st.tokens + (t - st.at) * this.rate / 1000);
    st.at = t;
    if (st.tokens < 1) { st.limited++; return; }
    st.tokens--;
    const env = decodeEnv(data);
    if (!env) return;
    st.stats.noteRx(env.q);
    if (env.m) st.fence.offer(env);
  }
  /** after each socket message: what waited for it goes now */
  drain(ws) { const st = this.of.get(ws); if (st) st.fence.drain(); }
  /** {tx, rx, lost, late, loss, held, limited} or null */
  stats(ws) {
    const st = this.of.get(ws);
    if (!st) return null;
    return { ...st.stats.snapshot(), held: st.fence.held(), fenceDropped: st.fence.dropped(), limited: st.limited };
  }
}

module.exports = { DatagramIngress };
