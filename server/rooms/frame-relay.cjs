// frame-relay.cjs — FrameRelay: the frames of a running round. A command
// {t:"X"} (onX) and the input frames I, N, F, H, p (one path, onFrame):
// the cut seat's late frames, the pause, the taker's BACK at its first
// input, the archive and the seat's frontier, and the forward to the
// other seats and the watchers.
/* SOLID split Task 10: split off Lockstep (lockstep.cjs) to keep each file
   small; it takes Lockstep (relayCmd, relayOnly) and Outcomes (noteFrom,
   noteTop). sendX comes from server/protocol/wire.cjs (Task 13),
   passed in. */
"use strict";

class FrameRelay {
  constructor({ timeline, clock, queries, lockstep, outcomes, reports, seats, snapJudge, ownerCommands,
                sendX, cmdMax, xHorizon, xPerTick, topJump, peerPauseMs,
                frameOut = { send: (p, str) => p.send(str) } }) {
    this.timeline = timeline;       // RoomTimeline
    this.clock = clock;             // { now, ... }
    this.queries = queries;         // SeatQueries (seatLive)
    this.lockstep = lockstep;       // Lockstep (relayCmd, relayOnly)
    this.outcomes = outcomes;       // Outcomes (noteFrom, noteTop)
    this.reports = reports;         // MissionReports (noteTop); optional (economy Task 6)
    this.seats = seats;             // Seats (notePos)
    this.snapJudge = snapJudge;     // SnapJudge (noteH)
    this.ownerCommands = ownerCommands; // OwnerCommands (xcLanded)
    this.sendX = sendX;             // (r, tick, seat, c, but) -> the relay's X to the pages
    this.cmdMax = cmdMax;           // CMD_MAX
    this.xHorizon = xHorizon;       // X_HORIZON
    this.xPerTick = xPerTick;       // X_PER_TICK
    this.topJump = topJump;         // TOP_JUMP
    this.peerPauseMs = peerPauseMs; // PEER_PAUSE_MS
    this.frameOut = frameOut;       // FrameOut (server/link): a seat's frame channel or its socket
  }

  /* B0 T11: {t:"X", tick, c} — команда (ruling R1: X, защото {t:"C"} е
     отказът и bundle-ът). Само от седнал играч в стая на новото ядро;
     над CMD_MAX байта или тик не цяло = мълчком навън. Релето не
     проверява c: applyCmd на ядрото отказва еднакво при всички. Отива
     при ОСТАНАЛИТЕ (като I — изпращачът си я прилага сам) и при
     наблюдателите като {t:"X", tick, seat, c}; архивира се в r.cmds.
     Task 8 (net §6.2, named contract change): from ANY seat (the old
     owner-only rule is gone). {t:"X", tick, ref} is a carried XC: the
     relay archives and forwards the stored (seat, c) of the request;
     only its current carrier may stamp it, once, while the id still
     waits (siege answers В7: an id held XC_HOLD_MS is dropped). Every
     drop rule here is one the sender checks before it applies the cmd
     (relay-net.js sendCmd / sendCmdAs; for the hold: the XR / carry
     says hold, the carrier stamps only within hold/2 of receiving it
     and drops it unstamped after). The archive's bound: pruning below
     each accepted steward snap (moveBase) times the per-tick limits —
     X_PER_TICK (4) per sending seat per tick, CMD_MAX (1024 B) each. */
  onX(ws, m, buf) {
    const r = ws.room;
    if (!r || !r.cmds || ws.watch || ws.idx < 0 || r.players[ws.idx] !== ws) return;
    if (!this.queries.seatLive(r, ws.idx)) return;      // net §6.7: a cut seat sends nothing
    if (buf.length > this.cmdMax || !Number.isInteger(m.tick)) return;
    const xe = m.ref !== undefined ? (r.xc && r.xc.get(m.ref)) : null;
    if (m.ref !== undefined && !(xe && xe.cws === ws)) return;
    if (!xe && m.c === undefined) return;
    if (!xe && this.lockstep.relayOnly(m.c)) return;   // world-map Task 8: the relay's alone
    const top = this.timeline.topOf(r, ws.idx);
    if (m.tick <= top || m.tick > top + this.xHorizon) return;
    let list = r.cmds.get(m.tick);
    // the per-tick cap counts what this socket's seat sent (a carried X
    // is the carrier's: [seat, c, carrier])
    if (list && list.filter((e) => (e.length > 2 ? e[2] : e[0]) === ws.idx).length >= this.xPerTick) return;
    if (!list) r.cmds.set(m.tick, (list = []));
    const xs = xe ? xe.seat : ws.idx, xcmd = xe ? xe.c : m.c;
    list.push(xe ? [xs, xcmd, ws.idx] : [xs, xcmd]);
    if (xe) this.ownerCommands.xcLanded(r, xe, m.tick);
    const out = JSON.stringify({ t: "X", tick: m.tick, seat: xs, c: xcmd });
    const to = [];
    const str = JSON.stringify(m);
    for (const p of r.players) {
      if (p === ws || !p || p.readyState !== 1) continue;
      if (r.free && r.free.has(p.__idx) &&
          !(r.takers && r.takers.has(p.__idx))) continue;
      p.send(out);
      to.push(p.__idx);
    }
    for (const wt of (r.watch || []))
      if (wt.readyState === 1) wt.send(out);
    this.timeline.pushLog(r, { q: ++r.seq, t: "X", от: ws.idx, към: to, tk: m.tick,
                               ...(xe ? { за: xs, xc: xe.id } : {}) });
  }

