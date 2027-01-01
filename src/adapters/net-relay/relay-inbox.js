// src/adapters/net-relay/relay-inbox.js — every message the relay sends
// a room's socket, routed by its t (onMessage), and the H compare.
"use strict";
import { t } from "../../lang/index.js";
import { TRANSIT_T, ECON_T } from "./relay-protocol.js";
import { IDENT_END, endsLine } from "../../ports/ident-end.js";

// R: createRelayState's context; adds this part's functions to R
export function installInbox(R) {
  const { S, idh, isAdmin, onNames, onMap, onTransit } = R;
  function onMessage(ws, data) {
    // (an old socket's late message is handled too, as pac-net.js does)
    let m; try { m = JSON.parse(typeof data === "string" ? data : String(data)); } catch (e) { return; }
    if (ws === S.ws) S.lastRx = R.now();   // final review I1: the socket speaks
    // Task 10: a newer tab of this id took over: no reconnect from here
    // (final review I3: told on a socket this net already left — my own
    // stale one, handed over — it is not about this tab)
    // the frame link's signalling (relay-link.js), before anything else
    if (R.isRtcSignal(m.t)) { R.onRtcSignal(ws, m); return; }
    // players-admin T8: "banned" ends it the same way (IDENT_END names the text)
    if (m.t === "ident") { idh.reply(ws, m); if (endsLine(m) && ws === S.ws) R.die(IDENT_END[m.k]); return; }
    const ent = { d: "rx", t: m.t, tk: m.tick, src: m.t === "X" ? m.seat : m.src };
    if (m.t === "I" && Array.isArray(m.codes)) ent.hi = m.tick + m.codes.length - 1;
    R.log(ent);
    if (m.t === "home") {
      S.home = R.homeOf(m);
      if (m.owned) S.owned = true;
      const ws0 = R.homeWait; R.homeWait = [];
      for (const f of ws0) f(S.home);
      R.signal(m);
      return;
    }
    if (S.dead) return;
    // Task 7: the admin login's answer (admin nets only) and the seats' names
    if (m.t === "admin") {
      if (!isAdmin || !R.adminJoin) return;
      const j = R.adminJoin; R.adminJoin = null;
      if (m.ok === true) { R.sendRaw(j); return; }
      return R.refusedBy({ key: "admin.why." + String(m.why || "bad") });
    }
    if (m.t === "names") {
      if (isAdmin && onNames && Array.isArray(m.names)) try { onNames(m.names.slice()); } catch (e) {}
      return;
    }
    if (m.t === "welcome") return R.onWelcome(m);
    // Siege Task 18/19 (spec §7.2): {t:"owned", tick} after my win is this
    // room's; {t:"owned", code} goes to every socket of the new owner, so
    // another code is another maze (the app hears it, this room does not)
    if (m.t === "owned") {
      if (m.code && m.code !== S.room) { R.signal(m); return; }
      S.owned = true;
      R.signal({ ...m, code: S.room });
      return;
    }
    if (m.t === "lost" && m.code === S.room) S.owned = false;
    if (m.t === "alert" || m.t === "lost") { R.signal(m); return; }
    if (m.t === "gateNear") { R.onGateNear(ws, m); return; }   // relay-gates.js
    if (m.t === "map") { if (onMap) try { onMap(m); } catch (e) {} return; }
    if (TRANSIT_T.has(m.t)) { if (onTransit) try { onTransit(m); } catch (e) {} return; }
    if (ECON_T.has(m.t)) { R.signal(m); return; }
    if (m.t === "beyond") {
      const i = R.beyondWait.findIndex((b) => b.side === m.side);
      if (i >= 0) R.beyondWait.splice(i, 1)[0].res(m.to === undefined ? null : m.to);
      return;
    }
    // Task 9 (net §6.6): the steward (the lowest live seat) and the live count
    if (m.t === "steward") {
      S.steward = Number.isInteger(m.seat) ? m.seat : -1;
      S.stewardLive = Number.isInteger(m.live) ? m.live : 0;
      // Task 19 fix round 1 (M1): a watcher of an empty maze stands on its
      // snap — say so, not a silent frozen screen
      if (S.watch && S.stewardLive === 0) R.note("net.asleep");
      return;
    }
    // net §6.5: the seats disagreed on a result; the relay closes the room
    if (m.t === "desync") return R.die("net.desync", { why: t(String(m.key || "")) });
    // net §6.2: a carry request (I am the lowest live seat) / my XC dropped
    if (m.t === "XR") {
      if (S.watch || S.seat < 0) return;
      S.carry.push(R.carryOf(m));
      R.tryCarry();
      return;
    }
    if (m.t === "XC") { if (m.ok === false) S.xcDropped++; return; }
    if (m.t === "snapRefused") { S.snapRefused = String(m.why || ""); return; }
    if (m.t === "refused") return R.refusedBy(m);
    // ruling R1: my resume asked on the socket that already is my seat's
    if (m.t === "seat") return R.onSeatState(m);
    if (m.t === "nick") { R.note("net.nickTaken", { taken: m.taken, use: m.use }); return; }
    if (m.t === "roomGone") return R.die("net.roomGone");
    if (m.t === "full") return R.die("net.full");
    if (m.t === "C") {
      if (m.refused) return R.refusedBy(m);
      if (R.rulesDiffer(m)) return;
      if (m.seat !== undefined) { R.backDone(); return R.onSeatBundle(m); }
      return R.onWatchBundle(m);
    }
    if (m.t === "X") {
      if (!Number.isInteger(m.tick)) return;
      if (m.tick < R.nextTick()) {          // the relay's window forbids this
        return R.die("net.desyncCmd", { tick: m.tick });
      }
      R.addPending(m.tick, m.seat, m.c);
      return;
    }
    if (m.t === "BACK" && m.seat === S.seat && S.seat >= 0) {
      S.relTop = Math.max(S.relTop, (m.from | 0) - 1);   // seedTop(at-1)
      S.backPending = false;
      R.backDone();            // back in: a later drop starts at backFirst
    }
    // net §6.7: the relay cut my seat (my codes were LAG_CUT late): the
    // pump stops, and BACK runs on this same socket (the resume bundle)
    if (m.t === "cut") {
      if (S.watch || S.seat < 0 || !S.ls || S.cut) return;
      S.cut = true;
      S.ls.onMsg(m);
      R.note("net.cut", { seat: S.seat, from: m.from });
      R.comeBack();            // a hidden tab waits to be shown (relay-back.js)
      return;
    }
    if (S.watch && S.feed) {
      if (m.t === "H") { S.hIn.set(m.tick + "," + m.src, m.h); checkH(m.tick, m.src, m.h); return; }
      S.feed.feed(m);
      if (S.feed.desync) R.die("net.desyncWatch", { why: S.feed.desync });
      return;
    }
    if (m.t === "peer") return;
    if (S.ls) {
      S.ls.onMsg(m);
      // owner 2026-12-06: no "seat N is free from tick T" line: it told the player nothing
      if (m.t === "H") checkH(m.tick, m.src, m.h);
    }
  }
  function checkH(tick, src, h) {
    if (S.ownH.has(tick) && S.ownH.get(tick) !== h)
      R.die("net.desyncTick", { tick: tick });
  }
  R.onMessage = onMessage;
  R.checkH = checkH;
}
