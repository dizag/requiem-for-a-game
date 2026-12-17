// resume-window.cjs — ResumeWindow: a seat socket closed. A watcher just
// goes; a leaver, a taker with no input, a cut seat and a room not yet
// started (or PAC_RESUME_MS=0) get their hole at once or wait for the
// others; a proto room waits LAG_CUT, then cuts the seat; any other room
// holds a RESUME_MS window with a common pause, then the seat is a hole.
/* SOLID split Task 9: the socket's close handler body (onClose), split off
   Seats to keep each file small. It takes Seats (releaseSeat, cutSeat,
   seatsChanged) and SnapJudge (endSwap: the swap guard ends at the
   close) — both built before it. restRoom (the root emits "roomEmpty",
   which RoomSleep takes: Task 11) and allGone (RoomSleep's stateless
   helper) come in as functions. */
"use strict";

class ResumeWindow {
  constructor({ seats, snapJudge, registry, timeline, clock, transits, restRoom, allGone,
                resumeMs, lagCut, pauseKeepMs }) {
    this.seats = seats;             // Seats (releaseSeat, cutSeat, seatsChanged)
    this.snapJudge = snapJudge;     // SnapJudge (endSwap)
    this.registry = registry;       // RoomRegistry (get)
    this.timeline = timeline;       // RoomTimeline (cutOn, pushLog, pauseSend)
    this.clock = clock;             // { setTimeout, clearTimeout, setInterval, clearInterval }
    this.transits = transits;       // Transits (endTransit)
    this.restRoom = restRoom;       // r -> the last seat gone: sleep or forget
    this.allGone = allGone;         // r -> no seat socket is open
    this.resumeMs = resumeMs;       // RESUME_MS (PAC_RESUME_MS)
    this.lagCut = lagCut;           // LAG_CUT (PAC_LAG_CUT)
    this.pauseKeepMs = pauseKeepMs; // PAUSE_KEEP_MS: the pause keepalive
  }

  onClose(ws) {
    // once per socket: an evicted tab's close runs at the eviction
    // (AccountSessions.onEvicted), its "close" event later is a no-op
    if (ws.closeDone) return;
    ws.closeDone = true;
    const { seats, registry, timeline, clock, transits, allGone } = this;
    this.snapJudge.endSwap(ws);       // final review m1
    const r = ws.room; if (!r) return;
    if (ws.watch) {
      // наблюдател: няма седалка, няма V-правило — просто си отива
      const wi = (r.watch || []).indexOf(ws);
      if (wi >= 0) r.watch.splice(wi, 1);
      return;
    }
    const seat = ws.idx;
    if (r.players[seat] !== ws) return;   // заменен socket (resume-замяна)
    seats.seatsChanged(r);                // Task 8/9: the next seat carries
    const rest = () => { if (registry.get(r.code) === r && !r.sleeping) this.restRoom(r); };
    const gone = () => allGone(r) && (!r.pending || r.pending.size === 0);
    if (ws.left) {
      if (allGone(r)) rest();
      return;
    }
    if (r.takers && r.takers.get(seat) && r.takers.get(seat).ws === ws) {
      // Поемателят си отиде без нито един вход: BACK не е бил изпратен,
      // дупката продължава по правило. Седалката остава свободна и може
      // да се поеме отново (от същия след презареждане или от друг).
      r.takers.delete(seat);
      r.players[seat] = null;
      if (r.free) r.free.add(seat);
      transits.endTransit(r, seat);   // world-map Task 9: the seat is freed
      if (allGone(r)) rest();
      return;
    }
    if (r.pending && r.pending.get(seat) && r.pending.get(seat).cut) {
      // net §6.7: a cut seat's socket closed — it stays away till AWAY_MS
      if (gone()) rest();
      return;
    }
    if (!r.started || this.resumeMs <= 0){
      // Стара схема: веднага дупка + правило (MECH §2). До старт няма
      // какво да чака; PAC_RESUME_MS=0 я връща за регресионните тествания.
      seats.releaseSeat(r, seat, "out");
      transits.endTransit(r, seat);   // world-map Task 9: out at once
      if (allGone(r)) rest();
      return;
    }
    if (timeline.cutOn(r) && this.lagCut > 0) {
      /* Net §6.7: a proto room does not pause for a closed socket. The
         seat has LAG_CUT to resume (the others stall at most that long),
         then it is cut — away, its hole from its frontier. */
      r.pending = r.pending || new Map();
      if (!r.pending.has(seat)) {
        const pd = { cut: false, quiet: true, iv: 0, timer: 0, release: null,
                     cid: ws.cid || "" };
        pd.release = () => {
          if (registry.get(r.code) !== r || r.pending.get(seat) !== pd) return;
          r.pending.delete(seat);
          clock.clearTimeout(pd.timer);
          seats.cutSeat(r, seat, { why: "closed" });   // the network log tells it from a lag cut
        };
        pd.timer = clock.setTimeout(pd.release, this.lagCut);
        r.pending.set(seat, pd);
        timeline.pushLog(r, { q: ++r.seq, t: "PEND", seat: seat, ms: this.lagCut });
      }
      return;
    }
    /* P2 resume (DESIGN-resume-p2 D1–D3): седалката НЕ умира веднага.
       W секунди поддържана обща пауза + право {t:"resume"} да върне
       играча на МЯСТОТО. Изтече ли прозорецът — стар V-път. Масов F5
       (всички едновременно) не трие стаята: тя живее, докато последният
       прозорец се затвори, после wipe. Без keepalive паузата се яде от
       10-сек. drop-бюджет и играта умира (репро B). */
    r.pending = r.pending || new Map();
    if (!r.pending.has(seat)) {
      const pd = { iv: 0, timer: 0, release: null,
                       cid: ws.cid || "" };
      const release = () => {
        if (registry.get(r.code) !== r) return;      // стаята вече я няма
        if (!r.pending.has(seat)) return;         // вече освободена
        r.pending.delete(seat);
        clock.clearInterval(pd.iv);
        clock.clearTimeout(pd.timer);
        timeline.pauseSend(r, seat, 0);
        seats.releaseSeat(r, seat, "away");   // net §6.7: a closed socket is away
        transits.endTransit(r, seat);   // world-map Task 9: the window ran out
        seats.seatsChanged(r);
        if (gone()) rest();
      };
      pd.release = release;
      pd.timer = clock.setTimeout(release, this.resumeMs);
      r.pending.set(seat, pd);
      timeline.pauseSend(r, seat, 1);
      pd.iv = clock.setInterval(() => timeline.pauseSend(r, seat, 1), this.pauseKeepMs);
      timeline.pushLog(r, { q: ++r.seq, t: "PEND", seat: seat, ms: this.resumeMs });
      console.log("[stая " + r.code + "] седалка " + seat + " увисна — " +
                  "resume прозорец " + (this.resumeMs / 1000) + " s (обща " +
                  "пауза); после дупка");
    }
    if (gone()) rest();
  }
}

module.exports = { ResumeWindow };
