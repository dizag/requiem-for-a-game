// src/adapters/net-relay/relay-api.js — the net's smaller asks: what lies
// past a portal, the map, earnings, the owner's command, the shop and fee,
// the app's handlers, and the outcome / report / snapshot sends.
"use strict";
import { SNAP_MAX, ECON_OUT, relayOnly } from "./relay-protocol.js";

// R: createRelayState's context; adds this part's functions to R
export function installApi(R) {
  const { S, net } = R;
  /* world-map Task 8: what is past the portal on `side` of my room's
     square -> Promise of null or {code, map, x, y, whose, label, fee?, you?};
     null too when the socket is not open. net.map() asks for my map again
     (it comes to o.onMap). */
  net.beyond = function (side) {
    return new Promise((res) => {
      if (S.dead || !S.ws || S.ws.readyState !== 1) { res(null); return; }
      R.beyondWait.push({ side: String(side), res: res });
      R.sendRaw({ t: "beyond", side: String(side) });
    });
  };
  net.map = function () {
    if (S.dead || !S.ws || S.ws.readyState !== 1) return false;
    R.sendRaw({ t: "map" });
    return true;
  };
  /* world-map Task 9 (R12): the points of my stay in room `code` go to my
     wallet (once per stay; the relay checks I sat there). A transit's fee
     is confirmed in the join's opts.via.fee — the fee net.beyond showed. */
  net.earned = function (code, score) {
    if (S.dead || !S.ws || S.ws.readyState !== 1 || !Number.isSafeInteger(score) || score < 0) return false;
    return R.sendRaw({ t: "earned", code: String(code), score: score });
  };
  /* world-map Task 9 (R14): an owner's command to the maze `code` it owns,
     from outside that room ({t:"XC", code, c}) — the relay carries it as
     a watcher's XC. -> true when it left. */
  net.ownerCmd = function (code, c) {
    if (S.dead || c === undefined || relayOnly(c)) return false;
    return R.sendXC({ t: "XC", code: String(code), c: c });
  };
  /* economy Task 14 (F14): the shop's state, a purchase, my maze's fee;
     the answers come to o.onSignal. -> true when it left. */
  const econ = (m) => !S.dead && !!m && R.sendRaw(m);
  net.shop = function () { return econ(ECON_OUT.shop()); };
  net.buy = function (item, n) { return econ(ECON_OUT.buy(item, n)); };
  net.fee = function (code, v) { return econ(ECON_OUT.fee(code, v)); };
  // maze tempo Task 8: my maze's tempo slider — a read (no v) or a set
  net.tempo = function (code, v) { return econ(ECON_OUT.tempo(code, v)); };
  // ghost-command Task 6: my maze's bait (the intent {type, x, y} or {clear:true})
  net.bait = function (code, i) { return econ(ECON_OUT.bait(code, i)); };
  net.onTick = function (cb) { R.tickCb = cb; };
  net.onResume = function (cb) { R.resumeCb = cb; };
  net.onCarry = function (cb) { R.carryCb = cb; R.tryCarry(); };

  // net §6.5: a result of my world at tick (w.out) with my wireHash there;
  // seated only (the relay ignores a watcher's)
  net.sendOutcome = function (tick, r, h) {
    if (S.dead || S.watch || S.seat < 0 || !Number.isInteger(tick) || tick < 0 || !r) return false;
    const ok = R.sendRaw({ t: "O", tick: tick, r: r, h: h >>> 0 });
    if (ok) R.log({ d: "tx", t: "O", tk: tick, k: r.k });
    return ok;
  };
  // economy Task 5: an agreed report of my world at tick (w.reports) with my
  // wireHash there, as {t:"K", tick, r, h}; seated only. No snap follows
  // (only w.out makes the steward snap)
  net.sendReport = function (tick, r, h) {
    if (S.dead || S.watch || S.seat < 0 || !Number.isInteger(tick) || tick < 0 || !r) return false;
    const ok = R.sendRaw({ t: "K", tick: tick, r: r, h: h >>> 0 });
    if (ok) R.log({ d: "tx", t: "K", tk: tick, k: r.k });
    return ok;
  };
  // Task 9 (net §6.6): the steward's snapshot — the world after net tick
  // `tick`, h its wireHash. Seated only; the relay checks it is the steward.
  net.sendSnap = function (s) {
    if (S.dead || S.watch || S.seat < 0 || !s || !Number.isInteger(s.tick) || s.tick < 0 ||
        typeof s.h !== "number" || s.data === null || typeof s.data !== "object") return false;
    let j; try { j = JSON.stringify(s.data); } catch (e) { return false; }
    if (j.length > SNAP_MAX) return false;
    S.snapRefused = "";
    const ok = R.sendRaw({ t: "snap", tick: s.tick, h: s.h >>> 0, data: s.data });
    if (ok) R.log({ d: "tx", t: "snap", tk: s.tick });
    return ok;
  };
  net.setDrop = function (on) { S.drop = !!on; };

}
