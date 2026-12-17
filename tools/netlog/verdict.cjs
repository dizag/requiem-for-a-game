// verdict.cjs — the network log's judgement, pure functions over parsed
// lines (analyze.cjs reads the files). Per seat: the numbers, then for each
// suspect (uplink network, downlink, the client machine, the settings) the
// thresholds it passed. The verdict names the suspects whose evidence is
// there; none: "неубедително" with what is missing.
//  - LAG_CUT what-if: an episode's maxHeldMs (the longest the lead waited on
//    it) against each LAG_CUT; a cut episode is censored at LAG_CUT, so its
//    length is LAG_CUT + the seat's seat.back (cut -> resume), unknown when
//    it never came back.
//  - D what-if: late is relative to an anchor that a long stall moves for
//    good, so it is read against the seat's own sliding minimum (5 s).
//  - client windows that were cut, paused or not yet playing are left out;
//    a page's silence from the relay that another seat's own gap explains
//    is not the downlink's.
"use strict";

const TH = {
  gap95: 250, gapMax: 600, gapShare: 0.10,     // uplink: a second with a long gap
  rttJitter: 150,                              // rtt p95 - p50
  bufShare: 0.10,                              // downlink: seconds with unsent bytes
  rxGap: 600,                                  // the page's longest silence from the relay
  tpsLow: 18, stallFree: 0.2,                  // the client: slow without waiting
  d250Share: 0.10, ltShare: 0.10,              // long frames / long tasks per window
  shortEpisodeMs: 2500, shortBehind: 30, backShort: 2000, lateWindowMs: 5000,
};
const LAGCUTS = [1000, 2000, 3000, 5000];
const DS = [3, 4, 5, 6];

function q(xs, p) {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
}
const share = (xs, f) => (xs.length ? xs.filter(f).length / xs.length : 0);
const pct = (x) => Math.round(x * 100) + "%";

// lines: parsed JSONL objects; clients: extra client windows [{room, seat, ...tr}]
function collect(lines, clients = []) {
  const seats = new Map(), relay = { lagCutMs: 1000, dly: 3, tickMs: 50 };
  const S = (room, seat) => {
    const k = room + ":" + seat;
    if (!seats.has(k)) seats.set(k, { room, seat, sec: [], rtt: [], lost: 0, cli: [], lag: [], cuts: [],
                                      backs: [], drops: [], frames: [], addr: null });
    return seats.get(k);
  };
  for (const l of lines) {
    if (l.kind === "relay.start") Object.assign(relay, { lagCutMs: l.lagCutMs ?? relay.lagCutMs,
                                                        dly: l.dly ?? relay.dly, tickMs: l.tickMs ?? relay.tickMs });
    if (l.room === undefined || l.room === null || !(l.seat >= 0)) continue;
    const s = S(l.room, l.seat);
    switch (l.kind) {
      case "seat.sec": s.sec.push(l); break;
      case "rtt": s.rtt.push(l.ms); break;
      case "rtt.lost": s.lost++; break;
      case "seat.back": s.backs.push(l); break;
      case "client.sec": s.cli.push(l); break;
      case "lag.end": s.lag.push(l); break;
      case "seat.cut": s.cuts.push(l); break;
      case "seat.drop": s.drops.push(l); break;
      case "frame.in": s.frames.push(l); break;
      case "seat.addr": s.addr = { ip: l.ip, via: l.via, cc: l.cc, tr: l.tr }; break;
    }
  }
  for (const c of clients) if (c.room && c.seat >= 0) S(c.room, c.seat).cli.push(c);
  return { seats, relay };
}

// a second the seat played (not paused): its long input gap, or no input at all
const played = (x) => x.p !== 1;
const longGap = (x) => (x.gap95 || 0) > TH.gap95 || (x.gapMax || 0) > TH.gapMax ||
                       ((x.nI || 0) === 0 && (x.idleMs || 0) > TH.gapMax);

// a client window that says something about the machine: playing, not cut
const playing = (c) => c.cut !== 1 && (c.exec === undefined || c.exec >= 0) &&
                       ((c.ticks || 0) > 0 || (c.stallMs || 0) > 0);

// late against the seat's own minimum over the last windowMs (frame.in)
function relLates(frames, windowMs) {
  const out = [], win = [];
  for (const f of frames) {
    if (f.late === null || f.late === undefined) continue;
    while (win.length && f.ts - win[0].ts > windowMs) win.shift();
    win.push(f);
    out.push(f.late - Math.min(...win.map((x) => x.late)));
  }
  return out;
}

