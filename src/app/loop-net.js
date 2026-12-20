// src/app/loop-net.js — the loop's net tick: the per-tick order stage ->
// cmds -> stepTick, the results (O) and reports (K) to the relay, the
// re-sent win, and the steward's snaps (Task 9) including saveOwned.
import { SNAP_TICKS, SNAP_MAX } from "./loop-rules.js";
import { dropMismatch } from "./snap-banner.js";

// L: createLoop's context (S = its state); adds this part's functions to L
export function installNet(L) {
  const { S, net } = L;
  // ---- net ----
  // a bundle (open / resume) that replayed the win: the relay may not have
  // the seat's O (it was lost with the old socket) — report it again until
  // the relay says owned; a repeat is answered, never counted twice
  // world-map Task 7 (R5): a win names the seat that finished it (the
  // portals layer's finisher); none known = the owner's win, as before
  const finisherOf = (w) => {
    const f = w.layerState && w.layerState.portals ? w.layerState.portals.finisher : -1;
    return Number.isInteger(f) && f >= 0 ? f : -1;
  };
  const withSeat = (w, e) => (e && e.k === "conquered" && L.finisherOf(w) >= 0
                              ? { ...e, seat: L.finisherOf(w) } : e);
  function reportWon(){
    const by = L.finisherOf(S.world) >= 0 ? L.finisherOf(S.world) : S.world.ownerSeat;
    if (net && S.world.cq && S.world.state === "win" && S.world.conquered && L.netSeat() &&
        S.seat === by && !net.status().owned)
      net.sendOutcome(S.world.tick - 1, L.withSeat(S.world, { k: "conquered" }), S.world.wireHash());
  }
  function onTick(tick, codes, cmds, stage, needHash){
    const w = S.world;
    // economy Task 5 (pre-flight F1): the reports cover the whole net tick,
    // its sys and cmds included — cleared here, before them
    w.beginTick();
    for (const [s, k] of stage) w.applySys(s, { k });
    for (const [s, c] of cmds) w.applyCmd(s, c);
    w.stepTick(codes);
    L.ticked();                      // loop-draw.js: the control points of this tick
    // net-steer.js: my codes stamped up to here are in; the next queued one goes out
    L.steerTick(tick);
    // net §6.5: every result of this tick, with the world's wireHash. O for
    // tick T leaves here, while T runs, before H for T and before the codes
    // for T + D + 1 — the relay counts a seat whose codes passed T + O_LAG
    // without O for T as a dissent (Task 8 fix round 2, I2)
    if (w.out.length){
      const oh = w.wireHash();
      for (const e of w.out) net.sendOutcome(tick, L.withSeat(w, e), oh);
    }
    // economy Task 5: each agreed report as {t:"K"} with the same tick and
    // wireHash; a report alone makes no snap (only w.out below)
    if (w.reports.length){
      const kh = w.wireHash();
      for (const e of w.reports) net.sendReport(tick, e, kh);
    }
    const h = needHash ? w.wireHash() : undefined;       // net §6.3
    // Task 9 (net §6.6): the steward snaps every SNAP_TICKS net ticks and at
    // the tick of every result (the relay checks it against the H / O of
    // another live seat for the same tick)
    if (L.isSteward() && ((tick + 1) % SNAP_TICKS === 0 || w.out.length || S.snapSoon)){
      S.snapSoon = false;
      L.sendSnap(tick);
    }
    return h;
  }
  const isSteward = () => L.netSeat() && net.status().steward === S.seat;
  // the world after net tick `tick` (= the world now) to the relay
  function sendSnap(tick){
    const w = S.world;
    const json = w.serialize();
    if (json.length > SNAP_MAX) return false;     // the relay's cap: it would refuse it
    const s = { tick: tick, h: w.wireHash() >>> 0, data: dropMismatch(JSON.parse(json)) };
    if (!net.sendSnap || !net.sendSnap(s)) return false;
    S.snapsSent++; S.lastSnap = { tick: s.tick, hash: s.h };
    return true;
  }
  // Task 9 (net §6.8: exit cmd -> snap -> leave; follow-up ruling): the
  // session closes. The last live seat's steward stamps its exit at tick t,
  // runs the world on (synchronously: every other seat is out, so each tick
  // is ready at once) until t has run, then snaps the world after t — the
  // snap holds the exit. Then the caller closes. No stamp, or t not reached:
  // no snap (one without the exit would bring the hero back alive). The
  // name stays (main.js, page-close.js).
  const EXIT_RUN_MAX = 64;          // ticks the close may run ahead at most
  function saveOwned(){
    if (!net || !S.opened || !L.isSteward() || net.status().stewardLive > 1) return false;
    const t = net.sendCmd({ k: "exit" });
    if (typeof t !== "number") return false;
    if (t > S.cmdHold) S.cmdHold = t;
    for (let i = 0; i < EXIT_RUN_MAX && net.status().exec <= t; i++)
      if (net.pump(1) < 1) break;
    if (net.status().exec !== t + 1 || L.netDead()) return false;
    return L.sendSnap(t);
  }
  Object.assign(L, { finisherOf, withSeat, reportWon, onTick, isSteward, sendSnap, saveOwned });
}
