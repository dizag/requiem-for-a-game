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
  // a new socket; after its ident the resume goes out. Until then it is the
  // try in flight (S.backDialing). A failed dial waits for the timer like a
  // socket that closed; a socket left behind is closed, never kept idle.
  function dial() {
    const old = S.ws;
    let w2 = null;
    try { w2 = new WS(url); } catch (e) { w2 = null; }
    if (!w2) return;
    S.ws = w2;
    S.backDialing = w2;
    if (old && old.readyState <= 1) try { old.close(); } catch (e) {}
    R.attach(w2, () => {
      if (S.dead || S.ws !== w2) return;
      idh.open(w2, () => {
        if (S.backDialing === w2) S.backDialing = null;
        if (!S.dead && S.ws === w2) sendResume();
      });
    });
  }
  // fix round 1: the last dial still connects, or waits on its ident answer
  function inFlight() {
    const w = S.backDialing;
    if (w && w === S.ws && w.readyState <= 1) return true;
    S.backDialing = null;
    return false;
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
    if (inFlight()) { armBack(); return; }   // no second socket, no resume past ident
    R.note("net.dropped", { n: S.backTry + 1, seat: S.seat });
    if (S.ws && S.ws.readyState === 1) sendResume();
    else dial();
    armBack();
  }
  // BACK or my seat bundle: the seat is back, the next drop starts at 600
  // (S.backing: the pump's lost fall is over too — the next one asks again)
  function backDone() { stopBack(); S.backTry = 0; S.backing = false; }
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
    if (SEAT_STATE[m.state]) S.cut = false;   // the seat plays: no stale cut
    if (S.ls) S.ls.waitSince = R.now();
    const f = SEAT_STATE[m.state];
    if (f) f();
  }
  R.comeBack = comeBack;
  R.backDone = backDone;
  R.stopBack = stopBack;
  R.onSeatState = onSeatState;
}
