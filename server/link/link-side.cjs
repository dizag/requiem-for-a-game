// link-side.cjs — buildLinkSide: the composition of the pages' frame
// channels (UDP plan §4, §8), so net-server.js only wires it. Without
// PAC_UDP_PORT (or without the native module) it is the "off" side: the
// socket carries every frame, as today, and an offer is answered rtc-off.
//   PAC_UDP_PORT       the one UDP port of all channels (ICE mux), e.g. 8790
//   PAC_UDP_PUBLIC_IP  the address the pages reach it at (Docker: the host's)
//   PAC_UDP_BIND       the address to bind (default: all)
//   PAC_UDP_LOSS       tests only: 0..1 of the datagrams dropped both ways
"use strict";
const { FrameOut } = require("./frame-out.cjs");
const { SeatAck } = require("./seat-ack.cjs");
const { DatagramIngress } = require("./datagram-ingress.cjs");
const { RtcHost } = require("./rtc-host.cjs");
const { countSends, noteRx } = require("../../src/adapters/net-link/ws-count.js");
const { guardHandler } = require("./safe-handler.cjs");

// final fix wave C1: a socket's handler that throws is logged (its name), never fatal
const offSide = (log) => ({
  on: false,
  frameOut: new FrameOut(),
  table: {
    "rtc-offer": (ws) => { if (ws.readyState === 1) ws.send(JSON.stringify({ t: "rtc-off" })); },
    "rtc-ice": () => {}, "rtc-close": () => {},
  },
  attach(ws, onMessage) { ws.on("message", guardHandler(onMessage, log)); },
  stop() {},
});

/** env; clock {now, setInterval, clearInterval}; timeline (topOf); netlog
    (transport); deliver(ws, text): the router's way in; ndc: the native
    module (tests), else required here */
function buildLinkSide({ env, clock, timeline, netlog, deliver, ndc = null, log = console.log }) {
  const port = Number(env.PAC_UDP_PORT || 0);
  if (!(port > 0 && port < 65536)) return offSide(log);
  if (!ndc) {
    try { ndc = require("node-datachannel"); }
    catch (e) { log("[udp] node-datachannel липсва (" + e.message + ") — кадрите остават по WebSocket"); return offSide(log); }
  }
  const loss = Math.min(1, Math.max(0, Number(env.PAC_UDP_LOSS || 0) || 0));
  const seatAck = new SeatAck({ topOf: (r, i) => timeline.topOf(r, i), archOf: (r, i) => r.arch && r.arch.get(i) });
  const ingress = new DatagramIngress({ deliver: guardHandler(deliver, log), now: () => clock.now() });
  const host = new RtcHost({ ndc, port, bind: env.PAC_UDP_BIND || null, publicIp: env.PAC_UDP_PUBLIC_IP || null,
                             ingress, seatAck, netlog, clock, loss, log });
  log("[udp] канал за кадрите: UDP " + port + (env.PAC_UDP_PUBLIC_IP ? " · публичен " + env.PAC_UDP_PUBLIC_IP : ""));
  return {
    on: true, host,
    frameOut: new FrameOut({ linkOf: (ws) => host.linkOf(ws) }),
    table: host.table,
    /** a new socket: its messages counted both ways (the fence), the
        datagrams that waited for a message let in after it, its channel
        closed with it */
    attach(ws, onMessage) {
      countSends(ws);
      const safe = guardHandler(onMessage, log);
      ws.on("message", (buf) => { noteRx(ws); safe(buf); ingress.drain(ws); });
      ws.on("close", () => host.drop(ws, "socket"));
    },
    stop() { host.stop(); },
  };
}

module.exports = { buildLinkSide };
