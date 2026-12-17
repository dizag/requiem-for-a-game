// client-report.cjs — ClientReport: a page's own summary {t:"tr", ...}
// (relay-telemetry.js on the page) -> one "client.sec" line. Only from a
// seated socket that was offered telemetry, at most maxBytes, and only flat
// numbers, booleans and short strings (one level of objects of those).
"use strict";

function clean(v, depth) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "boolean") return v;
  if (typeof v === "string") return v.slice(0, 40);
  if (v && typeof v === "object" && !Array.isArray(v) && depth < 1) {
    const o = {};
    for (const k of Object.keys(v).slice(0, 24)) { const c = clean(v[k], depth + 1); if (c !== undefined) o[k] = c; }
    return o;
  }
  return undefined;
}

const RESERVED = new Set(["t", "room", "seat", "kind", "ts", "mono"]);

class ClientReport {
  constructor({ sink, maxBytes = 4096, offered = () => true }) {
    this.sink = sink; this.maxBytes = maxBytes;
    this.offered = offered;         // ws -> was it sent {t:"tele"}
  }

  onReport(ws, m, buf) {
    if (!this.offered(ws) || (buf && buf.length > this.maxBytes)) return;
    const out = {};
    for (const k of Object.keys(m).slice(0, 40)) {
      if (RESERVED.has(k)) continue;          // the line's own fields are the relay's
      const c = clean(m[k], 0);
      if (c !== undefined) out[k] = c;
    }
    const r = ws.room;
    this.sink.emit("client.sec", { room: r ? r.code : null, seat: ws.idx, ...out });
  }
}

module.exports = { ClientReport };
