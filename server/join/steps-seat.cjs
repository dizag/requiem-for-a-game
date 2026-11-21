// steps-seat.cjs — the last steps of the join/create chain (steps.cjs):
// the room is there; a sleeping one wakes (or is watched), a started one
// gives a hot seat (or is watched), a lobby gives a seat.
// Each step gets only the deps NEEDS names for it (JoinFlow builds them once):
//   sleeping    roomWake, transits
//   running     queries, handover, transits, roomWake, lockstep
//   seat        queries, ownerCommands, outcomes, lockstep, transits
"use strict";
const { DONE } = require("./steps-entry.cjs");

/* Task 9 (net §6.8): the empty maze. A player wakes it from the
   snap. Task 19 fix round 1: a watcher gets the frozen snap bundle
   (sleepBundleOf) and the room sleeps on — nothing runs. */
const sleeping = {
  name: "sleeping", kind: "act",
  run(ctx, f) {
    const { ws, m, r } = ctx;
    if (!r.sleeping) return null;
    if (m.watch) { f.roomWake.watchAsleep(r, ws); return DONE; }
    f.roomWake.wakeRoom(r, ws, ctx.nick0);
    f.transits.entered(r, ws);     // Siege Task 18; world-map Task 8
    return DONE;
  },
};

const running = {
  name: "running", kind: "act",
  run(ctx, f) {
    const { ws, m, r, code, nick0 } = ctx;
    if (!r.started) return null;
    /* v9 (G2): в HOT стаята местата остават ОТВОРЕНИ и насред рунда.
       Който казва „искам да играя", поема обявена дупка през СЪЩИя път
       като resume-а (giveSeat → BACK/takers, общ тик на възкресение),
       вместо да се свива до наблюдател. m.watch = изрично „само
       гледам" и заобикаля поемането. Няма свободна седалка или архивът
       е дупка = отказ с причина, после наблюдение — без кърпа. */
    if (r.hot && !m.watch) {
      // the owner first gets its own seat back; nobody else gets it
      const order = [];
      if (Number.isInteger(r.ownerSeat) && r.owner && ws.cid === r.owner)
        order.push(r.ownerSeat);
      for (let sIdx = 0; sIdx < r.N; sIdx++) if (!order.includes(sIdx)) order.push(sIdx);
      for (const sIdx of order) {
        if (!r.free || !r.free.has(sIdx)) continue;
        if (f.queries.reserved(r, sIdx, ws)) continue;
        if (r.pending && r.pending.has(sIdx)) continue;   // §6.7: away, kept for its holder
        const occ = r.players[sIdx];
        if (occ && occ.readyState === 1) continue;
        if (!ws.nick) ws.nick = nick0;   // the seat's label (siege Task 18)
        if (f.handover.giveSeat(r, ws, sIdx, null, true)) {
          f.transits.entered(r, ws); // Siege Task 18; world-map Task 8
          f.lockstep.joined(r, sIdx, ws);   // economy Task 7 (F5)
          console.log("[stая " + code + "] late join: " +
            (nick0 || "гост") + " поема седалка " + sIdx +
            " (hot · насред рунд · тик " + r.maxT + ")");
        }
        return DONE;
      }
    }
    // late-join v1 (MECH §2, P3-lite): ако няма какво да се поеме,
    // закъснелият Е наблюдател без седалка. Bundle-ът се сглобява ОТ
    // АРХИВА: snapshot на T0 + опашка до последно пълно покритие.
    // Дупка или твърде къс архив = ОТКАЗ, никога кърпа с нули.
    f.roomWake.watchRunning(r, ws);
    return DONE;
  },
};

// the lobby seat: hot = the first seat with no live socket, else the next
function seatOf(r, ws, f) {
  if (r.hot) {
    for (let sIdx = 0; sIdx < r.N; sIdx++) {
      const p = r.players[sIdx];
      if (f.queries.reserved(r, sIdx, ws)) continue;
      if (!p || p.readyState !== 1) return sIdx;
    }
    return -1;
  }
  const seat = r.players.length;
  return (seat >= r.N || f.queries.reserved(r, seat, ws)) ? -1 : seat;
}

const seat = {
  name: "seat", kind: "act",
  run(ctx, f) {
    const { ws, r, code, nick0 } = ctx;
    const seat = seatOf(r, ws, f);
    if (seat < 0) {
      ws.send(JSON.stringify({ t: "full", runд: false }));
      return DONE;
    }
    // Уникалност на ника в стаята (план A.2): сблъсък -> авто-суфикс
    // "#k" + сигнал {t:"nick"} към клиента (уникалността е задължителна,
    // суфиксът е уговореният избор).
    let nick = nick0;
    if (nick) {
      const taken = new Set();
      for (const p of r.players) if (p && p.nick) taken.add(p.nick.toLowerCase());
      if (taken.has(nick.toLowerCase())) {
        let k = 2;
        while (taken.has(nick0.toLowerCase() + "#" + k)) k++;
        nick = nick0 + "#" + k;
        ws.send(JSON.stringify({ t: "nick", taken: nick0, use: nick }));
      }
    }
    ws.nick = nick;
    ws.room = r; ws.idx = seat; ws.__idx = seat;
    ws.rx = 0; ws.tx = 0; ws.dropFor = 0;
    if (r.hot) r.players[seat] = ws;
    else r.players.push(ws);
    f.ownerCommands.noteSeatCid(r, seat, ws);
    if (r.cmds) f.outcomes.noteFrom(r, ws, f.outcomes.oFrontier(r) + 1);   // fix round 2 (I2)
    const nLive = r.players.filter((p) => p && p.readyState === 1).length;
    console.log("[staya " + code + "] +1 (" + nLive + "/" + r.N + ")");
    if (!r.hot && r.players.length === r.N) f.lockstep.doStart(r);
    // Siege Task 12: an owned maze starts with its owner, as the 1-seat
    // maze did; the other seats are holes from tick 0 (doStart)
    // world-map Task 7: an open square starts with its first seat
    if (r.hot && (nLive === r.N || (r.sieged && seat === r.ownerSeat) || r.open)) f.lockstep.doStart(r);
    f.transits.entered(r, ws);       // Siege Task 18; world-map Task 8
    return DONE;
  },
};

const NEEDS = Object.freeze({
  sleeping: ["roomWake", "transits"],
  running: ["queries", "handover", "transits", "roomWake", "lockstep"],
  seat: ["queries", "ownerCommands", "outcomes", "lockstep", "transits"],
});

module.exports = { NEEDS, sleeping, running, seat };
