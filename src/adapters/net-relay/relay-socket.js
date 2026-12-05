// src/adapters/net-relay/relay-socket.js — the room's socket: open (join,
// create, resume, admin login), the home ask, the reconnect after a drop,
// the start key, leave, drop and close.
"use strict";
import { PROTO } from "./relay-protocol.js";

// R: createRelayState's context; adds this part's functions to R
export function installSocket(R) {
  const { S, net, WS, url, id, idh, rulesHex, plugins, isAdmin, isLive } = R;
  function attach(ws, onOpen) {
    ws.onopen = onOpen;
    ws.onmessage = (e) => R.onMessage(ws, e.data);
    ws.onerror = () => R.note("net.connRefused", { url: url });
    ws.onclose = () => onClose(ws);
  }
  function onClose(ws) {
    if (S.ws !== ws) return;
    if (S.dead) return;
    S.carry = [];             // I1: the relay re-hands what I held
    if (!S.watch && S.seat >= 0 && S.ls && isLive() && S.rc < 2) {
      // a hidden tab (locked phone) redials only when shown: redialing now
      // burns the tries and holds the others again (owner 2026-12-05)
      if (S.hidden) { S.redialLater = true; return; }
      redial(ws);
      return;
    }
    R.die("net.connClosed");
  }
  function redial(ws) {
    S.rc++;
    R.note("net.dropped", { n: S.rc, seat: S.seat });
    setTimeout(() => {
      if (S.dead || S.ws !== ws || !isLive()) return;
      let w2 = null;
      try { w2 = new WS(url); } catch (e) { w2 = null; }
      if (!w2) { R.die("net.noConn"); return; }
      S.ws = w2;
      attach(w2, () => {
        if (S.dead || S.ws !== w2) return;
        idh.open(w2, () => {
          if (!S.dead && S.ws === w2)
            R.sendRaw({ t: "resume", room: S.room, seat: S.seat, id: id,
                      ...(rulesHex ? { rules: rulesHex } : {}) });
        });
      });
    }, 600);
  }
  net.home = function () {
    return new Promise((res, rej) => {
      if (S.ws && S.ws.readyState === 1) {
        R.homeWait.push(res);
        R.sendRaw({ t: "home", id: id });
        return;
      }
      let ws;
      try { ws = new WS(url); } catch (e) { rej(e); return; }
      const to = setTimeout(() => { try { ws.close(); } catch (e) {} rej(new Error("no home answer")); }, 5000);
      ws.onopen = () => idh.open(ws, () => { try { ws.send(JSON.stringify({ t: "home", id: id })); } catch (e) {} });
      ws.onmessage = (e) => {
        let m; try { m = JSON.parse(String(e.data)); } catch (err) { return; }
        if (m.t === "ident") { idh.reply(ws, m); return; }
        if (m.t !== "home") return;
        clearTimeout(to);
        S.home = R.homeOf(m);
        if (m.owned) S.owned = true;
        R.signal(m);
        try { ws.close(); } catch (err) {}
        res(S.home);
      };
      ws.onerror = () => { clearTimeout(to); rej(new Error("connection to " + url + " refused")); };
    });
  };

  net.open = function (code, opts) {
    opts = opts || {};
    return new Promise((res, rej) => {
      if (S.ws) { rej(new Error("already open")); return; }
      if (!WS) { rej(new Error("no WebSocket here")); return; }
      R.openRes = res; R.openRej = rej;
      const p = R.parseCode(code, opts.create);
      S.room = p.room;
      S.mode = opts.mode === "conquest" ? "conquest" : "classic";
      S.map = String(opts.map || "");
      const conquest = S.mode === "conquest";
      const w0 = R.takeWarm();
      let ws;
      try { ws = w0 ? w0.ws : new WS(url); } catch (e) { R.openRes = R.openRej = null; rej(e); return; }
      S.ws = ws;
      // Task 10: who I am, before anything else (an account: after the answer)
      const onOpen = () => idh.open(ws, afterIdent);
      const afterIdent = () => {
        // a BACK link (?seat=N, pac-net.js P2 resume): the first message is
        // {t:"resume"} instead of the join — no start, the round runs; the
        // relay answers with the seat bundle or a refusal
        if (opts.resumeSeat != null) {
          R.note("net.returning", { seat: opts.resumeSeat, room: p.room });
          R.sendRaw({ t: "resume", room: p.room, seat: opts.resumeSeat, id: id,
                    ...(rulesHex ? { rules: rulesHex } : {}) });
          return;
        }
        // Task 7: an admin watcher logs in first; its join (no id) waits
        // for the relay's ok (onMessage {t:"admin"})
        if (isAdmin) {
          R.adminJoin = { t: "join", room: p.room, N: p.n, proto: PROTO, watch: true,
                        ...(rulesHex ? { rules: rulesHex } : {}), ...(S.map ? { map: S.map } : {}) };
          R.sendRaw({ t: "admin", pass: R.adminPass });
          R.adminPass = null;
          return;
        }
        if (conquest) R.sendRaw({ t: "home", id: id });
        // net §6.8/§6.9: a page with rules says its protocol version; its
        // create carries the plugin ids and the world options as envelopes
        R.sendRaw({ t: opts.create ? "create" : "join", room: p.room, N: p.n,
                  nick: String(opts.nick || "").trim().slice(0, 20) || undefined, id: id,
                  ...(rulesHex ? { proto: PROTO, rules: rulesHex } : {}),
                  ...(rulesHex && opts.create && plugins ? { plugins: plugins } : {}),
                  ...(rulesHex && opts.create ? { worldOpts: opts.worldOpts || {} } : {}),
                  ...(opts.watch ? { watch: true } : {}),
                  ...(conquest && opts.create ? { conquest: true } : {}),
                  ...(opts.via ? { via: opts.via } : {}),     // world-map Task 8
                  ...(S.map ? { map: S.map } : {}) });
        R.sendRaw({ t: "start" });
        if (S.jump && !S.jumpSent) { S.jumpSent = true; R.sendRaw({ t: "start", now: 1 }); }
      };
      attach(ws, onOpen);
      // an adopted socket whose open event already passed: start now (once)
      if (w0 && w0.open) onOpen();
    });
  };

  // the human start: {t:"start", now:1}; before the socket is open it is
  // sent right after the join (the start key pressed in "ready")
  net.startNow = function () {
    if (S.dead || S.watch || S.ls || S.jumpSent) return;
    S.jump = true;
    if (S.ws && S.ws.readyState === 1) { S.jumpSent = true; R.sendRaw({ t: "start", now: 1 }); }
  };
  // {t:"leave"} only, the socket stays (the old harness's net.leave);
  // siege В4: opts.dead (ms since my hero died) rides along when given
  // owner 2026-11-29: opts.self (killed by its own bomb) rides along too
  net.leave = function (opts) {
    const dead = opts && opts.dead;
    if (dead == null) return R.sendRaw({ t: "leave" });
    return R.sendRaw(opts.self ? { t: "leave", dead, self: true } : { t: "leave", dead });
  };
  // a drop: the socket closes without a leave (the old NET.ws.close());
  // onClose then tries the resume as for any lost connection
  net.dropSocket = function () {
    const ws = S.ws;
    if (!ws) return false;
    try { ws.close(); } catch (e) { return false; }
    return true;
  };
  net.socketState = function () { return S.ws ? S.ws.readyState : 3; };

  // pac-io.js netExit: the one way out of a room — {t:"leave"} frees the
  // seat at once (a bare close is a drop the relay holds for a resume)
  net.close = function (opts) {
    return new Promise((res) => {
      const ws = S.ws;
      R.stopKeep();
      if (ws && ws.readyState === 1 && !S.dead) net.leave(opts);
      if (!S.dead) R.die("net.closed");
      if (!ws || ws.readyState > 1) { res(); return; }
      let done = false;
      const go = () => { if (!done) { done = true; res(); } };
      try { ws.addEventListener ? ws.addEventListener("close", go) : (ws.onclose = go); } catch (e) {}
      setTimeout(go, 1500);
      try { ws.close(); } catch (e) { go(); }
    });
  };
  R.attach = attach;
  R.onClose = onClose;
  R.redial = () => { S.redialLater = false; redial(S.ws); };
}
