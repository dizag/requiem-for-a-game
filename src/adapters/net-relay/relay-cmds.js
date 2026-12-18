// src/adapters/net-relay/relay-cmds.js — commands (R14, net §6.2): the
// pending list by tick, my X stamps (sendCmd, sendCmdAs), the watcher's XC
// and the carry requests the relay hands me.
"use strict";
import { X_HORIZON, X_PER_TICK, CMD_MAX, enc, relayOnly } from "./relay-protocol.js";

// R: createRelayState's context; adds this part's functions to R
export function installCmds(R) {
  const { S, net, rulesHex, now } = R;
  function addPending(tick, seat, c) {
    let a = S.pending.get(tick);
    if (!a) S.pending.set(tick, (a = []));
    a.push([seat, c]);
  }
  // the bundle's cmds at ticks >= C become the pending list (replacing
  // whatever this adapter held: a resume re-reads the relay's archive, so
  // an X lost in a dying socket is not applied here either)
  function takeLater(later) {
    S.pending = new Map(); S.mine = new Map();
    for (const e of later) {
      addPending(e[0], e[1], e[2]);
      // the relay's per-tick cap counts the sending seat (e[3] = a carrier)
      if ((e.length > 3 ? e[3] : e[1]) === S.seat) S.mine.set(e[0], (S.mine.get(e[0]) || 0) + 1);
    }
  }
  function cmdsAt(T) {
    const a = S.pending.get(T);
    S.pending.delete(T); S.mine.delete(T);
    if (!a) return [];
    return a.map((e, i) => [e[0], e[1], i])
            .sort((x, y) => x[0] - y[0] || x[2] - y[2]).map((e) => [e[0], e[1]]);
  }
  function nextTick() { return S.ls ? S.ls.execTick : (S.feed ? S.feed.cursor : 0); }
  net.sendCode = function (code) {
    if (S.dead || S.watch || !S.ls) return false;
    return S.ls.press(code);
  };

  // -> the stamped tick, or false. Refused (never sent, never applied):
  // dead, no seat/lock, no rules (the relay keeps no X archive), a taker before BACK or a seat bundle before an I/F with hi >= C+D-1
  // reached the relay (the relay's frontier is unknown), c undefined,
  // a tick the window forbids (<= relTop or > relTop+40, or already run),
  // a 5th cmd for this tick, > CMD_MAX bytes, or a socket that did not take
  // it. The X goes out BEFORE the I that covers relTop+1 (that I is the
  // next batchAfterStep), so every peer holds it when it runs that tick.
  // A watcher (the commander, net §6.2): {t:"XC", c} -> true when it left;
  // nothing is applied here — the carried X comes back from the relay as
  // {t:"X", tick, seat, c} at the tick the carrier stamped.
  net.sendCmd = function (c) {
    if (S.dead || !rulesHex || c === undefined || relayOnly(c)) return false;
    if (S.watch) return sendXC({ t: "XC", c: c });
    return stamp(S.seat, c, { c: c });
  };
  // the one XC path (a watcher's sendCmd, an owner's ownerCmd): the size
  // and the socket are checked here as the relay checks them
  function sendXC(m) {
    let txt;
    try { txt = JSON.stringify(m); } catch (e) { return false; }
    if (enc.encode(txt).length > CMD_MAX) return false;
    if (!S.ws || S.ws.readyState !== 1 || S.drop) return false;
    try { S.ws.send(txt); } catch (e) { return false; }
    R.log({ d: "tx", t: "XC" });
    return true;
  }
  // net §6.2: the carrier stamps the commander's request ref for seat
  net.sendCmdAs = function (seat, c, ref) {
    if (S.dead || S.watch || !rulesHex || ref === undefined || c === undefined) return false;
    return stamp(seat, c, { ref: ref });
  };
  // the one X path: the window, the per-tick cap and the size are checked
  // here exactly as the relay checks them; (seat, c) is delivered here at
  // the stamped tick
  function stamp(seat, c, body) {
    if (!S.ls || S.seat < 0 || relayOnly(c)) return false;
    if (S.backPending || !S.topSure) return false;
    // frames by UDP: the mirror may run ahead of the relay's top; the
    // relay's ack must leave the X window room (relay-link.js)
    if (!R.xRoomOk()) return false;
    const tick = S.relTop + 1;
    if (tick < S.ls.execTick) return false;
    if (!(tick > S.relTop && tick <= S.relTop + X_HORIZON)) return false;
    if ((S.mine.get(tick) || 0) >= X_PER_TICK) return false;
    const m = { t: "X", tick: tick, ...body };
    let txt;
    try { txt = JSON.stringify(m); } catch (e) { return false; }
    if (enc.encode(txt).length > CMD_MAX) return false;
    if (!S.ws || S.ws.readyState !== 1 || S.drop) return false;
    try { S.ws.send(txt); } catch (e) { return false; }
    R.log({ d: "tx", t: "X", tk: tick, src: S.seat, ...(body.ref !== undefined ? { ref: body.ref } : {}) });
    S.mine.set(tick, (S.mine.get(tick) || 0) + 1);
    addPending(tick, seat, c);
    return tick;
  }
  // a carry request as received: when it came and the relay's hold (ms; 0 =
  // none given, it waits as before)
  function carryOf(m) {
    const hold = Number.isFinite(m.hold) && m.hold > 0 ? m.hold : 0;
    return { id: m.id, seat: m.seat, c: m.c, at: now(), hold: hold };
  }
  // siege answers В7: past half its hold the relay may already have dropped
  // the id — stamping it would run the cmd here only
  const carryStale = (q) => q.hold > 0 && now() - q.at > q.hold / 2;
  // hand the waiting carry requests to the app. Fix round 1 (I1): the
  // carrier does not expire a carry on XC_TTL — the relay judges that on
  // its own clock and accepts my stamp of a held id. Siege answers В7: a
  // carry past half its hold is dropped here unstamped (see carryStale).
  // The queue is cleared on a socket loss and on a seat bundle (the relay
  // re-hands the id to the next live seat; I come back through catch-up)
  function tryCarry() {
    if (!S.carry.length) return;
    const keep = [];
    for (const q of S.carry) {
      if (S.dead) continue;
      if (carryStale(q)) { R.log({ d: "carry-", ref: q.id }); continue; }
      let tk = false;
      if (R.carryCb) { try { tk = R.carryCb({ id: q.id, seat: q.seat, c: q.c }); } catch (e) { tk = false; } }
      if (typeof tk !== "number") keep.push(q);
    }
    S.carry = keep;
  }
  R.addPending = addPending;
  R.takeLater = takeLater;
  R.cmdsAt = cmdsAt;
  R.nextTick = nextTick;
  R.sendXC = sendXC;
  R.stamp = stamp;
  R.carryOf = carryOf;
  R.tryCarry = tryCarry;
}
