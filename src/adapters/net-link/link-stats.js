// src/adapters/net-link/link-stats.js — one link's counts (UDP plan §5),
// one job: loss from the gaps in q (reordering does not count as loss),
// datagrams in and out. Pure; shared by the page and the relay.
"use strict";

export function createLinkStats() {
  let tx = 0, rx = 0, maxQ = 0, late = 0;
  return {
    noteTx() { tx++; },
    /** q of a datagram that came in (1, 2, …) */
    noteRx(q) { rx++; if (q > maxQ) maxQ = q; else late++; },
    snapshot() {
      const lost = Math.max(0, maxQ - rx);
      return { tx, rx, lost, late, loss: maxQ ? lost / maxQ : 0 };
    },
  };
}
