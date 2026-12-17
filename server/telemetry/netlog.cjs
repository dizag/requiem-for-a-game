// netlog.cjs — buildNetlog: the diagnostic network log's parts, put
// together for the composition root (net-server.js). Off (PAC_NETLOG empty)
// it is a set of no-ops: no line, no {t:"tele"}, the table untouched — the
// protocol is today's. On: a JSONL sink, the seat probe (tapped on the input
// frames), the lag probe (Seats' lag watcher, and on the event bus), the RTT
// pinger and the pages' reports ({t:"tq"}, {t:"tr"}).
// env: PAC_NETLOG (file path), PAC_NETLOG_LEVEL (summary|frames),
// PAC_NETLOG_IP (masked|full|off), PAC_TRUST_PROXY=1 (read proxy headers).
// The file holds addresses: a path under the served root (the repository,
// which the relay serves as static files) is refused and the log stays off.
"use strict";

const path = require("path");
const { NO_TELEMETRY, quiet } = require("./telemetry-port.cjs");
const { fileSink } = require("./jsonl-sink.cjs");
const { realAddrOf } = require("./client-addr.cjs");
const { SeatNetProbe } = require("./seat-probe.cjs");
const { LagProbe } = require("./lag-probe.cjs");
const { RttPinger } = require("./rtt-pinger.cjs");
const { ClientReport } = require("./client-report.cjs");
const { tapFrames } = require("./tap-frames.cjs");

const SERVED_ROOT = path.resolve(__dirname, "..", "..");

// lagWatch is left out: Seats keeps its own no-op watcher
const OFF = Object.freeze({
  on: false, sink: NO_TELEMETRY,
  table: (t) => t, tapped: (mt) => mt, onConnection() {}, onClose() {}, transport() {}, start() {}, stop() { return Promise.resolve(); },
});

function settingsOf(env) {
  return { path: String(env.PAC_NETLOG || ""),
           level: env.PAC_NETLOG_LEVEL === "frames" ? "frames" : "summary",
           ip: ["full", "off"].includes(env.PAC_NETLOG_IP) ? env.PAC_NETLOG_IP : "masked",
           // XFF behind a proxy that overwrites it (nginx: PAC_TRUST_PROXY); CF-* only
           // behind a Cloudflare tunnel (PAC_NETLOG_TRUST), nginx passes them as sent
           trust: { xff: env.PAC_TRUST_PROXY === "1" || env.PAC_NETLOG_TRUST === "1",
                    cf: env.PAC_NETLOG_TRUST === "1" } };
}

// is file inside root (the served tree)?
function servedPath(file, root = SERVED_ROOT) {
  const f = path.resolve(file), r = path.resolve(root);
  return f === r || f.startsWith(r + path.sep);
}

// sink: an already built TelemetrySink (tests); else a file at env's path
function buildNetlog({ env, fs, clock, timeline, events, tickMs, relayNums = {}, sink = null,
                       reportEvery = 5000, pingEvery = 2000, servedRoot = SERVED_ROOT }) {
  const cfg = settingsOf(env);
  if (!sink && !cfg.path) return OFF;
  if (!sink && servedPath(cfg.path, servedRoot)) {
    console.error("[netlog] PAC_NETLOG=" + cfg.path + " е под публичната папка на релето — логът остава изключен");
    return OFF;
  }
  const out = sink || fileSink(fs, cfg.path);
  const conns = new WeakMap();      // ws -> {id, at, tr, addr}: the log's own view of a connection
  const connOf = (ws) => conns.get(ws) || {};
  const send = (ws, msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); };
  const offered = new WeakSet();
  const pinger = new RttPinger({ sink: out, clock, send });
  const lagProbe = new LagProbe({ sink: out, clock });
  const offer = (ws) => {
    if (offered.has(ws)) return;
    offered.add(ws);
    send(ws, { t: "tele", on: 1, every: reportEvery });
    pinger.add(ws);
    const room = ws.room ? ws.room.code : null, c = connOf(ws);
    lagProbe.noteSeat(room, ws.idx, c.tr || null);
    out.emit("seat.addr", { room, seat: ws.idx, sock: c.id || null, tr: c.tr || null, ...(c.addr || {}) });
  };
  // the bytes a connection still holds for its peer: its own bufferedOut()
  // port when the transport gives one (UDP), else the WebSocket's count
  const bufferedOut = (ws) => (typeof ws.bufferedOut === "function" ? ws.bufferedOut() : ws.bufferedAmount || 0);
  const seatProbe = new SeatNetProbe({ sink: out, clock, timeline, tickMs, level: cfg.level,
                                       bufferedOut, onFirst: offer });
  lagProbe.attach(events);
  const report = new ClientReport({ sink: out, offered: (ws) => offered.has(ws) });
  const each = quiet(() => { seatProbe.flush(); lagProbe.flush(); });
  const ping = quiet(() => pinger.tick());
  let ids = 0, iv1 = null, iv2 = null;
  return {
    on: true, sink: out,
    lagWatch: lagProbe,             // Seats' {hold, free, cut} port
    // the router's table with the frames tapped and the pages' answers added
    table: (t) => ({ ...tapFrames(t, seatProbe),
                     tq: quiet((ws, m) => pinger.onPong(ws, m)),
                     tr: quiet((ws, m, buf) => report.onReport(ws, m, buf)) }),
    // messageTable's {before, guard, table} with its table tapped
    tapped(mt) { return { ...mt, table: this.table(mt.table) }; },
    // transport: "ws" today; a UDP connection passes its own name
    onConnection(ws, req, transport = "ws") {
      const c = { id: ++ids, at: clock.now(), tr: transport,
                  addr: realAddrOf(req, { trust: cfg.trust, mode: cfg.ip }) };
      conns.set(ws, c);
      out.emit("sock.open", { sock: c.id, tr: transport, ...c.addr });
      // registered first, so it sees the seat before the relay's own close handling
      ws.on("close", quiet((code, reason) => this.onClose(ws, code, reason)));
    },
    // the frames of a connection changed their way ("udp": a DataChannel
    // opened, "ws": back on the socket); the seat's later lines say it
    transport(ws, tr) {
      const c = conns.get(ws);
      if (!c || c.tr === tr) return;
      const from = c.tr;
      c.tr = tr;
      const room = ws.room ? ws.room.code : null;
      if (ws.idx >= 0 && offered.has(ws)) lagProbe.noteSeat(room, ws.idx, tr);
      out.emit("seat.tr", { room, seat: ws.idx, sock: c.id, tr, from });
    },
    onClose(ws, code, reason) {
      const c = connOf(ws);
      lagProbe.onClose(ws, code, reason, c);
      if (!(ws.idx >= 0)) out.emit("sock.close", { sock: c.id || null, code: code === undefined ? null : code });
    },
    start() {
      out.emit("relay.start", { level: cfg.level, ip: cfg.ip, trust: cfg.trust, tickMs, ...relayNums });
      iv1 = clock.setInterval(each, 1000);
      iv2 = clock.setInterval(ping, pingEvery);
    },
    stop() {
      clock.clearInterval(iv1); clock.clearInterval(iv2);
      out.emit("relay.stop", { logErrors: quiet.errors });
      return out.close();
    },
  };
}

module.exports = { buildNetlog, settingsOf, servedPath };