  // 'N' = NACK (искат се закъснели входове) — без него дупката е фатална.
  onI(ws, m) { this.onFrame(ws, m); }
  onN(ws, m) { this.onFrame(ws, m); }
  onF(ws, m) { this.onFrame(ws, m); }
  onH(ws, m) { this.onFrame(ws, m); }
  onP(ws, m) { this.onFrame(ws, m); }

  onFrame(ws, m) {
    const r = ws.room;
    if (!r) return;
    if (ws.watch) return;   // наблюдателят само слуша; вход от него няма
    ws.rx = (ws.rx || 0) + 1; ws.lastRx = this.clock.now();
    /* Net §6.7: a cut seat's socket stays open. Its late I/F are
       forwarded with the archive's codes before the hole and 0 inside
       it — they never move the archive, the frontier or the clocks. */
    const zomb = ws.idx >= 0 && r.players[ws.idx] === ws && r.free &&
                 r.free.has(ws.idx) && !(r.takers && r.takers.has(ws.idx));
    if (zomb) {
      if (m.t !== "I" && m.t !== "F") return;
      const za = r.arch && r.arch.get(ws.idx);
      const old = (t) => (za && za.has(t) ? za.get(t) : 0);
      if (m.t === "I" && Array.isArray(m.codes))
        for (let i = 0; i < m.codes.length; i++) m.codes[i] = old(m.tick + i);
      else if (m.t === "F") m.code = old(m.tick);
    }
    if (!zomb && typeof m.tick === "number" && m.tick > r.maxT) r.maxT = m.tick;
    if (!zomb) this.seats.notePos(ws, m);   // от тук релето знае КОЙ КЪДЕ е
    if (m.t === "p" && ws.idx >= 0 && r.players[ws.idx] === ws) {
      // net §6.7: a hidden tab's pause holds the LAG_CUT clock (HOLD_MS)
      const now = this.clock.now();
      if (m.on) { ws.pausedUntil = now + this.peerPauseMs; ws.pauseSince = ws.pauseSince || now; }
      else { ws.pausedUntil = now; ws.pauseSince = 0; }
    }
    // Task 9: a seated seat's H checks the steward's snap at that tick
    if (m.t === "H" && ws.idx >= 0 && r.players[ws.idx] === ws)
      this.snapJudge.noteH(r, ws.idx, m.tick, m.h);
    if (r.takers && (m.t === "I" || m.t === "F")) this.takerBack(r, ws);
    // Архив на входовете: всичко, което мина през релето, е и това,
    // което останалите са МОГЛИ да получат (входовете пътуват само
    // през релето). При напускане този архив става потокът на мъртвия.
    if (m.t === "I" || m.t === "F") this.timeline.zeroInHole(r, ws.idx, m);
    if ((m.t === "I" || m.t === "F") && r.arch && !zomb) this.archive(r, ws, m);
    const to = [];
    const str = JSON.stringify(m);
    for (const p of r.players) {
      if (p === ws || !p || p.readyState !== 1) continue;
      if (r.free && r.free.has(p.__idx) &&
          !(r.takers && r.takers.has(p.__idx))) continue; // мъртвият не
          // слуша; поемателят на дупка е жив клиент — целият свят му
          // трябва (резюме-бундълът свършва на C, после редовете идват
          // по нормалния път)
      if (r.dropLeft > 0 && p.__idx === r.dropTo) {
        r.dropLeft--; p.dropFor = (p.dropFor || 0) + 1;
        this.timeline.pushLog(r, { q: ++r.seq, t: "DROP", от: ws.idx, към: p.__idx,
                                   tk: m.tick, м: m.t });
        continue;
      }
      this.frameOut.send(p, str);
      p.tx = (p.tx || 0) + 1;
      to.push(p.__idx);
    }
    // Наблюдателите слушат ПЪЛНИЯ поток без drop-игри: те са
    // дублиращата проверка на играта, не състезатели.
    for (const wt of (r.watch || [])) {
      if (wt === ws || wt.readyState !== 1) continue;
      wt.send(str);
      wt.tx = (wt.tx || 0) + 1;
    }
    this.timeline.pushLog(r, { q: ++r.seq, t: m.t, от: ws.idx, към: to, tk: m.tick });
  }

