// src/adapters/net-relay/relay-telemetry.js — the page's side of the
// diagnostic network log. A decorator: it wraps net.advance, net.setHidden
// and R.onMessage (installed after them) and never changes what they do.
// Off until the relay offers {t:"tele", on, every} (or o.telemetry.local,
// the page's ?netlog=1): then it answers the relay's {t:"tp", s} with
// {t:"tq", s, c} and every `every` ms sends {t:"tr", ...} — this window's
// delivered ticks per second, the ms it stood waiting and on which seat,
// the largest gap between the relay's messages, the socket's unsent bytes,
// the hidden time, plus the app's own sample (o.telemetry.extra(): the
// frame meter; o.telemetry.onStart() starts it when the log does). The
// windows are also kept here (history) for a download. Every step of the
// log's own runs inside quietly(): a throw there never reaches the game.
"use strict";

const HIST_MAX = 720;              // an hour of 5 s windows

const quietly = (f) => function (...a) { try { return f.apply(this, a); } catch (e) { return undefined; } };

// the seats lockstep step T still waits for (ls.status's rule, no side effect)
function missingAt(ls, T) {
  const miss = [];
  for (let p = 0; p < ls.N; p++) {
    if (p === ls.me || ls.outAt(p, T)) continue;
    if (!ls.boxes.has(T + "," + p)) miss.push(p);
  }
  return miss;
}

export function installTelemetry(R) {
  const { S, net, now } = R;
  const opt = R.telemetry || {};
  const setIv = opt.setInterval || ((f, ms) => setInterval(f, ms));
  const clearIv = opt.clearInterval || ((t) => clearInterval(t));
  const extra = typeof opt.extra === "function" ? opt.extra : null;
  const onStart = typeof opt.onStart === "function" ? opt.onStart : () => {};
  const tm = { on: false, send: false, every: 5000, timer: 0, hist: [] };
  let w = null;
  const fresh = () => ({ at: now(), ticks: 0, calls: 0, stallMs: 0, stallBy: {}, rxN: 0, rxGapMax: 0,
                         bufMax: 0, hidMs: 0, accMax: 0, leadMin: null, leadMax: null });
  let lastRx = null, hidAt = null;

  const start = quietly((every, send) => {
    if (!tm.on) onStart();
    tm.on = true; tm.send = tm.send || send;
    if (every > 0) tm.every = every;
    if (!w) w = fresh();
    if (tm.timer) clearIv(tm.timer);
    tm.timer = setIv(report, tm.every);
  });

  const report = quietly(() => {
    if (S.dead) { if (tm.timer) clearIv(tm.timer); tm.timer = 0; return; }
    const t = now(), win = Math.max(1, t - w.at);
    let hidMs = w.hidMs;
    if (S.hidden && hidAt !== null) { hidMs += t - hidAt; hidAt = t; }
    const out = { t: "tr", w: win, tps: Math.round((w.ticks * 10000) / win) / 10, ticks: w.ticks,
                  stallMs: Math.round(w.stallMs), stallBy: w.stallBy, rxN: w.rxN, rxGapMax: w.rxGapMax,
                  bufMax: w.bufMax, dropN: S.dropN | 0, hid: S.hidden ? 1 : 0, hidMs: Math.round(hidMs),
                  accMax: w.accMax, leadMin: w.leadMin, leadMax: w.leadMax, cut: S.cut ? 1 : 0,
                  exec: S.ls ? S.ls.execTick : -1, c: Date.now() };
    if (extra) { try { out.f = extra(); } catch (e) {} }
    tm.hist.push({ seat: S.seat, room: S.room, ...out });
    if (tm.hist.length > HIST_MAX) tm.hist.shift();
    w = fresh();
    if (tm.send) R.sendRaw(out);
  });

  const baseAdvance = net.advance;
  net.advance = function (ms) {
    const k = baseAdvance(ms);
    if (tm.on) noteAdvance(k, ms);
    return k;
  };
  const noteAdvance = quietly((k, ms) => {
    w.calls++; w.ticks += k;
    if (S.acc > w.accMax) w.accMax = S.acc;
    const ls = S.ls;
    if (ls) {
      const lead = ls.sentThrough - ls.execTick;
      if (w.leadMin === null || lead < w.leadMin) w.leadMin = lead;
      if (w.leadMax === null || lead > w.leadMax) w.leadMax = lead;
      // nothing stepped and the lock waits on this tick: whose input is missing
      if (k === 0 && !S.cut && ls.waitTick === ls.execTick) {
        w.stallMs += ms;
        for (const p of missingAt(ls, ls.execTick)) w.stallBy["s" + p] = (w.stallBy["s" + p] || 0) + ms;
      }
    }
    const b = S.ws && S.ws.bufferedAmount;
    if (b > w.bufMax) w.bufMax = b;
  });

  const baseHidden = net.setHidden;
  const noteHidden = quietly((on) => {
    if (on && !S.hidden) hidAt = now();
    else if (!on && S.hidden && hidAt !== null) { w.hidMs += now() - hidAt; hidAt = null; }
  });
  net.setHidden = function (on) {
    if (tm.on) noteHidden(on);
    return baseHidden(on);
  };

  const baseOnMessage = R.onMessage;
  const noteRx = quietly(() => {
    const t = now();
    if (tm.on && lastRx !== null) { w.rxN++; if (t - lastRx > w.rxGapMax) w.rxGapMax = t - lastRx; }
    lastRx = t;
  });
  // the log's own messages: {"t":"tele"...} / {"t":"tp"...}, never the game's
  const ownMessage = (data) => typeof data === "string" && data.startsWith('{"t":"t') &&
    (data.startsWith('{"t":"tele"') || data.startsWith('{"t":"tp"'));
  const onOwn = quietly((ws, data) => {
    const m = JSON.parse(data);
    if (ws !== S.ws) return;
    if (m.t === "tele") { if (m.on) start(Number(m.every) || 5000, true); return; }
    if (m.t === "tp") R.sendRaw({ t: "tq", s: m.s, c: Date.now() });
  });
  R.onMessage = function (ws, data) {
    if (ws === S.ws) noteRx();
    if (ownMessage(data)) { onOwn(ws, data); return; }
    return baseOnMessage(ws, data);
  };

  if (opt.local) start(tm.every, false);
  net.telemetry = { on: () => tm.on, history: () => tm.hist.slice(), flush: () => { if (tm.on) report(); } };
}
