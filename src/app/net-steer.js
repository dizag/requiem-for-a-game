// src/app/net-steer.js — the net seat's outgoing codes. The lockstep keeps
// ONE code of mine per tick (a second press stamped for the same tick
// replaces the first), so every code waits in a small queue and goes out
// when no other code of mine is stamped for that tick yet: at once when
// the tick is free, else at the next net tick (tick()).
//
// The queue holds what the player asked for, not ready codes:
//  * {d}: an arrow — the hero's want should end on compass direction d. The
//    code is worked out when it is sent, against the hero's heading THEN and
//    the want the codes already stamped will give (dir-codes.js); a [2, 2]
//    sends one 2 and stays at the front for the next tick;
//    A side turn (1 / 2) carries the junction the press means, it.seen
//    (loop-input.js sawCell), packed into the code (src/core/input-code.js);
//  * {code}: a raw code (a touch turn 1..3, use 4, next 5), sent as it is.
//
// netWant = the want after my stamped codes (null = the hero's own want is
// the truth); netUntil = the tick my last code was stamped for. A net tick
// at or past netUntil means every code of mine has landed or was lost (a
// revive hole, a cut): netWant goes back to null, so a lost code never
// leaves the steering wrong. The stamped tick is read from the Net's
// status: the lock stamps a press for sent + 1 (the batch after step T
// covers T + D; a press stamps exec + D). A status without these numbers
// (a test's fake) sends at once; its prediction lasts until the next tick.
//
// onSent (optional): told of every side turn that really went out, as it went
// (ports/steer.js SentTurn: the junction IN the code, the want after it, the
// ticks until the world runs it). The steer knows no drawing: it only says
// what it sent.
import { dirCodes } from "./dir-codes.js";
import { NET_Q_MAX } from "./loop-rules.js";
import { intentOf, seenOf, withSeen } from "../core/input-code.js";

const SIDE_CODES = new Set([1, 2]);     // the turns that may carry the seen junction

const NEXT_WANT = { 1: (w) => (w + 3) % 4, 2: (w) => (w + 1) % 4 };

/** S: the loop's state (world, seat, netQ, netWant, netUntil); net: a Net;
    o.onSent(SentTurn): ports/steer.js */
export function createNetSteer(S, net, { onSent = null } = {}){
  let ran = null;                       // the last net tick that ran (tick()); null: none since the reset
  const hero = () => S.world.heroes[S.seat];
  const want = (h) => S.netWant ?? h.want;
  // the tick a press now would be stamped for; null = unknown
  function stampNow(){
    const st = net.status ? net.status() : null;
    if (st && typeof st.sent === "number") return st.sent + 1;
    if (st && typeof st.exec === "number") return st.exec;
    return null;
  }
  // the code the front item sends now; 0 = nothing to send (it is dropped)
  const FRONT = {
    d(it){
      const h = hero();
      if (!h){ S.netQ.shift(); return 0; }
      const codes = dirCodes({ h: h.h, want: want(h) }, it.d);
      if (codes.length <= 1) S.netQ.shift();
      if (!codes.length) return 0;
      if (!SIDE_CODES.has(codes[0])) return codes[0];
      return withSeen(codes[0], it.seen, S.world.COLS);
    },
    code(it){ S.netQ.shift(); return it.code; },
  };
  const kindOf = (it) => ("d" in it ? "d" : "code");
  function predict(code){
    const h = hero();
    if (!h) return;
    if (code === 3) S.netWant = (h.h + 2) % 4;
    else if (NEXT_WANT[code]) S.netWant = NEXT_WANT[code](want(h));
  }
  // the next net tick to run; null = unknown
  function nextTick(){
    if (ran !== null) return ran + 1;
    const st = net.status ? net.status() : null;
    return st && typeof st.exec === "number" && st.exec >= 0 ? st.exec : null;
  }
  // a side turn that went out, stamped for tick `at` -> ports/steer.js SentTurn
  function sentOf(code, at){
    const next = nextTick();
    return { intent: intentOf(code), cell: seenOf(code, S.world.COLS, S.world.ROWS), to: S.netWant,
             wait: at !== null && next !== null && at >= next ? at - next : null };
  }
  // send what the free tick takes: at most one code per stamped tick
  function drain(){
    while (S.netQ.length){
      const at = stampNow();
      if (at !== null && at <= S.netUntil) return;
      const code = FRONT[kindOf(S.netQ[0])](S.netQ[0]);
      if (!code) continue;
      if (!net.sendCode(code)){ S.netQ = []; return; }   // dead / watch / cut: nothing in flight
      if (at !== null) S.netUntil = at;
      predict(intentOf(code));
      if (onSent && SIDE_CODES.has(intentOf(code))) onSent(sentOf(code, at));
    }
  }
  function push(it){
    if (S.netQ.length < NET_Q_MAX) S.netQ.push(it);
    drain();
  }
  // the net tick `tick` ran (after stepTick): my codes up to netUntil are in
  function tick(t){
    ran = t;
    if (t >= S.netUntil) S.netWant = null;
    drain();
  }
  function reset(){ S.netQ = []; S.netWant = null; S.netUntil = -1; ran = null; }
  return { push, tick, reset };
}
