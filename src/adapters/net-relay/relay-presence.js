// src/adapters/net-relay/relay-presence.js — the lobby's line to the relay
// (openPresence): a socket that says home and passes the owner's signals.
"use strict";
import { relayOnly, TRANSIT_T, ECON_T, ECON_OUT, ID_OUT } from "./relay-protocol.js";
import { endsLine } from "../../ports/ident-end.js";
import { identHook } from "./relay-ident.js";

/**
 * Siege Task 19 (spec §7.2/§7.3): the lobby's line to the relay. A socket
 * that says {t:"home", id} and stays open, so the relay's alert / lost /
 * owned for this identity reach a tab that sits in the lobby (a room's
 * socket gets them too). It reconnects after a drop while not closed.
 * @param {{url:string, id:string, WebSocket?:Function, onMsg:function(Object),
 *          retryMs?:number, ident?:function():Object, onIdent?:function(Object):boolean}} o
 * (containers-login Task 10: ident / onIdent as in createRelayNet)
 * World-map Task 10 (R14): it passes the owner's {t:"transit"} /
 * {t:"transitEnd"} on too, and ownerCmd(code, c) sends the owner's
 * {t:"XC", code, c} on it (GHOSTS ATTACK from the lobby).
 * Economy Task 14 (F14): shop(), buy(item, n) and fee(code, v) as on the
 * room's net; the {t:"shop"} / {t:"fee"} answers go to onMsg. A shop or a
 * fee sent before the socket said home waits for it (the latest of each
 * kind); a buy is never held (false).
 * Economy T14 fix round 1: o.home === false (a socket opened only for the
 * shop / fee) sends no {t:"home"} — the relay would place a home square —
 * until home() asks for it. On a relay without ident (no o.ident) the
 * economy messages carry o.id, the socket's raw id, as {t:"home"} did.
 * @returns {{home:function(), ownerCmd:function(string, Object):boolean,
 *            shop:function():boolean, buy:function(string, number):boolean,
 *            fee:function(string, number):boolean,
 *            tempo:function(string, number=):boolean, nick:function(string):boolean,
 *            close:function()}}
 */
export function openPresence(o) {
  const WS = o.WebSocket || globalThis.WebSocket;
  const retryMs = o.retryMs == null ? 3000 : o.retryMs;
  // owner 2026-12-14: + map (a reload's start screen pulses the delivery's destination)
  const PASS = new Set(["home", "alert", "lost", "owned", "map", ...TRANSIT_T, ...ECON_T]);
  const idh = identHook(o);
  let ws = null, closed = false, timer = 0, ready = false;
  let homeOn = o.home !== false;    // T14 fix round 1: false = no {t:"home"} until home()
  // no ident and no {t:"home"} (that carried the raw id): the id rides along
  const tag = (m) => (m && !homeOn && typeof o.ident !== "function" ? { ...m, id: o.id } : m);
  const held = new Map();           // economy Task 14: kind -> the message to send once ready
  const up = () => !!ws && ws.readyState === 1;
  const put = (m) => { try { ws.send(JSON.stringify(m)); return true; } catch (e) { return false; } };
  const hello = () => { if (up()) put({ t: "home", id: o.id }); };
  // the socket identified: home, then what waited
  const greet = () => {
    ready = true;
    if (homeOn) hello();
    const out = [...held.values()]; held.clear();
    for (const m of out) put(m);
  };
  const say = (m) => (up() && ready ? put(m) : false);
  const hold = (m) => { if (!m) return false; if (say(m)) return true; held.set(m.t, m); return true; };
  function connect() {
    timer = 0;
    if (closed || !WS) return;
    let s;
    try { s = new WS(o.url); } catch (e) { retry(); return; }
    ws = s; ready = false;
    s.onopen = () => idh.open(s, greet);
    s.onmessage = (e) => {
      let m; try { m = JSON.parse(String(e.data)); } catch (err) { return; }
      // Task 10: ident replies; one that ends the line (IDENT_END: "elsewhere",
      // players-admin T8 "banned") ends the retries
      if (m && m.t === "ident") { if (endsLine(m)) closed = true; idh.reply(s, m); return; }
      if (m && PASS.has(m.t)) try { o.onMsg(m); } catch (err) {}
    };
    s.onerror = () => {};
    s.onclose = () => { if (ws === s) { ws = null; ready = false; retry(); } };
  }
  function retry() { if (!closed && !timer && retryMs > 0) timer = setTimeout(connect, retryMs); }
  connect();
  return {
    home: () => { homeOn = true; hello(); },
    ownerCmd(code, c) {
      if (!ws || ws.readyState !== 1 || c === undefined || relayOnly(c)) return false;
      try { ws.send(JSON.stringify({ t: "XC", code: String(code), c: c })); return true; } catch (e) { return false; }
    },
    shop: () => hold(tag(ECON_OUT.shop())),
    nick: (v) => hold(tag(ID_OUT.nick(v))),   // players-admin T5: waits for the ident, like shop
    buy: (item, n) => { const m = tag(ECON_OUT.buy(item, n)); return !!m && say(m); },
    fee: (code, v) => hold(tag(ECON_OUT.fee(code, v))),
    tempo: (code, v) => hold(tag(ECON_OUT.tempo(code, v))),   // maze tempo Task 8
    marketIn: (c, from, side) => hold(tag(ECON_OUT.marketIn(c, from, side))),   // Market T7
    market: () => hold(tag(ECON_OUT.market())),
    swap: (give, take, cost) => { const m = tag(ECON_OUT.swap(give, take, cost)); return !!m && say(m); },
    bait: (code, i) => { const m = tag(ECON_OUT.bait(code, i)); return !!m && say(m); },   // ghost-command Task 6
    // Market part 2 T6: the missions at the market; each answer is a {t:"market"}
    sellMission: (price) => { const m = tag(ECON_OUT.sellMission(price)); return !!m && say(m); },
    unsellMission: () => { const m = tag(ECON_OUT.unsellMission()); return !!m && say(m); },
    buyMission: (id, price) => { const m = tag(ECON_OUT.buyMission(id, price)); return !!m && say(m); },
    takeCourier: (id) => { const m = tag(ECON_OUT.takeCourier(id)); return !!m && say(m); },
    postCourier: (dest, type, n, reward) => { const m = tag(ECON_OUT.postCourier(dest, type, n, reward)); return !!m && say(m); },
    close() {
      closed = true;
      held.clear();
      if (timer) { clearTimeout(timer); timer = 0; }
      const s = ws; ws = null;
      if (s) try { s.close(); } catch (e) {}
    },
  };
}
