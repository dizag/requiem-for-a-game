// seat-handover.cjs — SeatHandover: a seat taken in the middle of the round
// (giveSeat) — a return to one's own seat after a pause, a BACK onto a hole,
// or a new taker of a declared hole. The world comes from the archive
// (snapshot + tail); the revival is on a COMMON tick.
/* SOLID split Task 13. Lockstep (onResume) is lower: it asks for a seat
   through the "giveSeat" event on RelayEvents, which the composition root
   hands to this.giveSeat; JoinFlow (higher) takes this class. It takes
   Lockstep (relayCmd), Outcomes (noteFrom), Seats (seatsChanged), SnapJudge
   (endSwap), OwnerCommands (noteSeatCid), all built before it. */
"use strict";

class SeatHandover {
  constructor({ snapJudge, roomMaps, timeline, ownerCommands, outcomes, seats, queries, lockstep,
                clock, refuseC, sendX }) {
    this.snapJudge = snapJudge;     // SnapJudge (endSwap)
    this.roomMaps = roomMaps;       // RoomMaps (mapOptsOf, bundleOf)
    this.timeline = timeline;       // RoomTimeline (pauseSend, revivalTick, backKind, spanClose, ...)
    this.ownerCommands = ownerCommands; // OwnerCommands (noteSeatCid)
    this.outcomes = outcomes;       // Outcomes (noteFrom)
    this.seats = seats;             // Seats (seatsChanged)
    this.queries = queries;         // SeatQueries (seatLive)
    this.lockstep = lockstep;       // Lockstep (relayCmd)
    this.clock = clock;             // { now, clearTimeout, clearInterval, ... }
    this.refuseC = refuseC;         // (ws, key, args) -> {t:"C", refused}
    this.sendX = sendX;             // (r, tick, seat, c, but) -> the relay's X to the room
  }

  /* Поемане на седалка насред рунда (v9): ЕДИН път и за ВРЪЩАНЕ (собствен
     стол след пауза), и за НОВО поемане (запознал се играч поема обявена
     дупка). Светът идва от архива (snapshot + опашка), а възкресението е на
     ОБЩ тик: при седалка със записан поток BACK-ът тръга веднага от
     измерената граница на живите (revivalTick), при безпоточна седалка
     изчаква ПЪРВИЯ ѝ вход (r.takers). Няма „аз влязох
     сега, а вие ме чакайте": часовник на влизането няма. Отказът е истинска
     причина в {t:"C"} — никога кърпа с нули (фалшив свят е по-лош от менюто). */
  giveSeat(r, ws, seat, pd, back) {
    this.snapJudge.endSwap(ws);                     // final review m1: a new lock
    const mo = this.roomMaps.mapOptsOf(r);
    if (mo === null) {
      if (pd) pd.release();
      this.refuseC(ws, "refused.noMap", { map: r.map });
      return false;
    }
    const b = this.roomMaps.bundleOf(r, mo);
    if (!b.ok) {
      // дупка или отровен архив: отказваме, играта не замира заради отказ
      if (pd) pd.release();
      console.log("[staya " + r.code + "] поемане: отказ — " + b.why);
      this.refuseC(ws, "refused.archive");
      return false;
    }
    if (pd) {
      r.pending.delete(seat);
      this.clock.clearInterval(pd.iv);
      this.clock.clearTimeout(pd.timer);
      if (!pd.quiet) this.timeline.pauseSend(r, seat, 0);   // паузата пада — играта тръгва
    }
    const old = r.players[seat];
    // net §6.7: a cut seat comes back on its own socket — not terminated
    if (old && old !== ws) { try { old.terminate(); } catch (e) {} }
    r.players[seat] = ws;
    this.ownerCommands.noteSeatCid(r, seat, ws);
    ws.room = r; ws.idx = seat; ws.__idx = seat;
    ws.rx = 0; ws.tx = 0; ws.dropFor = 0;
    b.msg.seat = seat;              // маркер: поемане на седалка, не наблюдение
    // B0 T11 fix 2: новият собственик не наследява стария X-фронт — живите
    // табла вече са стъпили до C-1 (бандълът), а при BACK и до backAt-1.
    let seed = b.C - 1;
    if (back) seed = this.closeHole(r, ws, seat, b, seed);
    this.timeline.seedTop(r, seat, seed);
    this.outcomes.noteFrom(r, ws, seed + 1);      // fix round 2 (I2): the seat is its own from here
    const kb = (JSON.stringify(b.msg).length / 1024).toFixed(1);
    this.timeline.pushLog(r, { q: ++r.seq, t: "RESUME", seat: seat,
                               надб: kb + "KB T0=" + b.T0 + " tail=" + (b.C - b.T0) });
    // Фразата „се възстановява" е част от договора с .py гейта: той чака
    // точно нея (wait_log), за да разбере, че resume-бандълът е тръгнал.
    // Премахната беше при въвеждането на етикета поемане/resume, и четирите
    // rejoin-гейта останаха червени по тази причина, а не защото входът не
    // е кацнал.
    console.log("[stая " + r.code + "] " + (back ? "поемане" : "resume") +
                ": седалка " + seat + " се възстановява (" + kb + "KB, T0=" +
                b.T0 + ", опашка " + (b.C - b.T0) + " кода) — паузата пада");
    ws.send(JSON.stringify(b.msg));
    /* The owner identity's seat bundle is followed by {t:"owned", tick}
       (new-core rooms only — the old page never gets it from here), so a
       page that resumed learns its room is owned (it stops re-sending the
       win as O). */
    if (r.rules && r.owner && ws.cid === r.owner)
      ws.send(JSON.stringify({ t: "owned", tick: r.ownedAt }));
    this.seats.seatsChanged(r, ws);            // Task 9: the steward; the XC queue
    this.declareFree(r, ws, seat, b);
    return true;
  }

