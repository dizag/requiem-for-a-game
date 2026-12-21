// src/adapters/net-relay/relay-state.js — one relay net's shared state:
// the options it keeps (never `o` itself), the S record, the slots the
// parts share (R.openRes, R.tickCb …) and the basic sends and notes.
"use strict";
import { t } from "../../lang/index.js";
import { TOP_JUMP } from "./relay-protocol.js";
import { identHook } from "./relay-ident.js";
import { DEFAULTS } from "../../config/numbers.js";

// o -> R, the context every part of createRelayNet reads and fills
export function createRelayState(o) {
  const R = { net: {} };
  const WS = o.WebSocket || globalThis.WebSocket;
  const url = o.url;
  R.warm = o.warm || null;
  function takeWarm() {
    const w = R.warm; R.warm = null;
    if (!w || !w.ws) return null;
    if (w.url === url && w.ws.readyState <= 1) return w;
    try { w.ws.close(); } catch (e) {}
    return null;
  }
  const id = o.id;
  const idh = identHook(o);
  const rulesHex = o.rulesHex;
  const mapId = o.mapId;
  // net §6.0: the plugin ids behind rulesHex, sent with a create (none =
  // the relay's standard set)
  const plugins = o.plugins;
  const wireMax = o.wireMax || 300;
  const tickMs = o.tickMs || 50;
  const isLive = o.isLive || (() => true);
  const onStatus = o.onStatus || null;
  const now = o.now || (() => Date.now());
  const lineKeep = o.lineKeep || DEFAULTS.LINE_KEEP;   // seat states Task 5
  const keepMs = o.keepMs || 2000;       // pac-loop.js: hidden-tab keepalive
  // seat states Task 2: the way back waits backFirst, doubling up to backMax
  // (relay.backFirst / relay.backMax); the timer through a swappable clock
  const backFirst = o.backFirst || DEFAULTS.BACK_FIRST;
  const backMax = o.backMax || DEFAULTS.BACK_MAX;
  const setTimer = o.setTimeout || ((f, ms) => setTimeout(f, ms));
  const clearTimer = o.clearTimeout || ((h) => clearTimeout(h));
  // Task 7: the admin Google token (kept until open() sends it, then dropped)
  // and the names sink. No closure here holds `o` itself, so the caller's
  // options object (and its o.admin) is not kept alive by this net.
  R.adminToken = typeof o.admin === "string" && o.admin ? o.admin : null;
  const isAdmin = R.adminToken !== null;
  const onNames = o.onNames || null;
  R.adminJoin = null;                  // the join to send after the admin ok

  const S = {
    ws: null, ls: null, feed: null, dead: false, msg: "", seat: -1,
    watch: false, hidden: false, room: "", mode: "classic", map: "", N: 0, seed: 0,
    stalled: false, forceH: false, wire: [], drop: false, dropN: 0,
    backTry: 0, backTimer: 0,   // tries since the seat was last back; the one timer
    backDialing: null,          // the dialed socket until its resume goes out
    backWhenShown: false,       // a way back waits for the tab to be shown
    backing: false,             // the pump's lost fall already called comeBack
    lastRx: 0,                  // final review I1: the last message on S.ws (R.now())
    askAt: 0,                   // the first resume still unanswered (0: none)
    dialAt: 0,                  // when the try in flight was dialed
    lineAt: 0, lineMsg: "",     // Task 5: the status line that goes at lineAt
    ownH: new Map(), hIn: new Map(), home: null, owned: false,
    snapRefused: "", refused: "", refusedState: "", refusedArgs: null,
    steward: -1, stewardLive: 0,  // Task 9: {t:"steward"} — the seat that snaps
    carry: [],                  // {id, seat, c, at, hold}: XR waiting for the app
    xcDropped: 0,               // my XC the relay reported dropped
    // X state
    relTop: -1,                 // mirror of the relay's r.top for my seat
    topSure: true,              // relTop is proven equal to the relay's
    topNeed: -1,                // ...once an I/F with hi >= this went out
    backPending: false,         // taker before BACK: the relay's top unknown
    pending: new Map(),         // tick -> [[seat, c], ...] arrival order
    mine: new Map(),            // tick -> my accepted X count
    jump: false, jumpSent: false, acc: 0,
  };
  R.tickCb = null; R.resumeCb = null; R.carryCb = null;
  // the frame link (relay-link.js installs the real ones): the socket only
  R.sendFrame = (str) => { try { S.ws.send(str); return true; } catch (e) { return false; } };
  R.ackTop = () => -1;
  R.xRoomOk = () => true;
  // the rest of the link port, no-ops until installLink (relay-link.js)
  // fills them: a state built alone (tests) behaves as today's socket
  R.countSocket = R.noteSocketRx = R.linkDrain = () => {};
  R.linkReseat = R.linkStart = R.linkClose = () => {};
  R.isRtcSignal = () => false;
  R.onRtcSignal = () => {};
  R.udp = o.udp === true;
  R.RTC = o.RTCPeerConnection || null;
  // Siege Task 19: the relay's word on mazes this identity owns or lost
  // ({t:"home"}, {t:"owned", code}, {t:"lost", code}, {t:"alert", code, n})
  // goes to the app as it is (an owned without code gets this room's)
  const onSignal = o.onSignal || null;
  function signal(m) { if (onSignal) try { onSignal(m); } catch (e) {} }
  // world-map Task 8: {t:"map", here, squares, fog} as the relay pushes it
  // (on an entry, on an owner change); {t:"beyond"} answers net.beyond
  const onMap = o.onMap || null;
  // world-map Task 9 (R14): {t:"transit", code, seat, label} and
  // {t:"transitEnd", code, seat} — a transit through a maze I own;
  // final review: {t:"transitOff", code, seat, tick} — my truceOff landed
  const onTransit = o.onTransit || null;
  R.beyondWait = [];
  // {t:"home"} -> S.home; code = this identity's MY MAZE code now (a new
  // one after a loss, Task 18). World-map Task 6: the home is a square of
  // the world grid — map = its form (a map name), x, y = its cell.
  const homeOf = (m) => ({ seed: m.seed >>> 0, owned: !!m.owned, snap: m.snap,
                           ...(typeof m.code === "string" ? { code: m.code } : {}),
                           ...(typeof m.map === "string" ? { map: m.map } : {}),
                           ...(Number.isInteger(m.x) && Number.isInteger(m.y) ? { x: m.x, y: m.y } : {}) });
  R.openRes = null; R.openRej = null; R.homeWait = [];
  // status lines are lang keys (src/lang/en.js); S.msg holds the text
  function note(key, args) {
    const m = t(key, args);
    S.msg = m; if (onStatus) try { onStatus(m); } catch (e) {}
  }
  function die(key, args) {
    if (S.dead) return;
    S.dead = true; note(key, args);
    const m = S.msg;
    if (R.openRej) { const r = R.openRej; R.openRes = R.openRej = null; r(new Error(m)); }
    const bw = R.beyondWait; R.beyondWait = [];   // world-map Task 8: no answer comes
    for (const b of bw) b.res(null);
  }
  function log(e) {
    const w = S.wire;
    if (w.length >= wireMax) w.splice(0, 60);
    e.n = w.length;
    w.push(e);
  }
  function sendRaw(m) {
    if (!S.ws || S.ws.readyState !== 1) return false;
    try { S.ws.send(JSON.stringify(m)); return true; } catch (e) { return false; }
  }
  // netSend: the one path of the lock; true only when it reached the socket.
  // Every I/F that really left moves the relTop mirror by the relay's rule.
  function netSend(m) {
    if (!S.ws || S.ws.readyState !== 1) return false;
    const hi = m.t === "I" && Array.isArray(m.codes) ? m.tick + m.codes.length - 1 : m.tick;
    if (S.drop) {
      log({ d: "tx-", t: m.t, tk: m.tick, src: m.src, hi: hi });
      S.dropN++; return false;
    }
    log({ d: "tx", t: m.t, tk: m.tick, src: m.src, hi: hi });
    // the frame's way out (relay-link.js: a DataChannel or the socket)
    if (!R.sendFrame(JSON.stringify(m))) return false;
    if ((m.t === "I" || m.t === "F") && Number.isInteger(m.tick) && m.tick >= 0) {
      if (hi > S.relTop && hi <= S.relTop + TOP_JUMP) S.relTop = hi;
      // see onSeatBundle: an I/F that reached the relay with hi >= C+D-1,
      // and that the mirror holds (relTop >= hi), proves relTop == r.top
      if (!S.topSure && hi >= S.topNeed && S.relTop >= hi) S.topSure = true;
    }
    return true;
  }

  function parseCode(code, create) {
    let n = create ? 4 : 2, room = String(code || "").trim().toUpperCase();
    if (!room) room = "LAB";
    const at = room.indexOf("@");
    if (at > 0) {
      n = Math.max(2, Math.min(16, Math.round(+room.slice(at + 1) || (create ? 4 : 2))));
      room = room.slice(0, at);
    }
    return { room: room, n: n };
  }
  function rulesDiffer(m) {
    const room = m.mode || "classic";
    if (room === S.mode) return false;
    refuseSeat("net.diffRules", { room: room, mine: S.mode });
    return true;
  }
  /* live test 2026-12-06: a no to a seat the relay already gave — die, and
     give the seat back ({t:"leave"} + close). A dead page that kept the
     socket held a silent seat: the maze never slept, its owner was refused. */
  function refuseSeat(key, args) {
    die(key, args);
    sendRaw({ t: "leave" });
    try { if (S.ws) S.ws.close(); } catch (e) {}
  }
  function resolveOpen(v) {
    if (R.openRes) { const r = R.openRes; R.openRes = R.openRej = null; r(v); }
  }
  R.telemetry = o.telemetry || null;   // the network log's page options (relay-telemetry.js)
  Object.assign(R, { WS, url, id, idh, rulesHex, mapId, plugins, wireMax, tickMs, isLive, onStatus, now,
                     keepMs, lineKeep, backFirst, backMax, setTimer, clearTimer, isAdmin, onNames, S, onSignal, onMap, onTransit });
  R.takeWarm = takeWarm;
  R.signal = signal;
  R.homeOf = homeOf;
  R.note = note;
  R.die = die;
  R.log = log;
  R.sendRaw = sendRaw;
  R.netSend = netSend;
  R.parseCode = parseCode;
  R.rulesDiffer = rulesDiffer;
  R.refuseSeat = refuseSeat;
  R.resolveOpen = resolveOpen;
  return R;
}
