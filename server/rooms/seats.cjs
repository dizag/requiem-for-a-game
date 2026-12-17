// seats.cjs — Seats: the seat lifecycle of a room. A seat's frontier
// (notePos), its hole (releaseSeat), the room's timers (clearRoomTimers),
// the steward and live count (seatsChanged), the cut and away -> out
// (cutSeat, expireAway) and the LAG_CUT clock (lagSweep, start). A closed
// seat socket is ResumeWindow's (resume-window.cjs).
/* SOLID split Task 9. Who plays now is SeatQueries (built before
   OwnerCommands and Conquest); this class is built after OwnerCommands,
   Transits, Cooldowns and Conquest and takes them. The relay numbers come
   in through the constructor (module constants of net-server.js, read at
   load as before). restRoom (the root emits "roomEmpty", which RoomSleep
   takes: Task 11) and allGone (RoomSleep's stateless helper) come in as
   functions; so does sendNames (the root emits "sendNames", which
   AdminFeed takes: Task 12).
   The close handler (the resume window) is split off into ResumeWindow
   to keep this file small; it takes this class. */
"use strict";
const { NO_EVENTS } = require("../events.cjs");
// the lag watcher port (netlog's LagProbe): told what the sweep saw, never asked
const NO_LAG_WATCH = Object.freeze({ hold() {}, free() {}, cut() {} });

class Seats {
  constructor({ registry, timeline, clock, queries, ownerCommands, transits, cooldowns, conquests,
                sendNames, restRoom, allGone, awayMs, lagCut, dly, tail, holdMs, events = NO_EVENTS,
                lagWatch = NO_LAG_WATCH }) {
    this.registry = registry;       // RoomRegistry (get, values)
    this.timeline = timeline;       // RoomTimeline
    this.clock = clock;             // { now, setTimeout, clearTimeout, setInterval, clearInterval }
    this.queries = queries;         // SeatQueries (liveCount)
    this.ownerCommands = ownerCommands; // OwnerCommands (carrierOf, carryXC)
    this.transits = transits;       // Transits (endTransits, endTransit)
    this.cooldowns = cooldowns;     // Cooldowns (coolSeat)
    this.conquests = conquests;     // Conquest (attackersIn)
    this.sendNames = sendNames;     // r -> the admin watchers' seat labels
    this.restRoom = restRoom;       // r -> the last seat gone: sleep or forget
    this.allGone = allGone;         // r -> no seat socket is open
    this.awayMs = awayMs;           // AWAY_MS (PAC_AWAY_MS)
    this.lagCut = lagCut;           // LAG_CUT (PAC_LAG_CUT)
    this.dly = dly;                 // DLY: the input delay D
    this.tail = tail;               // TAIL: the codes of a full frame
    this.holdMs = holdMs;           // HOLD_MS: the longest common pause
    this.events = events;           // RelayEvents (containers-login Task 6: "seatOut")
    this.lagWatch = lagWatch;       // hold / free / cut: the network log's view of the sweep
    this.lagIv = 0;
  }

  /* Един кадър нагоре може да каЖЕ КЪДЕ е таблицето. Пълният кадър с кодове
     носи [T−B+1 .. T+D], затова изпълнението в мига на пускането е
     tick + дължина − 1 − D + 1 (страницата вика advance() ПРЕДИ
     batchAfterStep — pac-net.js:361-362). Късите кадри с 4 кода са отговори
     на NACK = минали тикове, НИКАКВО доказателство за позиция. N-кадрът е
     обратното: таблицето чака липсващ вход и на изчакване НЕ мърда
     (pac-net.js:344 нулира натрупаното време), значи то е на тика, който
     пишет. */
  notePos(ws, m) {
    let ex;
    if (m.t === "I" && Array.isArray(m.codes) && m.codes.length >= this.tail)
      ex = m.tick + m.codes.length - 1 - this.dly + 1;
    else if (m.t === "N" && typeof m.tick === "number") ex = m.tick;
    else return;
    if (ws.pos === undefined || ex > ws.pos) { ws.pos = ex; ws.posAt = this.clock.now(); }
    else if (ex === ws.pos) ws.posAt = this.clock.now();  // същият фронт = живо, но стои
  }

