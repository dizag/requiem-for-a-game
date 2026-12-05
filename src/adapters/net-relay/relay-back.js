// src/adapters/net-relay/relay-back.js — the one way back to my seat,
// R.comeBack() (seat states Task 2). A closed socket, a cut and a show
// after hiding all call it; it sends {t:"resume"} on the open socket or
// dials a new one, and tries again after min(backFirst·2^backTry, backMax)
// until the seat is back (BACK, my seat bundle or {t:"seat"}) or the net
// dies (a refusal, "elsewhere", close). One timer at most, no try limit.
"use strict";

// R: createRelayState's context; adds this part's functions to R
export function installBack(R) {
  const { S, WS, url, id, idh, rulesHex, isLive, backFirst, backMax, setTimer, clearTimer } = R;
  function sendResume() {
    return R.sendRaw({ t: "resume", room: S.room, seat: S.seat, id: id,
                       ...(rulesHex ? { rules: rulesHex } : {}) });
  }
  // a new socket; after its ident the resume goes out. A failed dial waits
  // for the timer like a socket that closed.
  function dial() {
    let w2 = null;
    try { w2 = new WS(url); } catch (e) { w2 = null; }
    if (!w2) return;
    S.ws = w2;
    R.attach(w2, () => {
      if (S.dead || S.ws !== w2) return;
      idh.open(w2, () => { if (!S.dead && S.ws === w2) sendResume(); });
    });
  }
  function stopBack() {
    if (S.backTimer) { clearTimer(S.backTimer); S.backTimer = 0; }
  }
  function armBack() {
    const ms = Math.min(backFirst * Math.pow(2, S.backTry), backMax);
    S.backTry++;
    S.backTimer = setTimer(() => { S.backTimer = 0; comeBack(); }, ms);
  }
  // nobody to bring back: a dead net, a watcher, no seat, a stopped loop
  const noSeat = () => S.dead || S.watch || S.seat < 0 || !isLive();
  function comeBack() {
    if (noSeat()) { stopBack(); return; }
    // a hidden tab (locked phone) comes back only when shown: a try now
    // holds the others again (owner 2026-12-05)
    if (S.hidden) { S.backWhenShown = true; if (R.stopKeep) R.stopKeep(); return; }
    if (S.backTimer) return;          // a try is out: its timer decides
    R.note("net.dropped", { n: S.backTry + 1, seat: S.seat });
    if (S.ws && S.ws.readyState === 1) sendResume();
    else dial();
    armBack();
  }
  // BACK or my seat bundle: the seat is back, the next drop starts at 600
  function backDone() { stopBack(); S.backTry = 0; }
  // ruling R1 {t:"seat", state}: this socket already is my seat's — play on
  const SEAT_STATE = {
    play() {},
    paused() {
      if (S.hidden || !S.ls) return;
      R.netSend({ t: "p", on: 0, src: S.ls.me });
      S.stalled = false;
    },
  };
  function onSeatState(m) {
    backDone();
    if (S.ls) S.ls.waitSince = R.now();
    const f = SEAT_STATE[m.state];
    if (f) f();
  }
  R.comeBack = comeBack;
  R.backDone = backDone;
  R.stopBack = stopBack;
  R.onSeatState = onSeatState;
}
