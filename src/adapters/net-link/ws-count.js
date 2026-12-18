// src/adapters/net-link/ws-count.js — the WebSocket message counts the
// fence compares (UDP plan §3), one job: count what a socket sent and
// received. The counts live in a WeakMap, not on the socket.
// countSends(ws) wraps ws.send once (every send of the relay or the page
// goes through it, so no call site changes); noteRx(ws) is called for
// every message that came in, before it is handled.
"use strict";

const counts = new WeakMap();   // ws -> {tx, rx}
const of = (ws) => {
  let c = counts.get(ws);
  if (!c) counts.set(ws, (c = { tx: 0, rx: 0 }));
  return c;
};

export function countSends(ws) {
  const c = of(ws);
  if (c.wrapped) return;
  c.wrapped = true;
  const send0 = ws.send;
  ws.send = function (...args) {
    const r = send0.apply(this, args);   // a throw is no send: not counted
    if (this.readyState === 1) c.tx++;
    return r;
  };
}
export const noteRx = (ws) => { of(ws).rx++; };
export const txOf = (ws) => of(ws).tx;
export const rxOf = (ws) => of(ws).rx;
