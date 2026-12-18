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
//    A side turn (1 / 2) carries the junction the player saw, it.seen
//    (loop-seen.js), packed into the code (src/core/input-code.js);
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
import { dirCodes } from "./dir-codes.js";
import { NET_Q_MAX } from "./loop-rules.js";
import { intentOf, withSeen } from "../core/input-code.js";

const SIDE_CODES = new Set([1, 2]);     // the turns that may carry the seen junction

const NEXT_WANT = { 1: (w) => (w + 3) % 4, 2: (w) => (w + 1) % 4 };

/** S: the loop's state (world, seat, netQ, netWant, netUntil); net: a Net;
    onSeen(cell, d): optional, a turn code carrying the junction `cell` went out for direction d */
export function createNetSteer(S, net, onSeen = null){
  let seenNow = null;                   // the junction in the code FRONT just made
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
      const code = withSeen(codes[0], it.seen, S.world.COLS);
      if (code !== codes[0]) seenNow = { cell: it.seen, d: it.d };
      return code;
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
  // send what the free tick takes: at most one code per stamped tick
  function drain(){
    while (S.netQ.length){
      const at = stampNow();
      if (at !== null && at <= S.netUntil) return;
      seenNow = null;
      const code = FRONT[kindOf(S.netQ[0])](S.netQ[0]);
      if (!code) continue;
      if (!net.sendCode(code)){ S.netQ = []; return; }   // dead / watch / cut: nothing in flight
      if (seenNow && onSeen) onSeen(seenNow.cell, seenNow.d);
      if (at !== null) S.netUntil = at;
      predict(intentOf(code));
    }
  }
  function push(it){
    if (S.netQ.length < NET_Q_MAX) S.netQ.push(it);
    drain();
  }
  // the net tick `tick` ran (after stepTick): my codes up to netUntil are in
  function tick(t){
    if (t >= S.netUntil) S.netWant = null;
    drain();
  }
  function reset(){ S.netQ = []; S.netWant = null; S.netUntil = -1; }
  return { push, tick, reset };
}
