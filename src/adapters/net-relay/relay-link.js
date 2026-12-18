// src/adapters/net-relay/relay-link.js — the frame link of a seated page
// (UDP plan §3-4): which way the lock's frames go (a WebRTC DataChannel
// to the relay when one is open, else the room's WebSocket), the fence
// on what comes in by UDP, the relay's ack and the way back to the
// WebSocket when the channel dies.
//
// The lock does not know any of it: netSend (relay-state.js) hands the
// frame's text to R.sendFrame, the datagrams come in through
// R.onMessage like a socket message. Only seated pages (S.ls, not a
// watcher) offer a channel, and only with o.udp; a relay without UDP
// answers {t:"rtc-off"} and nothing changes.
//
// Fence counts (link-fence.js): both sides count WebSocket messages from
// the moment each started counting; the offer says the page's count
// (n, this offer included) and the answer the relay's, so each side reads
// the other's count as its own count + an offset fixed at that message.
//
// The relay's ack a (link-codec.js): every tick <= a is in the relay's
// archive and a <= the seat's top. With a fresh ack (ACK_FRESH_MS):
//  * the lock widens its batch tail back to a+1 and, when the seat's top
//    may be more than TOP_JUMP behind, sends the range a+1 .. a+TOP_JUMP
//    first (lockstep-stream.js, ls.ackTop);
//  * X waits while relTop - a > X_HORIZON - X_SLACK (relay-cmds.js,
//    R.xRoomOk): the relay accepts an X only up to its top + X_HORIZON,
//    and over UDP the mirror relTop may run ahead of the real top.
// A lock that waits (a stall: it steps no more, so its batch tail goes
// nowhere) while the relay's ack is under what it sent and nothing went
// out for REPAIR_MS sends again from a+1 (TOP_JUMP steps): the stall a
// lost burst of my datagrams made heals without a peer's NACK.
// When the channel dies the frames go back to the WebSocket, and the
// codes from a+1 on are sent again there in TOP_JUMP steps: in order on
// TCP they bring the relay's top to my sentThrough, which is then the
// mirror again (topSure). If they cannot be sent (too old to have), X
// waits for the next seat bundle.
"use strict";
import { wrapFrame, decodeEnv } from "../net-link/link-codec.js";
import { createFence } from "../net-link/link-fence.js";
import { createLinkStats } from "../net-link/link-stats.js";
import { countSends, noteRx, txOf, rxOf } from "../net-link/ws-count.js";
import { createRtcFrameLink, RTC_T } from "../net-link/rtc-frame-link.js";
import { createWsFrameLink } from "../net-link/ws-frame-link.js";
import { selectLink } from "../net-link/link-select.js";
import { TOP_JUMP, X_HORIZON } from "./relay-protocol.js";

export const ACK_FRESH_MS = 5000;   // an older ack no longer steers the lock
export const X_SLACK = 10;          // ticks of margin under X_HORIZON
export const KEEP_MS = 500;         // a bare datagram when nothing went out
export const SILENT_MS = 3000;      // nothing in by UDP that long: back to WS
export const REPAIR_MS = 100;       // quiet that long with my codes unacked: sent again