  /* Стар V-път (MECH §2): дупка + правило. Потокът на мъртвия до края на
     покритието C, после "0 от C+1" — заедно, не на сляпо. Служи и на
     close (преди старт / изключен прозорец), и на изтичането на прозореца,
     и на отказал resume. */
  releaseSeat(r, seat, kind) {
    const timeline = this.timeline;
    kind = kind || "out";               // net §6.7: out | away
    const a = r.arch && r.arch.get(seat);
    let cov = -1;
    if (a) for (const t of a.keys()) if (t > cov) cov = t;
    // Седалка БЕЗ реален поток (ново поемане, което е угаснало): дупката
    // е от сегашния ръб, не от тик 0 — V от 0 би бил "кърпа на миналото"
    // и всеки LS би я прочел като desync. Правилото и без това важи там.
    // Net §6.7: in a rules room the seat's committed frontier says it
    // exactly (a seat cut at round start before any code: from 0).
    let from = cov >= 0 ? cov + 1 : r.maxT + 1;
    if (cov < 0 && timeline.cutOn(r)) from = Math.max(0, timeline.topOf(r, seat) + 1);
    // a seat back from a hole is its own from its BACK tick (seedTop), not
    // from its last archived code: the hole opens at its frontier
    else if (timeline.cutOn(r)) from = Math.max(from, timeline.topOf(r, seat) + 1);
    const codes = [];
    const last = cov >= 0 ? from - 1 : cov;   // codes are [from - len .. from - 1]
    const start = Math.max(0, last - 255);
    // Дупки вътре в прозореца (нефинализирани entria) се пълнят със 0 —
    // от общия запис са, не нагодени на клиента.
    for (let t = start; t <= last; t++) codes.push((a && a.get(t)) || 0);
    r.free = r.free || new Set();
    r.free.add(seat);
    timeline.spanOpen(r, seat, from, kind);      // напускането отваря нов интервал
    const msg = JSON.stringify({ t: "V", seat: seat, from: from, codes: codes, kind: kind });
    const self = r.players[seat];       // a cut seat hears {t:"cut"} instead
    for (const p of r.players)
      if (p !== null && p.readyState === 1 && !(kind === "away" && p === self)) p.send(msg);
    for (const wt of (r.watch || []))
      if (wt.readyState === 1) wt.send(msg);
    timeline.pushLog(r, { q: ++r.seq, t: "V+STREAM", от: "релето", седалка: seat,
                 отТик: from, поток: codes.length });
    console.log("[stая " + r.code + "] място " + seat +
                " е свободно от тик " + from + " (поток " + codes.length +
                " кода) — играта продължава");
    return from;
  }

  /* Task 8: the XC requests and the open O reports of a room hold timers;
     they die with the room (killRoom, wipe). */
  clearRoomTimers(r) {
    const clock = this.clock;
    this.transits.endTransits(r);     // world-map Task 9: the room ends (R14)
    if (r.xc) { for (const e of r.xc.values()) { clock.clearTimeout(e.timer); clock.clearTimeout(e.hold); } r.xc.clear(); }
    if (r.oRep) { for (const e of r.oRep.values()) clock.clearTimeout(e.timer); r.oRep.clear(); }
    if (r.snapWait) { clock.clearTimeout(r.snapWait.timer); r.snapWait = null; }
  }

  /* Task 9: the seats changed (a start, a seating, a leave, a close, a
     wake): a new steward or live count goes to the room; a new seat's
     socket (newWs) hears it in any case; then the XC queue is re-handed. */
  seatsChanged(r, newWs) {
    if (this.registry.get(r.code) !== r) return;
    if (r.rules) {
      const c = this.ownerCommands.carrierOf(r);
      const seat = c ? c.__idx : -1, live = this.queries.liveCount(r);
      const msg = JSON.stringify({ t: "steward", seat: seat, live: live });
      if (r.stewardSeat !== seat || r.stewardLive !== live) {
        r.stewardSeat = seat; r.stewardLive = live;
        for (const p of r.players) if (p && p.readyState === 1) p.send(msg);
        for (const wt of (r.watch || [])) if (wt.readyState === 1) wt.send(msg);
        this.timeline.pushLog(r, { q: ++r.seq, t: "STEWARD", seat: seat, live: live });
      } else if (newWs && newWs.readyState === 1) newWs.send(msg);
    }
    this.ownerCommands.carryXC(r);
    this.sendNames(r);                // admin Task 4: the admin watchers' seat labels
  }

