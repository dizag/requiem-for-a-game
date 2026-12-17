// src/adapters/net-relay/relay-pump.js — stepping: deliver ready ticks to
// the app (pump, advance), the tick hashes (H), the status, the hidden-tab
// keepalive and the hash history.
"use strict";

// R: createRelayState's context; adds this part's functions to R
/** review m6 (the legacy reviving()): my hero waits for its BACK — the
 *  BACK tick not known yet (backPending, a taker), or my reviveAt still
 *  ahead of the lock's execTick. Not a death: no 8 s auto-exit. */
export function waitsBack(ls, seat, backPending){
  if (backPending) return true;
  const rv = ls ? ls.reviveAt.get(seat) : undefined;
  return rv !== undefined && rv > ls.execTick;
}

export function installPump(R) {
  const { S, net, tickMs, now, keepMs } = R;
  function hashStep(T, needHash, h) {
    if (!needHash || h === undefined) return;
    S.ownH.set(T, h);
    if (S.ownH.size > 1200) {
      const ks = Array.from(S.ownH.keys());
      for (let i = 0; i < 600; i++) S.ownH.delete(ks[i]);
    }
    if (S.ls) {
      for (let p = 0; p < S.ls.N; p++) {
        if (p === S.ls.me) continue;
        const ph = S.ls.hIn.get(T + "," + p);
        if (ph !== undefined && ph !== h) return R.die("net.desyncTick", { tick: T });
      }
      if (S.ls.me >= 0) R.netSend({ t: "H", tick: T, h: h, src: S.ls.me });
    } else {
      for (let p = 0; p < S.N; p++) {
        const ph = S.hIn.get(T + "," + p);
        if (ph !== undefined && ph !== h) return R.die("net.desyncTick", { tick: T });
      }
    }
  }
  function deliver(T, codes, stage) {
    const cmds = R.cmdsAt(T);
    const needHash = T % 5 === 4 || S.forceH;
    S.forceH = false;
    let h;
    if (R.tickCb) h = R.tickCb(T, codes, cmds, stage, needHash);
    return { needHash: needHash, h: h };
  }

  // a step that cannot run (ls.status): wait / stall note the stall; lost
  // (seat states Task 3) asks the relay once per fall — S.backing, cleared
  // when the fall is over (backDone, the seat answer, a status not lost)
  function stall(ls, T) {
    S.stalled = true;
    S.backing = false;
    R.note(ls.held ? "net.oppPaused" : "net.oppWait", { tick: T });
  }
  const NOT_OK = {
    wait: stall,
    stall: stall,
    lost() {
      S.stalled = true;
      if (S.backing) return;
      S.backing = true;
      R.comeBack();
    },
  };

  // deliver up to n ready ticks (the runNet loop without the clock)
  net.pump = function (n) {
    n = n == null ? 8 : n;
    let k = 0;
    R.tryCarry();
    while (k < n && !S.dead) {
      if (S.feed) {                         // watcher
        const T = S.feed.cursor;
        if (!S.feed.rowReady(T)) break;
        const f = S.feed.frameAt(T), stage = S.feed.stageFor(T);
        S.feed.consume(T);
        const r = deliver(T, f, stage);
        hashStep(T, r.needHash, r.h);
        k++;
        continue;
      }
      const ls = S.ls;
      if (!ls) break;
      if (S.cut) break;                     // net §6.7: cut — BACK is on its way
      const T = ls.execTick;
      const st = ls.status(T);
      if (ls.desync) { R.die("net.desync", { why: ls.desync }); break; }
      if (st !== "ok") { (NOT_OK[st.slice(0, st.indexOf(":"))] || stall)(ls, T); break; }
      S.backing = false;                    // the input came: the fall is over
      if (S.stalled) {
        S.stalled = false; S.forceH = true; R.note("net.resuming", { tick: T });
        S.lineMsg = S.msg; S.lineAt = R.now() + R.lineKeep;
      }
      if (S.lineAt && R.now() >= S.lineAt) {   // 2 s of play: the resuming line goes
        S.lineAt = 0;
        if (S.msg === S.lineMsg) { S.msg = ""; if (R.onStatus) try { R.onStatus(""); } catch (e) {} }
      }
      const f = ls.frame(T);
      // net §6.7: the bundle's line first (its kinds), then the live
      // V/BACK kinds of the seats it does not tell at T
      const stage = [];
      const tl = S.tlAt && S.tlAt.get(T);
      if (tl) { for (const e of tl) stage.push([e[0], e[1]]); S.tlAt.delete(T); }
      const told = (s) => !!(tl && tl.some((e) => e[0] === s));
      for (const [seat, tk] of ls.retiring)
        if (tk === T && !told(seat)) stage.push([seat, ls.retKind.get(seat) || "out"]);
      const ex = ls.extra.get(T);
      if (ex) { for (const e of ex) if (!told(e[0])) stage.push([e[0], e[1]]); ls.extra.delete(T); }
      for (const [seat, tk] of ls.reviveAt)
        if (tk === T && !told(seat)) stage.push([seat, ls.revKind.get(seat) || "in"]);
      const r = deliver(T, f, stage);
      if (S.dead) break;
      ls.advance();
      ls.batchAfterStep(T);
      hashStep(T, r.needHash, r.h);
      k++;
    }
    return k;
  };
  // real-time pacing: the runNet clock (acc capped at 4 ticks, <= 8 steps)
  net.advance = function (ms) {
    if (S.dead) return 0;
    S.acc += ms;
    if (S.acc > 4 * tickMs) S.acc = 4 * tickMs;
    const want = Math.min(8, Math.floor(S.acc / tickMs));
    if (want <= 0) return 0;
    const k = net.pump(want);
    if (k < want) S.acc = 0; else S.acc -= k * tickMs;
    return k;
  };

  net.status = function () {
    const ls = S.ls;
    return {
      stalled: S.stalled, paused: !!(ls && ls.paused), held: !!(ls && ls.held),
      lead: ls ? ls.sentThrough - ls.execTick : 0, dropN: S.dropN, wire: S.wire,
      exec: ls ? ls.execTick : -1, acc: S.acc, sent: ls ? ls.sentThrough : -1,
      dead: S.dead, msg: S.msg, tick: R.nextTick(), seat: S.seat, watch: S.watch,
      relTop: S.relTop, backPending: S.backPending, topSure: S.topSure, cut: !!S.cut,
      reviving: waitsBack(ls, S.seat, S.backPending),
      desync: (ls && ls.desync) || (S.feed && S.feed.desync) || false,
      snapRefused: S.snapRefused, owned: S.owned, home: S.home, refused: S.refused,
      refusedState: S.refusedState, refusedArgs: S.refusedArgs,
      xcDropped: S.xcDropped, carrying: S.carry.length,
      steward: S.steward, stewardLive: S.stewardLive,
      link: net.link ? net.link() : { kind: "ws" },   // the frame link (relay-link.js)
    };
  };

  // A hidden tab (pac-loop.js visibilitychange): the pumps stand still and
  // the peers get a 'p' keepalive every 2 s, so they wait (the common pause
  // lasts up to 60 s) instead of declaring a drop. Back after more than
  // deadMs without our input asks the relay (comeBack); else 'p' on:0.
  let keepT = 0, hiddenAt = 0;
  function stopKeep() { if (keepT) { clearInterval(keepT); keepT = 0; } }
  net.setHidden = function (on) {
    if (S.dead || !S.ls) { stopKeep(); return; }
    if (on) {
      if (S.hidden) return;
      S.hidden = true; hiddenAt = now();
      R.netSend({ t: "p", on: 1, src: S.ls.me });
      if (!keepT) keepT = setInterval(() => {
        if (!S.hidden || S.dead || !S.ls) { stopKeep(); return; }
        R.netSend({ t: "p", on: 1, src: S.ls.me });
      }, keepMs);
      return;
    }
    if (!S.hidden) return;
    S.hidden = false;
    stopKeep();
    S.acc = 0;                       // no burst of the hidden time on return
    // dropped or cut while hidden: the way back runs now (relay-back.js)
    if (S.backWhenShown) { S.backWhenShown = false; S.stalled = false; R.comeBackShown(); return; }
    // hidden past deadMs: the relay says where my seat stands (Task 3)
    if (now() - hiddenAt > S.ls.deadMs) { S.stalled = false; R.comeBackShown(); return; }
    R.netSend({ t: "p", on: 0, src: S.ls.me });
    S.stalled = false;
  };

  // the last n own tick hashes as [tick, hash] (the old probe's hist)
  net.hist = function (n) {
    const a = Array.from(S.ownH.entries());
    return n == null ? a : a.slice(-n);
  };
  R.hashStep = hashStep;
  R.deliver = deliver;
  R.stopKeep = stopKeep;
}