// R: createRelayState's context; adds this part's functions to R
export function installLink(R) {
  const { S, net, now, setTimer, clearTimer } = R;
  const wsLink = createWsFrameLink(() => S.ws);
  let L = null;          // the channel of the socket S.ws had when it was offered

  // every socket the room uses is counted (relay-socket.js attach)
  R.countSocket = (ws) => countSends(ws);
  R.noteSocketRx = (ws) => noteRx(ws);
  R.linkDrain = (ws) => { if (L && L.ws === ws && L.fence) L.fence.drain(); };

  // the one way out of a frame (netSend): the channel when it is open on
  // this socket and the frame fits a datagram, else the WebSocket
  R.sendFrame = function (str) {
    const l = L && L.ws === S.ws ? selectLink([L.rtc, wsLink]) : wsLink;
    if (l !== wsLink) {
      const d = wrapFrame(++L.q, txOf(L.ws), null, str);
      if (d !== null && l.send(d)) { L.stats.noteTx(); L.sentAt = now(); L.framesOut++; return true; }
      L.q--;
    }
    return wsLink.send(str);
  };

  // the relay's proven frontier of my seat (-1: none fresh; today's batch)
  const live = () => !!(L && L.ws === S.ws && L.rtc.isOpen());
  const fresh = () => !!(L && L.ackAt && now() - L.ackAt < ACK_FRESH_MS);
  R.ackTop = () => (live() && fresh() ? L.ackTop : -1);
  // while frames go by UDP an X waits for a fresh ack that leaves room
  R.xRoomOk = () => !live() || (fresh() && S.relTop - L.ackTop <= X_HORIZON - X_SLACK);
  // a new seat (welcome, seat bundle): the relay's top of it is at least
  // low (-1, or the bundle's max(C-1, backAt-1)); older acks are not about it
  R.linkReseat = function (low) {
    if (!L) return;
    L.ackTop = low; L.ackAt = 0;
    L.fReset = L.seen ? L.seen() : 0;
  };

  // offer a channel (a seated page with udp on, once per socket)
  R.linkStart = function () {
    if (!R.udp || S.watch || S.seat < 0 || !S.ls || S.dead) return;
    const ws = S.ws;
    if (!ws || ws.readyState !== 1) return;
    if (L && L.ws === ws && L.rtc.state() !== "closed") return;
    if (L) drop(L, "new socket");
    const l = { ws, q: 0, sentAt: 0, rxAt: 0, ackTop: -1, ackAt: 0, fReset: 0,
                rxOff: null, seen: null, fence: null, stats: createLinkStats(), beat: 0, used: false, framesOut: 0, framesIn: 0, repairs: 0 };
    l.rtc = createRtcFrameLink({
      RTC: R.RTC, setTimer, clearTimer,
      signal: (m) => {
        if (L !== l || ws.readyState !== 1) return;
        if (m.t === "rtc-offer") m.n = txOf(ws) + 1;   // this offer counted
        try { ws.send(JSON.stringify(m)); } catch (e) {}
      },
      onData: (d) => onDatagram(l, d),
      onState: (s, info) => onState(l, s, info),
    });
    L = l;
    if (!l.rtc.start()) L = null;
  };

  // {t:"rtc-answer", sdp, n} / {t:"rtc-ice"} / {t:"rtc-off"} on the socket
  R.onRtcSignal = function (ws, m) {
    if (!L || L.ws !== ws) return;
    if (m.t === "rtc-answer" && Number.isInteger(m.n) && L.rxOff === null) {
      L.rxOff = m.n - rxOf(ws);          // this answer counted on both sides
      L.seen = () => rxOf(ws) + L.rxOff;
      L.fReset = L.seen();
      L.fence = createFence({ deliver: (env) => onFrameIn(L.ws === ws ? L : null, env), seen: L.seen, now });
    }
    L.rtc.onSignal(m);
  };
  R.isRtcSignal = (t) => RTC_T.has(t);

  function onDatagram(l, d) {
    if (L !== l || !l.fence) return;
    const env = decodeEnv(d);
    if (!env) return;
    l.stats.noteRx(env.q);
    l.rxAt = now();
    // an ack sent after my latest seat started (the fence count says so)
    if (env.a !== undefined && env.f >= l.fReset && env.a > l.ackTop) { l.ackTop = env.a; }
    if (env.a !== undefined && env.f >= l.fReset) l.ackAt = now();
    if (env.m) l.fence.offer(env);
  }
  function onFrameIn(l, env) {
    if (!l || L !== l) return;
    l.framesIn++;
    R.onMessage(l.ws, JSON.stringify(env.m));   // as if the socket said it
  }

  function onState(l, s, info) {
    if (L !== l) return;
    if (s === "open") {
      l.used = true; l.rxAt = now();
      R.log({ d: "link", k: "rtc" });
      beat(l);
      return;
    }
    // closed: a failed start (the WebSocket carried everything) or a death
    const was = info && info.wasOpen;
    drop(l, info && info.why);
    if (was) backToWs();
  }
  function beat(l) {
    l.beat = setTimer(() => {
      l.beat = 0;
      if (L !== l || !l.rtc.isOpen()) return;
      const t = now();
      if (t - l.rxAt > SILENT_MS) { l.rtc.close("silent"); return; }
      repair(l, t);
      if (t - l.sentAt >= KEEP_MS) {
        const d = wrapFrame(++l.q, txOf(l.ws), null, null);
        if (l.rtc.send(d)) { l.stats.noteTx(); l.sentAt = t; } else l.q--;
      }
      beat(l);
    }, REPAIR_MS);
  }
  // my codes the relay has not acked, again by the channel (see the head)
  function repair(l, t) {
    const ls = S.ls;
    if (!ls || !l.framesOut || t - l.sentAt < REPAIR_MS || R.ackTop() < 0) return;
    if (S.watch || S.seat < 0 || S.cut || S.dead || l.ws !== S.ws) return;
    if (l.ackTop >= ls.sentThrough) return;
    l.repairs++;
    ls.resendFrom(l.ackTop + 1, TOP_JUMP);
  }
  function drop(l, why) {
    if (l.beat) { clearTimer(l.beat); l.beat = 0; }
    if (l.fence) l.fence.clear();
    if (l.rtc.state() !== "closed") l.rtc.close(why);
    if (L === l) L = null;
    // the relay drops its end on this word (a page that left the channel)
    if (l.used && l.ws === S.ws && l.ws.readyState === 1)
      try { l.ws.send(JSON.stringify({ t: "rtc-close" })); } catch (e) {}
    if (l.used) R.log({ d: "link", k: "ws", why: why || "" });
    lastStats = l.stats.snapshot();
    lastAck = { ackTop: l.ackTop, framesOut: l.framesOut, framesIn: l.framesIn };
  }
  let lastStats = null, lastAck = null;
  // the channel died with the WebSocket alive: my codes from the last
  // ack on, again on the WebSocket (see the head of this file)
  function backToWs() {
    const ls = S.ls;
    if (!ls || S.watch || S.seat < 0 || S.cut || S.dead) return;
    if (!S.ws || S.ws.readyState !== 1) return;     // the socket's own way back
    if (!lastAck || !lastAck.framesOut) return;    // no frame went by UDP
    // any ack of this seat is a lower bound of its top (reseat resets it)
    const from = lastAck.ackTop + 1;
    if (ls.resendFrom(from, TOP_JUMP)) {
      S.relTop = ls.sentThrough;
      S.topSure = true;
    } else {
      S.topSure = false;
      S.topNeed = Infinity;         // proven again only by a seat bundle
    }
    R.log({ d: "link", k: "resend", from, sure: S.topSure });
  }

  net.link = function () {
    const open = !!(L && L.ws === S.ws && L.rtc.isOpen());
    const st = L ? L.stats.snapshot() : lastStats;
    return { kind: open ? "rtc" : "ws", offered: !!L, ackTop: R.ackTop(),
             held: L && L.fence ? L.fence.held() : 0,
             fenceDropped: L && L.fence ? L.fence.dropped() : 0,
             framesOut: L ? L.framesOut : (lastAck ? lastAck.framesOut : 0),
             framesIn: L ? L.framesIn : (lastAck ? lastAck.framesIn : 0),
             repairs: L ? L.repairs : 0,
             ...(st ? { tx: st.tx, rx: st.rx, lost: st.lost, loss: st.loss } : {}) };
  };
  R.linkClose = function (why) { if (L) drop(L, why || "close"); };
}