// the cut episodes' lengths: LAG_CUT + the time to the seat's back (null: never back)
function cutLengths(s, relay) {
  const backs = s.backs.slice().sort((a, b) => a.ts - b.ts);
  return s.cuts.filter((c) => c.why === "lag").map((c) => {
    const b = backs.find((x) => x.ts >= c.ts);
    return b ? relay.lagCutMs + b.backMs : null;
  });
}

// another seat of the room had its own long input gap in [from, to]
function othersGap(room, seat, from, to) {
  return room.some((x) => x.seat !== seat && x.ts >= from && x.ts <= to + 1000 && played(x) && longGap(x));
}

function numbersOf(s, relay, room = []) {
  const sec = s.sec, cli = s.cli.filter(playing);
  const live = sec.filter(played);
  const tpsSend = [];
  for (let i = 1; i < sec.length; i++) {
    const dt = (sec[i].ts - sec[i - 1].ts) / 1000;
    if (dt > 0 && sec[i].top !== null && sec[i - 1].top !== null) tpsSend.push((sec[i].top - sec[i - 1].top) / dt);
  }
  const cliWin = cli.map((c) => ({ tps: c.tps, stallFrac: c.w ? (c.stallMs || 0) / c.w : 0,
                                   hid: (c.hidMs || 0) > 0 || c.hid === 1, rxGapMax: c.rxGapMax || 0,
                                   d250: c.f ? c.f.d250 || 0 : null, lt: c.f && c.f.lt !== undefined ? c.f.lt : null,
                                   stallBy: c.stallBy || {}, seat: c.seat,
                                   rxOthers: c.ts !== undefined && othersGap(room, c.seat, c.ts - (c.w || 0), c.ts) }));
  const lates = s.frames.length ? relLates(s.frames, TH.lateWindowMs)
    : live.filter((x) => x.lateMax !== null && x.lateMin !== null).map((x) => x.lateMax - x.lateMin);
  return {
    secs: sec.length, pausedSecs: sec.length - live.length,
    gap95: q(live.map((x) => x.gap95).filter((x) => x !== null), 0.5),
    gapLongShare: share(live, longGap),
    gapWorst: live.reduce((m, x) => Math.max(m, x.gapMax || 0), 0),
    lateWorst: sec.reduce((m, x) => Math.max(m, x.lateMax || 0), 0),
    bufShare: share(sec, (x) => (x.bufMax || 0) > 0),
    bufWorst: sec.reduce((m, x) => Math.max(m, x.bufMax || 0), 0),
    behindWorst: sec.reduce((m, x) => Math.max(m, x.behindMax || 0), 0),
    sendTps50: q(tpsSend, 0.5),
    rtt50: q(s.rtt, 0.5), rtt95: q(s.rtt, 0.95), rttN: s.rtt.length, rttLost: s.lost,
    cliN: cli.length, cliLeftOut: s.cli.length - cli.length,
    cliTps50: q(cliWin.map((c) => c.tps).filter((x) => Number.isFinite(x)), 0.5),
    slowFreeShare: share(cliWin, (c) => c.tps < TH.tpsLow && c.stallFrac < TH.stallFree && !c.hid),
    d250Share: share(cliWin.filter((c) => c.d250 !== null), (c) => c.d250 > 0),
    ltShare: share(cliWin.filter((c) => c.lt !== null), (c) => c.lt > 0),
    ltKnown: cliWin.some((c) => c.lt !== null),
    hidShare: share(cliWin, (c) => c.hid),
    rxGapShare: share(cliWin, (c) => c.rxGapMax > TH.rxGap && !c.rxOthers),
    lates, cuts: s.cuts.length, lags: s.lag.length, drops: s.drops.length,
    cutsLag: s.cuts.filter((c) => c.why === "lag").length,
    cutsClosed: s.cuts.filter((c) => c.why === "closed").length,
    cutsPaused: s.cuts.filter((c) => c.paused).length,
  };
}

// for each LAG_CUT: cuts = episodes that would still be cut, unknown = cut
// episodes whose seat never came back (they count as cut)
function whatIf(s, relay, n) {
  const held = s.lag.filter((l) => l.why !== "cut" && l.maxHeldMs !== undefined).map((l) => l.maxHeldMs);
  const cutLen = cutLengths(s, relay);
  const lagCut = {};
  for (const L of LAGCUTS)
    lagCut[L] = { cuts: held.filter((ms) => ms >= L).length + cutLen.filter((ms) => ms === null || ms >= L).length,
                  unknown: cutLen.filter((ms) => ms === null).length };
  const dly = {};
  for (const D of DS) dly[D] = n.lates.length ? share(n.lates, (x) => x > D * relay.tickMs) : null;
  return { lagCut, dly, basis: s.frames.length ? "frame.in (спрямо 5 s минимум)" : "seat.sec lateMax−lateMin" };
}

