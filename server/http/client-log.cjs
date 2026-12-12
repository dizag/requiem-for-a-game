// client-log.cjs — owner 2026-12-12: a phone shows "Loading…" we cannot see from here. POST
// /client-log {lines:[...]} from the page prints its lines on the relay's console, tagged by the
// page's id and the client's address. On only where PAC_CLIENT_LOG=1 (the dev compose); the body
// is capped at maxBytes, each line at lineChars; anything else is a 404 / 413.
"use strict";

const HEAD = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };

function clientLog({ on, maxBytes = 4096, lineChars = 300, say = console.log, keyOf = (req) => req.socket.remoteAddress }) {
  return (req, res) => {
    if (!on) { res.writeHead(404, HEAD); res.end('{"error":"off"}'); return; }
    if (req.method !== "POST") { res.writeHead(405, HEAD); res.end('{"error":"post"}'); return; }
    let body = "", over = false;
    req.on("data", (c) => { if (over) return; body += c; if (body.length > maxBytes){ over = true; res.writeHead(413, HEAD); res.end('{"error":"big"}'); } });
    req.on("end", () => {
      if (over) return;
      let m = null;
      try { m = JSON.parse(body); } catch { m = null; }
      const lines = m && Array.isArray(m.lines) ? m.lines : [];
      const who = String((m && m.id) || "?").slice(0, 12) + " " + keyOf(req);
      for (const l of lines) say("[клиент " + who + "] " + String(l).slice(0, lineChars));
      res.writeHead(204, HEAD); res.end();
    });
  };
}

module.exports = { clientLog };