  // a BACK: the hole closes at a common tick (a seat with a stream: BACK
  // now; a new taker: BACK at its first input) -> the X frontier's seed
  closeHole(r, ws, seat, b, seed) {
    if (r.free) r.free.delete(seat);
    // Дупката се затваря от общ тик: нулите спират, входът ПAKI се чака.
    // Тикът НЕ е гадане: той е измерената граница на живите табла + резерв.
    const rev = this.timeline.revivalTick(r, this.clock.now(), ws);
    const backAt = rev.at;
    seed = Math.max(seed, backAt - 1);
    const hadStream = r.arch.has(seat) && r.arch.get(seat).size > 0;
    if (hadStream) {
      const kind = this.timeline.backKind(r, seat);   // net §6.7: back after away, else in
      this.timeline.spanClose(r, seat, backAt, kind);   // дупката свършва на общия тик
      // world-map Task 8 (R3): the portalIn on the in tick, before BACK
      const pc = this.lockstep.relayCmd(r, backAt, seat, ws);
      if (pc) {
        if (b.msg.cmds) {          // in tick order, as buildBundle lists them
          let i = b.msg.cmds.length;
          while (i > 0 && b.msg.cmds[i - 1][0] > backAt) i--;
          b.msg.cmds.splice(i, 0, [backAt, seat, pc]);
        }
        this.sendX(r, backAt, seat, pc, ws);
      }
      const backMsg = JSON.stringify({ t: "BACK", seat: seat, from: backAt, kind: kind });
      for (const p of r.players)
        if (p !== null && p !== ws && p.readyState === 1) p.send(backMsg);
      for (const w of (r.watch || []))
        if (w.readyState === 1) w.send(backMsg);
      b.msg.resumeAt = backAt;    // страницата подравнява возобновяването
      b.msg.resumeKind = kind;
      this.timeline.pushLog(r, { q: ++r.seq, t: "BACK", seat: seat, from: backAt,
                                 мерен: rev.measured, граница: rev.guess,
                                 бездоказ: rev.unknown });
    } else {
      // Нов поемател: BACK-ът изчаква ПЪРВИЯ вход, за да кацнат всички на
      // един и същи тик ( reviveAt = backAt и при него).
      r.takers = r.takers || new Map();
      r.takers.set(seat, { ws: ws, at: backAt });   // ws.portal waits for its BACK
      // Поемателят научава тика си чак от BACK (1 RTT). Дотогава той е
      // „възкресение предстои": собственият му код е 0, както го виждат
      // всички останали (zeroInHole) — иначе кадърът му зависи от това
      // кога е кацнал BACK-ът.
      b.msg.backPending = 1;
      this.timeline.pushLog(r, { q: ++r.seq, t: "TAKE", seat: seat, at: backAt });
    }
    return seed;
  }

  /* Закъснелият трябва да получи и ПРАВИЛОТО за останалите вакантни места.
     Без тях той чака вход от седалка, която никога няма да проговори:
     10 s мълчание = мъртъв свят, а заедно с него умират и останалите,
     защото чакат него (хванато от старата проба probe-take-seat.js: късият
     паникьосва на stall:3, двойката на stall:2). Пращат се СЛЕД C, не
     преди него — LS на клиента ражда чак при C, преди него V-тата се
     изгубват. from = b.C, не 0: отговореният минал поток идва в tail-а
     на bundle-а, а here от C напред мястото дава 0 по правило. */
  declareFree(r, ws, seat, b) {
    const stillFree = [];
    for (let s = 0; s < r.N; s++) {
      if (s === seat) continue;
      if (this.queries.seatLive(r, s)) continue;     // net §6.7: a cut seat's socket is not live
      const a = r.arch && r.arch.get(s);
      // Седалка СЪС записан поток бандълът го обявява сам през {t:"out"}
      // (страницата :280-284 го слага в ls.out/retiring от тика на напускане).
      // Втори V за него е излишен и би преименувап „retiring" от C — затова
      // тук минават само местата, за които НИКОЙ друг не знае правилото.
      if (a && a.size) continue;
      stillFree.push(s);
    }
    if (stillFree.length) {
      for (const s of stillFree)
        ws.send(JSON.stringify({ t: "V", seat: s, from: b.C, codes: [] }));
      this.timeline.pushLog(r, { q: ++r.seq, t: "V+FORJOIN", seat: seat,
                                 дупки: stillFree.join(",") + "@" + b.C });
    }
  }
}

module.exports = { SeatHandover };