function judge(s, relay, room = []) {
  const n = numbersOf(s, relay, room);
  const wi = whatIf(s, relay, n);
  const ev = { up: [], down: [], client: [], settings: [] };
  const missing = [];
  const rttJit = n.rtt95 !== null && n.rtt50 !== null ? n.rtt95 - n.rtt50 : null;
  const clientClean = n.cliN > 0 && n.slowFreeShare < 0.1 && n.d250Share < TH.d250Share &&
                      n.ltShare < TH.ltShare && n.hidShare < 0.05;
  if (n.gapLongShare >= TH.gapShare) ev.up.push("дълги паузи между входовете в " + pct(n.gapLongShare) + " от секундите (най-дълга " + n.gapWorst + " ms)");
  if (rttJit !== null && rttJit > TH.rttJitter) ev.up.push("RTT p95−p50 = " + rttJit + " ms (p50 " + n.rtt50 + ")");
  if (ev.up.length && n.cliN > 0 && !clientClean) ev.up.push("(но и клиентът не е чист — виж по-долу)");
  if (n.bufShare >= TH.bufShare) ev.down.push("неизпратени байтове към седалката в " + pct(n.bufShare) + " от секундите (макс " + n.bufWorst + " B)");
  if (n.rxGapShare >= 0.1) ev.down.push("страницата е чакала релето > " + TH.rxGap + " ms в " + pct(n.rxGapShare) + " от прозорците");
  if (n.slowFreeShare >= 0.1) ev.client.push("под " + TH.tpsLow + " тика/s без да чака в " + pct(n.slowFreeShare) + " от прозорците");
  if (n.d250Share >= TH.d250Share) ev.client.push("кадри > 250 ms в " + pct(n.d250Share) + " от прозорците");
  if (n.ltShare >= TH.ltShare) ev.client.push("long tasks в " + pct(n.ltShare) + " от прозорците");
  if (n.hidShare >= 0.05 || n.cutsPaused > 0) ev.client.push("скрит таб/пауза: " + pct(n.hidShare) + " от прозорците, cut-ове в пауза " + n.cutsPaused);
  // too strict: the lag cuts' seats came back soon (the episode would have
  // ended under a longer LAG_CUT) and they were not far behind
  const cutLen = cutLengths(s, relay), backs = cutLen.filter((ms) => ms !== null);
  const soon = backs.filter((ms) => ms - relay.lagCutMs <= TH.backShort).length;
  const behindCut = q(s.cuts.filter((c) => c.why === "lag").map((c) => c.maxBehind ?? c.behind ?? 0), 0.5);
  if (n.cutsLag > 0 && soon * 2 > n.cutsLag && (behindCut === null || behindCut < TH.shortBehind)) {
    const at3 = wi.lagCut[3000];
    ev.settings.push(soon + " от " + n.cutsLag + " lag cut-а се върнаха до " + TH.backShort + " ms след cut-а " +
                     "(изоставане медиана " + behindCut + " тика); с LAG_CUT 3 s биха останали " + at3.cuts);
  }
  if (n.cliN === 0) missing.push("няма client.sec от тази седалка (старата страница или няма tele)");
  if (n.rttN === 0) missing.push("няма rtt");
  if (n.cutsLag > backs.length) missing.push((n.cutsLag - backs.length) + " lag cut-а без seat.back: дължината им не е известна");
  if (!n.ltKnown && n.cliN > 0) missing.push("браузърът не дава long tasks (Safari/Firefox): само rAF dt");
  const names = { up: "мрежа (нагоре: гост → релето)", down: "мрежа (надолу: релето → гост)",
                  client: "клиентската машина / браузърът", settings: "твърде строги настройки" };
  const found = Object.keys(ev).filter((k) => ev[k].length && !(k === "up" && ev.up.length === 1 && ev.up[0].startsWith("(")));
  const verdict = found.length ? found.map((k) => names[k]).join(" + ") : "неубедително";
  return { n, ev, missing, verdict, whatIf: wi };
}

function analyze(lines, clients = []) {
  const { seats, relay } = collect(lines, clients);
  const rooms = new Map();          // room -> every seat's seat.sec lines
  for (const s of seats.values()) rooms.set(s.room, (rooms.get(s.room) || []).concat(s.sec));
  const out = [];
  for (const s of seats.values()) {
    if (!s.sec.length && !s.cuts.length && !s.lag.length && !s.cli.length) continue;
    out.push({ room: s.room, seat: s.seat, addr: s.addr, ...judge(s, relay, rooms.get(s.room) || []) });
  }
  return { relay, seats: out };
}

module.exports = { analyze, TH, LAGCUTS, DS };