  /* Net §6.7: the seat `s` is cut — away from its frontier. The hole opens
     there (V kind "away"); the seat hears {t:"cut", from} on its own socket,
     which stays open: its late codes are forwarded as 0 (zeroInHole), and it
     may come back with resume (BACK kind "back"). After AWAY_MS the away
     becomes out. info: lagSweep's {why: "lag", heldMs, behind, top, lead,
     paused, sinceMs}, the resume window's {why: "closed"}; the lag
     watcher is told it (the network log), the cut is the same. */
  cutSeat(r, s, info = null) {
    const ws = r.players[s];
    r.pending = r.pending || new Map();
    const old = r.pending.get(s);
    const why = (info && info.why) || "other";
    if (old) { this.clock.clearInterval(old.iv); this.clock.clearTimeout(old.timer); r.pending.delete(s); }
    const from = this.releaseSeat(r, s, "away");
    if (ws) { ws.pausedUntil = 0; ws.pauseSince = 0; }   // the cut ends its pause hold
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: "cut", from: from }));
    const pd = { cut: true, quiet: true, iv: 0, timer: 0, release: null,
                 cid: (ws && ws.cid) || "" };
    pd.release = () => this.expireAway(r, s, pd);
    pd.timer = this.clock.setTimeout(pd.release, this.awayMs);
    r.pending.set(s, pd);
    this.seatsChanged(r);
    this.timeline.pushLog(r, { q: ++r.seq, t: "CUT", seat: s, from: from, ms: this.awayMs });
    const how = why === "lag" ? " изостана " + info.behind + " тика, задържа " + Math.round(info.heldMs) + " ms" +
                                (info.paused ? " (пауза)" : "")
              : why === "closed" ? " изостана (сокетът затворен)" : " изостана";
    console.log("[stая " + r.code + "] седалка " + s + how + " — cut от тик " +
                from + " (away " + (this.awayMs / 1000) + " s)");
    this.lagWatch.cut(r, s, { ...(info || {}), why, from, now: this.clock.now() });
  }

  // Net §6.7: an away seat that did not come back is out at a common tick
  expireAway(r, s, pd, dead = null) {
    if (this.registry.get(r.code) !== r || !r.pending || r.pending.get(s) !== pd) return;
    r.pending.delete(s);
    this.clock.clearInterval(pd.iv);
    this.clock.clearTimeout(pd.timer);
    const at = this.timeline.revivalTick(r, this.clock.now()).at;
    const list = r.vac && r.vac.get(s);
    const sp = list && list.length ? list[list.length - 1] : null;
    if (sp && sp[1] === null) {
      if (!sp[2]) sp[2] = "away";
      if (sp.length < 4) sp[3] = "in";
      (sp[4] = sp[4] || []).push([at, "out"]);
    }
    const msg = JSON.stringify({ t: "V", seat: s, from: at, kind: "out", codes: [] });
    for (let i = 0; i < r.N; i++) {
      const p = r.players[i];
      if (i === s || !p || p.readyState !== 1) continue;
      if (r.free && r.free.has(i) && !(r.takers && r.takers.has(i))) continue;
      p.send(msg);
    }
    for (const wt of (r.watch || [])) if (wt.readyState === 1) wt.send(msg);
    const z = r.players[s];
    r.players[s] = null;
    this.transits.endTransit(r, s);   // world-map Task 9: out, the transit left
    if (z) { try { z.terminate(); } catch (e) {} }
    this.seatsChanged(r);
    // Siege Task 18: out = dead; В4: the hero dies now (the seat
    // expired), so the cool counts from now; the owner is cooled only
    // with attackers in (a peaceful drop never cooled it). A cut seat that
    // leaves with dead (its page saw the death) counts from the death and
    // is cooled as died, as a plain leave with dead is
    this.cooldowns.coolSeat(r, pd.cid, dead === null ? this.clock.now() : this.clock.now() - dead,
             (dead !== null && !pd.self) || !!this.conquests.attackersIn(r), s);
    this.timeline.pushLog(r, { q: ++r.seq, t: "OUT", seat: s, from: at });
    this.events.emit("seatOut", { r, seat: s, cid: pd.cid, dead: dead !== null });   // Task 6: stats
    console.log("[stая " + r.code + "] седалка " + s + " away → out от тик " + at);
    if (this.allGone(r) && r.pending.size === 0) this.restRoom(r);
  }

  /* Net §6.7: the LAG_CUT clock. eff(X) = min(top X, top Y + D for every
     other seat Y) is how far X can step; lead = the furthest. r.leadAt
     remembers when lead first reached each tick. A seat s holds the lead
     back once lead reached top s + D; after LAG_CUT of that (counted from
     its seating and its last peer pause, a hidden tab being paused up to
     HOLD_MS) it is cut. */
  lagSweep(r, now) {
    const timeline = this.timeline, DLY = this.dly;
    if (!timeline.cutOn(r) || !r.started || r.sleeping || this.lagCut <= 0) return;
    const S = [];
    // (a taker waiting for its first input is not a seat yet: its top is
    // a seed, and its code is 0 by rule until BACK)
    for (let i = 0; i < r.N; i++)
      if (r.players[i] && !(r.free && r.free.has(i)) && !(r.takers && r.takers.has(i))) S.push(i);
    if (S.length < 2) return;
    let lead = -Infinity, low = Infinity;
    for (const x of S) {
      let e = timeline.topOf(r, x);
      for (const y of S) if (y !== x) e = Math.min(e, timeline.topOf(r, y) + DLY);
      if (e > lead) lead = e;
      if (timeline.topOf(r, x) + DLY < low) low = timeline.topOf(r, x) + DLY;
    }
    r.leadAt = r.leadAt || new Map();
    for (const k of Array.from(r.leadAt.keys())) if (k > lead || k < low) r.leadAt.delete(k);
    const start = r.lead === undefined || r.lead > lead ? Math.max(low, lead) : r.lead + 1;
    for (let t = Math.max(start, low); t <= lead; t++) if (!r.leadAt.has(t)) r.leadAt.set(t, now);
    r.lead = lead;
    let maxTop = -Infinity;
    for (const x of S) maxTop = Math.max(maxTop, timeline.topOf(r, x));
    for (const s of S) {
      const p = r.players[s];
      if (!p || p.readyState !== 1 || (r.pending && r.pending.has(s))) { this.lagWatch.free(r, s, now, "gone"); continue; }
      const top = timeline.topOf(r, s);
      const at = r.leadAt.get(top + DLY);
      if (at === undefined) { this.lagWatch.free(r, s, now, "caught"); continue; }
      const held = (p.pausedUntil || 0) > now;
      // past the hold the keepalive no longer counts: the others play on
      // (owner 2026-12-05: a locked phone killed the visitor's game)
      const last = held ? Math.max(at, p.seatAt || 0) : Math.max(at, p.seatAt || 0, p.pausedUntil || 0);
      this.lagWatch.hold(r, s, { now, at, last, behind: maxTop - top, top, lead, paused: held });
      if (held && now - (p.pauseSince || now) < this.holdMs) continue;
      if (now - last >= this.lagCut)
        this.cutSeat(r, s, { why: "lag", heldMs: now - last, behind: maxTop - top, top, lead, paused: held,
                             sinceMs: now - at });
    }
  }
  // the LAG_CUT sweep over every room, every 10 ms (never cleared, as before)
  start() {
    this.lagIv = this.clock.setInterval(() => {
      const now = this.clock.now();
      for (const r of this.registry.values()) this.lagSweep(r, now);
    }, 10);
    if (this.lagIv.unref) this.lagIv.unref();
  }
}

module.exports = { Seats };
