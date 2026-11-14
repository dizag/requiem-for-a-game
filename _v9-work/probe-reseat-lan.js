/* _v9-work/probe-reseat-lan.js — probe-reseat.js под LAN-профила на
   test-lan4.py. Самият probe (сценарий + проверки) е НЕПРОМЕНЕН: тук само
   всеки клиентски сокет се увива в същото закъснение като lagws_js в
   test-lan4.py — една посока lag + seeded jit, FIFO с clamp (редът се пази
   като по TCP, закъснението не се трупа), без загуби.
   PAC_LAN="lag,jit[,seed]" — default "100,80" -> RTT ~200-360 ms.
   Защо: новият поемател без поток научава тика си на възкресение чак от
   BACK (1 RTT). Локално това е под милисекунда; тук е 4-7 тика — точно
   прозорецът, в който собственият му кадър би зависил от пристигането. */
"use strict";
const prof = String(process.env.PAC_LAN || "100,80").split(",").map(Number);
const LAG = prof[0] | 0, JIT = prof[1] | 0;
const SEED = (prof[2] == null || isNaN(prof[2])) ? 7 : prof[2] | 0;
let s = SEED >>> 0;
const rng = () => { s = (s + 0x6D2B79F5) >>> 0;
  let t = s; t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
function fifo() {
  let last = 0;
  return (f) => { const now = Date.now();
    const at = Math.max(now + LAG + (JIT ? rng() * JIT : 0), last);
    last = at; setTimeout(f, at - now); };
}
const { WebSocket } = require("ws");
const P = WebSocket.prototype;
const send0 = P.send, on0 = P.on;
// Само клиентските сокети (тези, които probe-ът отваря с new WebSocket):
// сървърните (от WebSocketServer) са с _isServer=true.
P.send = function (m, ...a) {
  if (this._isServer) return send0.call(this, m, ...a);
  const up = this.__up || (this.__up = fifo());
  up(() => { if (this.readyState === 1) send0.call(this, m, ...a); });
};
P.on = function (ev, fn) {
  // "open" не се забавя: probe-ът чака отварянията едно след друго и
  // забавен handler би изпуснал вече случилото се събитие на втория сокет.
  if (this._isServer || ev !== "message")
    return on0.call(this, ev, fn);
  const down = this.__down || (this.__down = fifo());
  return on0.call(this, ev, (...a) => down(() => fn(...a)));
};
// Бавен линк = повече обиколки и повече време за същите 420 тика.
if (!process.env.PAC_ROUND_CAP) process.env.PAC_ROUND_CAP = "200000";
if (!process.env.PAC_WALL_MS) process.env.PAC_WALL_MS = "300000";
// Поемателят стъпва веднага след бандъла (като страницата), не след 800 ms.
if (!process.env.PAC_JOIN_POLL) process.env.PAC_JOIN_POLL = "1";
console.log("LAN профил: lag=" + LAG + " jit=" + JIT + " seed=" + SEED +
            " (RTT ~" + 2 * LAG + "-" + 2 * (LAG + JIT) + " ms)");
require("./probe-reseat.js");