  // the taker's first input: the hole closes at a common tick, COMPUTED
  // from the measured positions of the live seats, not 25 by eye
  takerBack(r, ws) {
    const tk = r.takers.get(ws.idx);
    if (!(tk && tk.ws === ws)) return;
    const rev = this.timeline.revivalTick(r, this.clock.now(), ws);
    const at = Math.max(tk.at, rev.at);
    console.log("[stая " + r.code + "] BACK за седалка " + ws.idx +
                " от тик " + at + " · измерено " + rev.measured +
                " · долна граница " + rev.guess +
                " · табла без доказателство: " + rev.unknown);
    r.takers.delete(ws.idx);
    r.free.delete(ws.idx);
    this.timeline.seedTop(r, ws.idx, at - 1);   // B0 T11 fix 2: общият тик на BACK
    this.outcomes.noteFrom(r, ws, at);          // fix round 2 (I2): seated from BACK
    const kind = this.timeline.backKind(r, ws.idx);   // net §6.7: back | in
    this.timeline.spanClose(r, ws.idx, at, kind);  // поемателят проговори: дупката свърши
    // world-map Task 8 (R3): the portalIn on its in tick, to all
    // (the taker too: its own in comes from this BACK), before BACK
    const pc = this.lockstep.relayCmd(r, at, ws.idx, ws);
    if (pc) this.sendX(r, at, ws.idx, pc, null);
    const backMsg = JSON.stringify({ t: "BACK", seat: ws.idx, from: at, kind: kind });
    // BACK-ът отива и към поемателя: на неговата страница няма
    // ls.out за СВОЯТА седалка (тя е в replay-а), затова revive-ът
    // му идва от същия общ тик, а не от локален часовник.
    for (const p of r.players)
      if (p !== null && p.readyState === 1) p.send(backMsg);
    for (const w of (r.watch || []))
      if (w.readyState === 1) w.send(backMsg);
    this.timeline.pushLog(r, { q: ++r.seq, t: "BACK", seat: ws.idx, from: at,
                               мерен: rev.measured, граница: rev.guess,
                               бездоказ: rev.unknown });
  }

  // the seat's codes go in its archive; in a new-core room (or with the
  // cut on) a whole tick at or past the frontier, by no more than
  // TOP_JUMP, moves the seat's frontier (B0 T11 fix 2; the batch's start
  // is normally below it — it carries a tail of past ticks; its end hi
  // is what counts)
  archive(r, ws, m) {
    let a = r.arch.get(ws.idx);
    if (!a) { a = new Map(); r.arch.set(ws.idx, a); }
    if (m.t === "I" && Array.isArray(m.codes))
      for (let i = 0; i < m.codes.length; i++) a.set(m.tick + i, m.codes[i] | 0);
    else if (m.t === "F") a.set(m.tick, m.code | 0);
    if ((r.cmds || this.timeline.cutOn(r)) && Number.isInteger(m.tick)) {
      const top = this.timeline.topOf(r, ws.idx);
      const hi = m.t === "I" && Array.isArray(m.codes)
        ? m.tick + m.codes.length - 1 : m.tick;
      if (m.tick >= 0 && hi > top && hi <= top + this.topJump) {
        r.top.set(ws.idx, hi);
        ws.topAt = this.clock.now();     // fix round 3: not stalled
        this.outcomes.noteTop(r);        // net §6.5 (fix round 2, I2)
        this.reports?.noteTop(r);        // economy Task 6: the mission reports too
      }
    }
  }
}

module.exports = { FrameRelay };
