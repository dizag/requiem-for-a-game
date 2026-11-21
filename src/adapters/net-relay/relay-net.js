// src/adapters/net-relay/relay-net.js — the Net port over the WebSocket
// relay (net-server.js). B0 T12: the network part of pac-net.js, moved to
// an ESM module that never touches a world. Globals of the page became
// parameters: the socket class (opts.WebSocket), the url, the tab id, the
// rules hash, the "is the round live" test for reconnect (opts.isLive) and
// the status sink (opts.onStatus). The old pac-net.js stays unchanged.
// opts.warm (B0 T15 regression fix): a socket the page opened early,
// {url, ws, open} — open() adopts it once when its url matches and it is
// not closing; when its open event already passed (warm.open), the
// handshake starts right away, otherwise on that event. Exactly once.
//
// What moved unchanged: strict lockstep (lockstep.js), preload on welcome,
// the resume/taker lock set-up (out/outTo/reviveAt from the bundle,
// reviveAt(me, R) or Infinity for a taker, resumeAt(C)), the per-step order
// status -> frame -> retiring/reviveAt -> step -> advance -> batchAfterStep
// -> H every 5 ticks (or after a stall), the H compare both ways, the
// reconnect (2 tries, 600 ms, {t:"resume"} on the new socket), the wire log
// (wireMax, splice 60) and the drop flag.
//
// What the app does now (no core import here — the injection choice):
//  * stepping: onTick(cb(tick, codes, cmds, stage, needHash)) — the app
//    applies stage (seat events [seat, "in"|"out"|"away"|"back"] through
//    w.applySys), then cmds, then stepTick(codes), and returns its
//    wireHash when needHash (net §6.3);
//  * catch-up: open() resolves with the bundle (cmds < C) and the app runs
//    catchup.js replayBundle(world, bundle) before pumping; a resume during
//    play calls onResume(bundle) the same way (no handler = dead).
//
// Commands (R14): {t:"X", tick, c} out; {t:"X", tick, seat, c} in from the
// others; never echoed. sendCmd mirrors the relay's acceptance rule (see
// relTop below) and refuses — returns false, applies nothing — whatever the
// relay would drop. Accepted cmds are delivered locally at the stamped tick.
// Siege Task 8 (net §6.2, named contract change): every seat sends X (the
// owner-only gate, S.ownRoom, is gone). A watcher's sendCmd is the
// commander's {t:"XC", c}: the relay hands it to the lowest live seat as
// {t:"XR", id, seat, c}; that seat's app gets it through onCarry and
// stamps it with sendCmdAs(seat, c, id) — {t:"X", tick, ref:id} out, (seat,
// c) delivered here at that tick, the others get {t:"X", tick, seat, c}
// from the relay. A request the app cannot stamp yet waits (retried every
// pump); the relay accepts its stamp while this socket holds the seat (fix
// round 1, I1) and until its hold runs out (siege answers В7: the XR / the
// bundle's carry says hold ms; the relay drops an id held that long). So I
// stamp a carry only within hold/2 of receiving it (half leaves a round
// trip of margin) and drop it unstamped after that — never a cmd here the
// relay throws away. A carry with no hold waits as before. A socket loss
// or a seat bundle clears the queue — the relay re-hands the id, I come
// back through catch-up.
// Results (net §6.5): sendOutcome(tick, r, h) -> {t:"O", tick, r, h}; the
// relay's {t:"desync", key} (the seats disagreed) kills the net.
// Admin page Task 7: opts.admin (the admin password) makes this net an
// admin watcher. open() sends {t:"admin", pass} first and only after the
// relay's ok the join (with watch, never an id, no home, no start); a
// refusal ({t:"admin", ok:false, why}) dies with refused "admin.why.<why>".
// The password is dropped once sent. {t:"names", names} (the seats' labels,
// admin watchers only) goes to opts.onNames(names). Without opts.admin
// nothing changes.
import { createLock, D } from "./lockstep.js";
import { t } from "../../lang/index.js";
import { createRowFeed, splitBundle } from "./catchup.js";

const X_HORIZON = 40;      // net-server.js: X window (top, top+40]
const X_PER_TICK = 4;      // net-server.js: at most 4 X per seat per tick
const CMD_MAX = 1024;      // net-server.js: bytes of the X message
const TOP_JUMP = 40;       // net-server.js: the frontier moves at most 40
const SNAP_MAX = 65536;    // net-server.js: JSON of snap.data (Task 9)
const PROTO = 1;           // net-server.js: the net protocol version (§6.9)

// containers-login Task 10 (D1): with o.ident() -> the page's {id, key,
// tab}, every socket says {t:"ident", ...} first on open (sent straight,
// never logged: it holds the key); the relay's {t:"ident", k} reply goes to
// o.onIdent(m), and a true return says ident again on that socket. When
// o.waitReply() is true (an account, whose ticket may have expired) the
// socket's next messages wait for the settled answer (fix round 1);
// "elsewhere" drops them. Without o.ident nothing is sent and nothing waits
// (today's way). The logic is src/app/identity/.
function identHook(o) {
  const ident = typeof o.ident === "function" ? o.ident : null;
  const onIdent = typeof o.onIdent === "function" ? o.onIdent : () => false;
  const waitReply = typeof o.waitReply === "function" ? o.waitReply : () => false;
  const held = new Map();                 // socket -> what it sends after ident
  const say = (ws) => {
    try { ws.send(JSON.stringify({ t: "ident", ...ident() })); } catch (e) {}
  };
  // on open: ident first, then rest() — now, or after the answer
  const open = (ws, rest) => {
    if (!ident) { rest(); return; }
    let wait = false;
    try { wait = waitReply() === true; } catch (e) {}
    say(ws);
    if (wait) held.set(ws, rest); else rest();
  };
  const reply = (ws, m) => {
    let again = false;
    try { again = onIdent(m) === true; } catch (e) {}
    if (again && ident) { say(ws); return; }
    const rest = held.get(ws);
    held.delete(ws);
    if (rest && m.k !== "elsewhere") rest();
  };
  return { open, reply };
}
// net-server.js RELAY_ONLY (world-map Task 8): commands only the relay
// stamps — the entrant's portalIn; economy Task 5: the mission's package
// cmds (pkgPlace, pkgDrop, pkgClear, carry) and the shop's kit / give.
// A page never sends one. The same list as server/config/relay-limits.cjs.
export const RELAY_ONLY = new Set(["portalIn", "pkgPlace", "pkgDrop", "pkgClear", "carry", "kit", "give"]);
export const relayOnly = (c) => !!c && typeof c === "object" && RELAY_ONLY.has(c.k);

const enc = new TextEncoder();

/* world-map Task 9 / final review (R14): the owner's transit signals —
   transit (one passes my maze), transitEnd (it left), transitOff (my
   truceOff for it landed in a tick) */
export const TRANSIT_T = new Set(["transit", "transitEnd", "transitOff"]);

/* economy Task 14 (F14): the shop and the owner's fee. The relay's answers
   {t:"shop"} and {t:"fee"} go to the app (a room's onSignal, the lobby
   line's onMsg); economy Task 15: so does the taker's {t:"mission"}
   (the relay sends it to every socket of the taker). ECON_OUT builds
   what the page sends — {t:"shop"}, {t:"buy", item, n}, {t:"fee", code,
   fee} — or null for a bad argument. */
export const ECON_T = new Set(["shop", "fee", "mission"]);
const ECON_OUT = {
  shop: () => ({ t: "shop" }),
  buy: (item, n) => (typeof item === "string" && Number.isSafeInteger(n) && n > 0 ? { t: "buy", item: item, n: n } : null),
  fee: (code, v) => (typeof code === "string" && code && Number.isFinite(v) ? { t: "fee", code: code, fee: v } : null),
};

export function createRelayNet(o) {
  o = o || {};
  const WS = o.WebSocket || globalThis.WebSocket;
  const url = o.url;
  let warm = o.warm || null;
  function takeWarm() {
    const w = warm; warm = null;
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
  const keepMs = o.keepMs || 2000;       // pac-loop.js: hidden-tab keepalive
  // Task 7: the admin password (kept until open() sends it, then dropped)
  // and the names sink. No closure here holds `o` itself, so the caller's
  // options object (and its o.admin) is not kept alive by this net.
  let adminPass = typeof o.admin === "string" && o.admin ? o.admin : null;
  const isAdmin = adminPass !== null;
  const onNames = o.onNames || null;
  let adminJoin = null;                  // the join to send after the admin ok

  const S = {
    ws: null, ls: null, feed: null, dead: false, msg: "", seat: -1,
    watch: false, hidden: false, room: "", mode: "classic", map: "", N: 0, seed: 0,
    stalled: false, forceH: false, wire: [], drop: false, dropN: 0, rc: 0,
    ownH: new Map(), hIn: new Map(), home: null, owned: false,
    snapRefused: "", refused: "",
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
  let tickCb = null, resumeCb = null, carryCb = null;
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
  let beyondWait = [];
  // {t:"home"} -> S.home; code = this identity's MY MAZE code now (a new
  // one after a loss, Task 18). World-map Task 6: the home is a square of
  // the world grid — map = its form (a map name), x, y = its cell.
  const homeOf = (m) => ({ seed: m.seed >>> 0, owned: !!m.owned, snap: m.snap,
                           ...(typeof m.code === "string" ? { code: m.code } : {}),
                           ...(typeof m.map === "string" ? { map: m.map } : {}),
                           ...(Number.isInteger(m.x) && Number.isInteger(m.y) ? { x: m.x, y: m.y } : {}) });
  let openRes = null, openRej = null, homeWait = [];

  // status lines are lang keys (src/lang/en.js); S.msg holds the text
  function note(key, args) {
    const m = t(key, args);
    S.msg = m; if (onStatus) try { onStatus(m); } catch (e) {}
  }
  function die(key, args) {
    if (S.dead) return;
    S.dead = true; note(key, args);
    const m = S.msg;
    if (openRej) { const r = openRej; openRes = openRej = null; r(new Error(m)); }
    const bw = beyondWait; beyondWait = [];   // world-map Task 8: no answer comes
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
    try { S.ws.send(JSON.stringify(m)); } catch (e) { return false; }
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
    die("net.diffRules", { room: room, mine: S.mode });
    return true;
  }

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

  function onWelcome(m) {
    if (S.map.toLowerCase() !== String(m.map || "").toLowerCase()) {
      die("net.diffMap", { room: m.map || "generator", mine: S.map || "generator" });
      return;
    }
    if (rulesDiffer(m)) return;
    if (m.owned) S.owned = true;
    S.N = m.N; S.seed = m.seed >>> 0; S.seat = m.role;
    S.relTop = -1; S.backPending = false; S.pending = new Map(); S.mine = new Map();
    // world-map Task 8 (R3): the relay's tick-0 cmds (an entrant's portalIn)
    for (const e of (Array.isArray(m.cmds) ? m.cmds : []))
      if (Array.isArray(e) && Number.isInteger(e[0])) addPending(e[0], e[1], e[2]);
    S.topSure = true;            // a fresh room: the relay's top starts at -1
    S.ls = createLock({ me: m.role, N: m.N, send: netSend });
    S.ls.preload();
    note("net.playing", { role: m.role, n: m.N, seed: S.seed });
    // the room is the authority on its rules (pac-net.js netRoomRules): its
    // worldOpts and plugin ids come back as the relay stored them (§6.8)
    const res = { seat: m.role, N: m.N, seed: S.seed, mode: m.mode || undefined,
                  worldOpts: m.worldOpts, plugins: m.plugins };
    if (S.mode === "conquest" && S.home && S.home.owned && S.home.snap){
      res.base = S.home.snap.data; res.snap = S.home.snap;      // T16: the page checks its hash
      // Fix round 1 (I1, net §6.8): the snap holds my exit — my hero comes
      // in at tick 0, the "in" seat event the wake uses (the relay's
      // timeline for my seat is the hole [0, 0), so catch-up agrees)
      S.ls.reviveAt.set(m.role, 0);
    }
    resolveOpen(res);
  }
  function resolveOpen(v) {
    if (openRes) { const r = openRes; openRes = openRej = null; r(v); }
  }
  // a {t:"C"} bundle with `seat`: resume or taker (pac-net.js:262-349, the
  // lock half; the world half is replayBundle in the app)
  function onSeatBundle(m) {
    if (m.mapId && mapId && mapId !== m.mapId) {
      die("net.resumeMap", { room: m.mapId, mine: mapId });
      return;
    }
    const sb = splitBundle(m);
    const first = !!openRes;
    S.carry = [];             // I1: a reseat starts with no carry
    S.N = m.N; S.seed = m.seed >>> 0; S.seat = m.seat;
    const R = (m.resumeAt != null) ? m.resumeAt : m.C;
    const ls = createLock({ me: m.seat, N: m.N, send: netSend, startTick: m.C });
    for (const pr of (m.out || [])) {
      if (pr[0] === m.seat) continue;
      ls.out.set(pr[0], pr[1]);
      ls.retiring.set(pr[0], pr[1]);
      if (pr.length > 2 && pr[2] != null) {
        ls.outTo.set(pr[0], pr[2]);
        if (pr[2] > m.C) ls.reviveAt.set(pr[0], pr[2]);
      } else {
        ls.outTo.delete(pr[0]);
        ls.reviveAt.delete(pr[0]);
      }
    }
    // Task 9: a wake bundle (fresh) brings my hero in at C itself
    if (R > m.C || (m.fresh && R === m.C)) ls.reviveAt.set(m.seat, R);
    else if (m.backPending) ls.reviveAt.set(m.seat, Infinity);
    // net §6.7: my own return's kind (back after away, in after out)
    if (m.resumeKind) ls.revKind.set(m.seat, m.resumeKind);
    // the bundle's line from C on: its kinds come first at their tick
    S.tlAt = new Map();
    for (const e of (m.tl || [])) {
      if (!e || e.length < 3 || e[1] < m.C || e[0] === m.seat) continue;
      let a = S.tlAt.get(e[1]);
      if (!a) S.tlAt.set(e[1], (a = []));
      a.push([e[0], typeof e[2] === "string" ? e[2] : (e[2] ? "in" : "out")]);
    }
    S.cut = false;
    // The relay seeds my frontier with max(C-1, backAt-1) and only raises
    // it (seedTop), so its top is max(T_old, C-1, R-1), where T_old is the
    // seat's previous holder's top — unknown here. INVARIANT relied on:
    // T_old <= C-1+D (the previous holder never sent past its own
    // execTick-1+D, and C-1 >= that execTick-1 for the bundle to cover it).
    // So the first I/F that reaches the relay with hi >= C+D-1 and is held
    // by the mirror makes relTop == r.top; until then (preload dropped or
    // the socket not open) sendCmd refuses (topSure). A taker's backAt
    // comes with BACK, so X also waits for BACK (backPending).
    S.backPending = !!m.backPending;
    S.relTop = Math.max(S.relTop, m.C - 1, R - 1);
    S.topSure = false;
    S.topNeed = m.C + D - 1;
    // Task 9 (net §6.8): a wake bundle starts a fresh archive — the relay's
    // top for my seat is exactly C - 1 (no previous holder)
    if (m.fresh) { S.relTop = m.C - 1; S.topSure = true; }
    takeLater(sb.later);
    S.ls = ls; S.feed = null; S.watch = false;
    S.ownH = new Map(); S.hIn = new Map(); S.stalled = false;
    // Fix round 1 (net §6.4.5): a wake bundle carries the empty maze's
    // queued XC; they are stamped now, at C (relTop = C - 1), before the
    // preload I below covers C — so they run at the first tick, before
    // its step, on every machine
    if (m.fresh && Array.isArray(m.carry)) {
      for (const q of m.carry)
        if (q && q.c !== undefined) S.carry.push(carryOf(q));
      tryCarry();
    }
    ls.resumeAt(m.C);
    note("net.back", { seat: m.seat, c: m.C });
    const res = { seat: m.seat, N: m.N, seed: S.seed, bundle: sb.bundle };
    if (first) { resolveOpen(res); return; }
    if (!resumeCb) { die("net.resumeNoHandler"); return; }
    try { resumeCb(sb.bundle); }
    catch (err) { die("net.resumeBroken", { err: err.message }); }
  }
  // a {t:"C"} without `seat`: watcher (createWatcher's feed, without world)
  function onWatchBundle(m) {
    const sb = splitBundle(m);
    S.N = m.N; S.seed = m.seed >>> 0; S.seat = -1; S.watch = true; S.ls = null;
    S.feed = createRowFeed({ N: m.N, start: m.C, out: m.out, tl: m.tl });
    takeLater(sb.later);
    note("net.watcher", { c: m.C });
    const first = !!openRes;
    if (first) { resolveOpen({ seat: -1, N: m.N, seed: S.seed, bundle: sb.bundle }); return; }
    // Task 9: an empty maze woke under me — the world restarts from its snap
    if (!resumeCb) { die("net.resumeNoHandler"); return; }
    try { resumeCb(sb.bundle); }
    catch (err) { die("net.resumeBroken", { err: err.message }); }
  }

  // a relay refusal ({t:"refused"} or {t:"C", refused:true}) names a key
  function refusedBy(m) {
    S.refused = String(m.key || "");
    return die("net.refused", { why: t(S.refused, m.args) });
  }

  function onMessage(ws, data) {
    // (an old socket's late message is handled too, as pac-net.js does)
    let m; try { m = JSON.parse(typeof data === "string" ? data : String(data)); } catch (e) { return; }
    // Task 10: a newer tab of this id took over: no reconnect from here
    if (m.t === "ident") { idh.reply(ws, m); if (m.k === "elsewhere") die("net.elsewhere"); return; }
    const ent = { d: "rx", t: m.t, tk: m.tick, src: m.t === "X" ? m.seat : m.src };
    if (m.t === "I" && Array.isArray(m.codes)) ent.hi = m.tick + m.codes.length - 1;
    log(ent);
    if (m.t === "home") {
      S.home = homeOf(m);
      if (m.owned) S.owned = true;
      const ws0 = homeWait; homeWait = [];
      for (const f of ws0) f(S.home);
      signal(m);
      return;
    }
    if (S.dead) return;
    // Task 7: the admin login's answer (admin nets only) and the seats' names
    if (m.t === "admin") {
      if (!isAdmin || !adminJoin) return;
      const j = adminJoin; adminJoin = null;
      if (m.ok === true) { sendRaw(j); return; }
      return refusedBy({ key: "admin.why." + String(m.why || "bad") });
    }
    if (m.t === "names") {
      if (isAdmin && onNames && Array.isArray(m.names)) try { onNames(m.names.slice()); } catch (e) {}
      return;
    }
    if (m.t === "welcome") return onWelcome(m);
    // Siege Task 18/19 (spec §7.2): {t:"owned", tick} after my win is this
    // room's; {t:"owned", code} goes to every socket of the new owner, so
    // another code is another maze (the app hears it, this room does not)
    if (m.t === "owned") {
      if (m.code && m.code !== S.room) { signal(m); return; }
      S.owned = true;
      signal({ ...m, code: S.room });
      return;
    }
    if (m.t === "lost" && m.code === S.room) S.owned = false;
    if (m.t === "alert" || m.t === "lost") { signal(m); return; }
    if (m.t === "map") { if (onMap) try { onMap(m); } catch (e) {} return; }
    if (TRANSIT_T.has(m.t)) { if (onTransit) try { onTransit(m); } catch (e) {} return; }
    if (ECON_T.has(m.t)) { signal(m); return; }
    if (m.t === "beyond") {
      const i = beyondWait.findIndex((b) => b.side === m.side);
      if (i >= 0) beyondWait.splice(i, 1)[0].res(m.to === undefined ? null : m.to);
      return;
    }
    // Task 9 (net §6.6): the steward (the lowest live seat) and the live count
    if (m.t === "steward") {
      S.steward = Number.isInteger(m.seat) ? m.seat : -1;
      S.stewardLive = Number.isInteger(m.live) ? m.live : 0;
      // Task 19 fix round 1 (M1): a watcher of an empty maze stands on its
      // snap — say so, not a silent frozen screen
      if (S.watch && S.stewardLive === 0) note("net.asleep");
      return;
    }
    // net §6.5: the seats disagreed on a result; the relay closes the room
    if (m.t === "desync") return die("net.desync", { why: t(String(m.key || "")) });
    // net §6.2: a carry request (I am the lowest live seat) / my XC dropped
    if (m.t === "XR") {
      if (S.watch || S.seat < 0) return;
      S.carry.push(carryOf(m));
      tryCarry();
      return;
    }
    if (m.t === "XC") { if (m.ok === false) S.xcDropped++; return; }
    if (m.t === "snapRefused") { S.snapRefused = String(m.why || ""); return; }
    if (m.t === "refused") return refusedBy(m);
    if (m.t === "nick") { note("net.nickTaken", { taken: m.taken, use: m.use }); return; }
    if (m.t === "roomGone") return die("net.roomGone");
    if (m.t === "full") return die("net.full");
    if (m.t === "C") {
      if (m.refused) return refusedBy(m);
      if (rulesDiffer(m)) return;
      if (m.seat !== undefined) return onSeatBundle(m);
      return onWatchBundle(m);
    }
    if (m.t === "X") {
      if (!Number.isInteger(m.tick)) return;
      if (m.tick < nextTick()) {          // the relay's window forbids this
        return die("net.desyncCmd", { tick: m.tick });
      }
      addPending(m.tick, m.seat, m.c);
      return;
    }
    if (m.t === "BACK" && m.seat === S.seat && S.seat >= 0) {
      S.relTop = Math.max(S.relTop, (m.from | 0) - 1);   // seedTop(at-1)
      S.backPending = false;
    }
    // net §6.7: the relay cut my seat (my codes were LAG_CUT late): the
    // pump stops, and BACK runs on this same socket (the resume bundle)
    if (m.t === "cut") {
      if (S.watch || S.seat < 0 || !S.ls || S.cut) return;
      S.cut = true;
      S.ls.onMsg(m);
      note("net.cut", { seat: S.seat, from: m.from });
      sendRaw({ t: "resume", room: S.room, seat: S.seat, id: id,
                ...(rulesHex ? { rules: rulesHex } : {}) });
      return;
    }
    if (S.watch && S.feed) {
      if (m.t === "H") { S.hIn.set(m.tick + "," + m.src, m.h); checkH(m.tick, m.src, m.h); return; }
      S.feed.feed(m);
      if (S.feed.desync) die("net.desyncWatch", { why: S.feed.desync });
      return;
    }
    if (m.t === "peer") return;
    if (S.ls) {
      S.ls.onMsg(m);
      if (m.t === "V") note("net.seatFree", { seat: m.seat, from: m.from });
      if (m.t === "H") checkH(m.tick, m.src, m.h);
    }
  }
  function checkH(tick, src, h) {
    if (S.ownH.has(tick) && S.ownH.get(tick) !== h)
      die("net.desyncTick", { tick: tick });
  }

  function attach(ws, onOpen) {
    ws.onopen = onOpen;
    ws.onmessage = (e) => onMessage(ws, e.data);
    ws.onerror = () => note("net.connRefused", { url: url });
    ws.onclose = () => onClose(ws);
  }
  function onClose(ws) {
    if (S.ws !== ws) return;
    if (S.dead) return;
    S.carry = [];             // I1: the relay re-hands what I held
    if (!S.watch && S.seat >= 0 && S.ls && isLive() && S.rc < 2) {
      S.rc++;
      note("net.dropped", { n: S.rc, seat: S.seat });
      setTimeout(() => {
        if (S.dead || S.ws !== ws || !isLive()) return;
        let w2 = null;
        try { w2 = new WS(url); } catch (e) { w2 = null; }
        if (!w2) { die("net.noConn"); return; }
        S.ws = w2;
        attach(w2, () => {
          if (S.dead || S.ws !== w2) return;
          idh.open(w2, () => {
            if (!S.dead && S.ws === w2)
              sendRaw({ t: "resume", room: S.room, seat: S.seat, id: id,
                        ...(rulesHex ? { rules: rulesHex } : {}) });
          });
        });
      }, 600);
      return;
    }
    die("net.connClosed");
  }

  const net = {};

  net.home = function () {
    return new Promise((res, rej) => {
      if (S.ws && S.ws.readyState === 1) {
        homeWait.push(res);
        sendRaw({ t: "home", id: id });
        return;
      }
      let ws;
      try { ws = new WS(url); } catch (e) { rej(e); return; }
      const to = setTimeout(() => { try { ws.close(); } catch (e) {} rej(new Error("no home answer")); }, 5000);
      ws.onopen = () => idh.open(ws, () => { try { ws.send(JSON.stringify({ t: "home", id: id })); } catch (e) {} });
      ws.onmessage = (e) => {
        let m; try { m = JSON.parse(String(e.data)); } catch (err) { return; }
        if (m.t === "ident") { idh.reply(ws, m); return; }
        if (m.t !== "home") return;
        clearTimeout(to);
        S.home = homeOf(m);
        if (m.owned) S.owned = true;
        signal(m);
        try { ws.close(); } catch (err) {}
        res(S.home);
      };
      ws.onerror = () => { clearTimeout(to); rej(new Error("connection to " + url + " refused")); };
    });
  };

  net.open = function (code, opts) {
    opts = opts || {};
    return new Promise((res, rej) => {
      if (S.ws) { rej(new Error("already open")); return; }
      if (!WS) { rej(new Error("no WebSocket here")); return; }
      openRes = res; openRej = rej;
      const p = parseCode(code, opts.create);
      S.room = p.room;
      S.mode = opts.mode === "conquest" ? "conquest" : "classic";
      S.map = String(opts.map || "");
      const conquest = S.mode === "conquest";
      const w0 = takeWarm();
      let ws;
      try { ws = w0 ? w0.ws : new WS(url); } catch (e) { openRes = openRej = null; rej(e); return; }
      S.ws = ws;
      // Task 10: who I am, before anything else (an account: after the answer)
      const onOpen = () => idh.open(ws, afterIdent);
      const afterIdent = () => {
        // a BACK link (?seat=N, pac-net.js P2 resume): the first message is
        // {t:"resume"} instead of the join — no start, the round runs; the
        // relay answers with the seat bundle or a refusal
        if (opts.resumeSeat != null) {
          note("net.returning", { seat: opts.resumeSeat, room: p.room });
          sendRaw({ t: "resume", room: p.room, seat: opts.resumeSeat, id: id,
                    ...(rulesHex ? { rules: rulesHex } : {}) });
          return;
        }
        // Task 7: an admin watcher logs in first; its join (no id) waits
        // for the relay's ok (onMessage {t:"admin"})
        if (isAdmin) {
          adminJoin = { t: "join", room: p.room, N: p.n, proto: PROTO, watch: true,
                        ...(rulesHex ? { rules: rulesHex } : {}), ...(S.map ? { map: S.map } : {}) };
          sendRaw({ t: "admin", pass: adminPass });
          adminPass = null;
          return;
        }
        if (conquest) sendRaw({ t: "home", id: id });
        // net §6.8/§6.9: a page with rules says its protocol version; its
        // create carries the plugin ids and the world options as envelopes
        sendRaw({ t: opts.create ? "create" : "join", room: p.room, N: p.n,
                  nick: String(opts.nick || "").trim().slice(0, 20) || undefined, id: id,
                  ...(rulesHex ? { proto: PROTO, rules: rulesHex } : {}),
                  ...(rulesHex && opts.create && plugins ? { plugins: plugins } : {}),
                  ...(rulesHex && opts.create ? { worldOpts: opts.worldOpts || {} } : {}),
                  ...(opts.watch ? { watch: true } : {}),
                  ...(conquest && opts.create ? { conquest: true } : {}),
                  ...(opts.via ? { via: opts.via } : {}),     // world-map Task 8
                  ...(S.map ? { map: S.map } : {}) });
        sendRaw({ t: "start" });
        if (S.jump && !S.jumpSent) { S.jumpSent = true; sendRaw({ t: "start", now: 1 }); }
      };
      attach(ws, onOpen);
      // an adopted socket whose open event already passed: start now (once)
      if (w0 && w0.open) onOpen();
    });
  };

  // the human start: {t:"start", now:1}; before the socket is open it is
  // sent right after the join (the start key pressed in "ready")
  net.startNow = function () {
    if (S.dead || S.watch || S.ls || S.jumpSent) return;
    S.jump = true;
    if (S.ws && S.ws.readyState === 1) { S.jumpSent = true; sendRaw({ t: "start", now: 1 }); }
  };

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
    log({ d: "tx", t: "XC" });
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
    log({ d: "tx", t: "X", tk: tick, src: S.seat, ...(body.ref !== undefined ? { ref: body.ref } : {}) });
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
      if (carryStale(q)) { log({ d: "carry-", ref: q.id }); continue; }
      let tk = false;
      if (carryCb) { try { tk = carryCb({ id: q.id, seat: q.seat, c: q.c }); } catch (e) { tk = false; } }
      if (typeof tk !== "number") keep.push(q);
    }
    S.carry = keep;
  }

  /* world-map Task 8: what is past the portal on `side` of my room's
     square -> Promise of null or {code, map, x, y, whose, label, fee?, you?};
     null too when the socket is not open. net.map() asks for my map again
     (it comes to o.onMap). */
  net.beyond = function (side) {
    return new Promise((res) => {
      if (S.dead || !S.ws || S.ws.readyState !== 1) { res(null); return; }
      beyondWait.push({ side: String(side), res: res });
      sendRaw({ t: "beyond", side: String(side) });
    });
  };
  net.map = function () {
    if (S.dead || !S.ws || S.ws.readyState !== 1) return false;
    sendRaw({ t: "map" });
    return true;
  };
  /* world-map Task 9 (R12): the points of my stay in room `code` go to my
     wallet (once per stay; the relay checks I sat there). A transit's fee
     is confirmed in the join's opts.via.fee — the fee net.beyond showed. */
  net.earned = function (code, score) {
    if (S.dead || !S.ws || S.ws.readyState !== 1 || !Number.isSafeInteger(score) || score < 0) return false;
    return sendRaw({ t: "earned", code: String(code), score: score });
  };
  /* world-map Task 9 (R14): an owner's command to the maze `code` it owns,
     from outside that room ({t:"XC", code, c}) — the relay carries it as
     a watcher's XC. -> true when it left. */
  net.ownerCmd = function (code, c) {
    if (S.dead || c === undefined || relayOnly(c)) return false;
    return sendXC({ t: "XC", code: String(code), c: c });
  };
  /* economy Task 14 (F14): the shop's state, a purchase, my maze's fee;
     the answers come to o.onSignal. -> true when it left. */
  const econ = (m) => !S.dead && !!m && sendRaw(m);
  net.shop = function () { return econ(ECON_OUT.shop()); };
  net.buy = function (item, n) { return econ(ECON_OUT.buy(item, n)); };
  net.fee = function (code, v) { return econ(ECON_OUT.fee(code, v)); };
  net.onTick = function (cb) { tickCb = cb; };
  net.onResume = function (cb) { resumeCb = cb; };
  net.onCarry = function (cb) { carryCb = cb; tryCarry(); };

  // net §6.5: a result of my world at tick (w.out) with my wireHash there;
  // seated only (the relay ignores a watcher's)
  net.sendOutcome = function (tick, r, h) {
    if (S.dead || S.watch || S.seat < 0 || !Number.isInteger(tick) || tick < 0 || !r) return false;
    const ok = sendRaw({ t: "O", tick: tick, r: r, h: h >>> 0 });
    if (ok) log({ d: "tx", t: "O", tk: tick, k: r.k });
    return ok;
  };
  // economy Task 5: an agreed report of my world at tick (w.reports) with my
  // wireHash there, as {t:"K", tick, r, h}; seated only. No snap follows
  // (only w.out makes the steward snap)
  net.sendReport = function (tick, r, h) {
    if (S.dead || S.watch || S.seat < 0 || !Number.isInteger(tick) || tick < 0 || !r) return false;
    const ok = sendRaw({ t: "K", tick: tick, r: r, h: h >>> 0 });
    if (ok) log({ d: "tx", t: "K", tk: tick, k: r.k });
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
    const ok = sendRaw({ t: "snap", tick: s.tick, h: s.h >>> 0, data: s.data });
    if (ok) log({ d: "tx", t: "snap", tk: s.tick });
    return ok;
  };
  net.setDrop = function (on) { S.drop = !!on; };

  function hashStep(T, needHash, h) {
    if (!needHash || h === undefined) return;
    S.ownH.set(T, h);
    if (S.ownH.size > 1200) {
      const ks = Array.from(S.ownH.keys());
      for (let i = 0; i < 600; i++) S.ownH.delete(ks[i]);
    }
    if (S.ls) {
      for (let p = 0; p < S.ls.N; p++) {
        if (p === S.ls.me) continue;
        const ph = S.ls.hIn.get(T + "," + p);
        if (ph !== undefined && ph !== h) return die("net.desyncTick", { tick: T });
      }
      if (S.ls.me >= 0) netSend({ t: "H", tick: T, h: h, src: S.ls.me });
    } else {
      for (let p = 0; p < S.N; p++) {
        const ph = S.hIn.get(T + "," + p);
        if (ph !== undefined && ph !== h) return die("net.desyncTick", { tick: T });
      }
    }
  }
  function deliver(T, codes, stage) {
    const cmds = cmdsAt(T);
    const needHash = T % 5 === 4 || S.forceH;
    S.forceH = false;
    let h;
    if (tickCb) h = tickCb(T, codes, cmds, stage, needHash);
    return { needHash: needHash, h: h };
  }

  // deliver up to n ready ticks (the runNet loop without the clock)
  net.pump = function (n) {
    n = n == null ? 8 : n;
    let k = 0;
    tryCarry();
    while (k < n && !S.dead) {
      if (S.feed) {                         // watcher
        const T = S.feed.cursor;
        if (!S.feed.rowReady(T)) break;
        const f = S.feed.frameAt(T), stage = S.feed.stageFor(T);
        S.feed.consume(T);
        const r = deliver(T, f, stage);
        hashStep(T, r.needHash, r.h);
        k++;
        continue;
      }
      const ls = S.ls;
      if (!ls) break;
      if (S.cut) break;                     // net §6.7: cut — BACK is on its way
      const T = ls.execTick;
      const st = ls.status(T);
      if (ls.desync) { die("net.desync", { why: ls.desync }); break; }
      if (st !== "ok") {
        if (st.indexOf("dead") === 0) die("net.connLost", { why: st.slice(5) });
        else {
          S.stalled = true;
          if (ls.held) note("net.oppPaused", { tick: T });
          else note("net.oppWait", { tick: T });
        }
        break;
      }
      if (S.stalled) { S.stalled = false; S.forceH = true; note("net.resuming", { tick: T }); }
      const f = ls.frame(T);
      // net §6.7: the bundle's line first (its kinds), then the live
      // V/BACK kinds of the seats it does not tell at T
      const stage = [];
      const tl = S.tlAt && S.tlAt.get(T);
      if (tl) { for (const e of tl) stage.push([e[0], e[1]]); S.tlAt.delete(T); }
      const told = (s) => !!(tl && tl.some((e) => e[0] === s));
      for (const [seat, tk] of ls.retiring)
        if (tk === T && !told(seat)) stage.push([seat, ls.retKind.get(seat) || "out"]);
      const ex = ls.extra.get(T);
      if (ex) { for (const e of ex) if (!told(e[0])) stage.push([e[0], e[1]]); ls.extra.delete(T); }
      for (const [seat, tk] of ls.reviveAt)
        if (tk === T && !told(seat)) stage.push([seat, ls.revKind.get(seat) || "in"]);
      const r = deliver(T, f, stage);
      if (S.dead) break;
      ls.advance();
      ls.batchAfterStep(T);
      hashStep(T, r.needHash, r.h);
      k++;
    }
    return k;
  };
  // real-time pacing: the runNet clock (acc capped at 4 ticks, <= 8 steps)
  net.advance = function (ms) {
    if (S.dead) return 0;
    S.acc += ms;
    if (S.acc > 4 * tickMs) S.acc = 4 * tickMs;
    const want = Math.min(8, Math.floor(S.acc / tickMs));
    if (want <= 0) return 0;
    const k = net.pump(want);
    if (k < want) S.acc = 0; else S.acc -= k * tickMs;
    return k;
  };

  net.status = function () {
    const ls = S.ls;
    return {
      stalled: S.stalled, paused: !!(ls && ls.paused), held: !!(ls && ls.held),
      lead: ls ? ls.sentThrough - ls.execTick : 0, dropN: S.dropN, wire: S.wire,
      exec: ls ? ls.execTick : -1, acc: S.acc, sent: ls ? ls.sentThrough : -1,
      dead: S.dead, msg: S.msg, tick: nextTick(), seat: S.seat, watch: S.watch,
      relTop: S.relTop, backPending: S.backPending, topSure: S.topSure, cut: !!S.cut,
      desync: (ls && ls.desync) || (S.feed && S.feed.desync) || false,
      snapRefused: S.snapRefused, owned: S.owned, home: S.home, refused: S.refused,
      xcDropped: S.xcDropped, carrying: S.carry.length,
      steward: S.steward, stewardLive: S.stewardLive,
    };
  };

  // A hidden tab (pac-loop.js visibilitychange): the pumps stand still and
  // the peers get a 'p' keepalive every 2 s, so they wait (the common pause
  // lasts up to 60 s) instead of declaring a drop. Back after more than
  // deadMs without our input = the match is over; else 'p' on:0.
  let keepT = 0, hiddenAt = 0;
  function stopKeep() { if (keepT) { clearInterval(keepT); keepT = 0; } }
  net.setHidden = function (on) {
    if (S.dead || !S.ls) { stopKeep(); return; }
    if (on) {
      if (S.hidden) return;
      S.hidden = true; hiddenAt = now();
      netSend({ t: "p", on: 1, src: S.ls.me });
      if (!keepT) keepT = setInterval(() => {
        if (!S.hidden || S.dead || !S.ls) { stopKeep(); return; }
        netSend({ t: "p", on: 1, src: S.ls.me });
      }, keepMs);
      return;
    }
    if (!S.hidden) return;
    S.hidden = false;
    stopKeep();
    S.acc = 0;                       // no burst of the hidden time on return
    const gap = now() - hiddenAt;
    if (gap > S.ls.deadMs) {
      die("net.otherStopped", { s: (gap / 1000).toFixed(0) });
      return;
    }
    netSend({ t: "p", on: 0, src: S.ls.me });
    S.stalled = false;
  };

  // the last n own tick hashes as [tick, hash] (the old probe's hist)
  net.hist = function (n) {
    const a = Array.from(S.ownH.entries());
    return n == null ? a : a.slice(-n);
  };
  // {t:"leave"} only, the socket stays (the old harness's net.leave);
  // siege В4: opts.dead (ms since my hero died) rides along when given
  net.leave = function (opts) {
    const dead = opts && opts.dead;
    return sendRaw(dead == null ? { t: "leave" } : { t: "leave", dead });
  };
  // a drop: the socket closes without a leave (the old NET.ws.close());
  // onClose then tries the resume as for any lost connection
  net.dropSocket = function () {
    const ws = S.ws;
    if (!ws) return false;
    try { ws.close(); } catch (e) { return false; }
    return true;
  };
  net.socketState = function () { return S.ws ? S.ws.readyState : 3; };

  // pac-io.js netExit: the one way out of a room — {t:"leave"} frees the
  // seat at once (a bare close is a drop the relay holds for a resume)
  net.close = function (opts) {
    return new Promise((res) => {
      const ws = S.ws;
      stopKeep();
      if (ws && ws.readyState === 1 && !S.dead) net.leave(opts);
      if (!S.dead) die("net.closed");
      if (!ws || ws.readyState > 1) { res(); return; }
      let done = false;
      const go = () => { if (!done) { done = true; res(); } };
      try { ws.addEventListener ? ws.addEventListener("close", go) : (ws.onclose = go); } catch (e) {}
      setTimeout(go, 1500);
      try { ws.close(); } catch (e) { go(); }
    });
  };

  return net;
}

/**
 * Siege Task 19 (spec §7.2/§7.3): the lobby's line to the relay. A socket
 * that says {t:"home", id} and stays open, so the relay's alert / lost /
 * owned for this identity reach a tab that sits in the lobby (a room's
 * socket gets them too). It reconnects after a drop while not closed.
 * @param {{url:string, id:string, WebSocket?:Function, onMsg:function(Object),
 *          retryMs?:number, ident?:function():Object, onIdent?:function(Object):boolean}} o
 * (containers-login Task 10: ident / onIdent as in createRelayNet)
 * World-map Task 10 (R14): it passes the owner's {t:"transit"} /
 * {t:"transitEnd"} on too, and ownerCmd(code, c) sends the owner's
 * {t:"XC", code, c} on it (GHOSTS ATTACK from the lobby).
 * Economy Task 14 (F14): shop(), buy(item, n) and fee(code, v) as on the
 * room's net; the {t:"shop"} / {t:"fee"} answers go to onMsg. A shop or a
 * fee sent before the socket said home waits for it (the latest of each
 * kind); a buy is never held (false).
 * Economy T14 fix round 1: o.home === false (a socket opened only for the
 * shop / fee) sends no {t:"home"} — the relay would place a home square —
 * until home() asks for it. On a relay without ident (no o.ident) the
 * economy messages carry o.id, the socket's raw id, as {t:"home"} did.
 * @returns {{home:function(), ownerCmd:function(string, Object):boolean,
 *            shop:function():boolean, buy:function(string, number):boolean,
 *            fee:function(string, number):boolean, close:function()}}
 */
function openPresence(o) {
  const WS = o.WebSocket || globalThis.WebSocket;
  const retryMs = o.retryMs == null ? 3000 : o.retryMs;
  const PASS = new Set(["home", "alert", "lost", "owned", ...TRANSIT_T, ...ECON_T]);
  const idh = identHook(o);
  let ws = null, closed = false, timer = 0, ready = false;
  let homeOn = o.home !== false;    // T14 fix round 1: false = no {t:"home"} until home()
  // no ident and no {t:"home"} (that carried the raw id): the id rides along
  const tag = (m) => (m && !homeOn && typeof o.ident !== "function" ? { ...m, id: o.id } : m);
  const held = new Map();           // economy Task 14: kind -> the message to send once ready
  const up = () => !!ws && ws.readyState === 1;
  const put = (m) => { try { ws.send(JSON.stringify(m)); return true; } catch (e) { return false; } };
  const hello = () => { if (up()) put({ t: "home", id: o.id }); };
  // the socket identified: home, then what waited
  const greet = () => {
    ready = true;
    if (homeOn) hello();
    const out = [...held.values()]; held.clear();
    for (const m of out) put(m);
  };
  const say = (m) => (up() && ready ? put(m) : false);
  const hold = (m) => { if (!m) return false; if (say(m)) return true; held.set(m.t, m); return true; };
  function connect() {
    timer = 0;
    if (closed || !WS) return;
    let s;
    try { s = new WS(o.url); } catch (e) { retry(); return; }
    ws = s; ready = false;
    s.onopen = () => idh.open(s, greet);
    s.onmessage = (e) => {
      let m; try { m = JSON.parse(String(e.data)); } catch (err) { return; }
      // Task 10: ident replies; "elsewhere" (a newer tab of this id) ends the retries
      if (m && m.t === "ident") { if (m.k === "elsewhere") closed = true; idh.reply(s, m); return; }
      if (m && PASS.has(m.t)) try { o.onMsg(m); } catch (err) {}
    };
    s.onerror = () => {};
    s.onclose = () => { if (ws === s) { ws = null; ready = false; retry(); } };
  }
  function retry() { if (!closed && !timer && retryMs > 0) timer = setTimeout(connect, retryMs); }
  connect();
  return {
    home: () => { homeOn = true; hello(); },
    ownerCmd(code, c) {
      if (!ws || ws.readyState !== 1 || c === undefined || relayOnly(c)) return false;
      try { ws.send(JSON.stringify({ t: "XC", code: String(code), c: c })); return true; } catch (e) { return false; }
    },
    shop: () => hold(tag(ECON_OUT.shop())),
    buy: (item, n) => { const m = tag(ECON_OUT.buy(item, n)); return !!m && say(m); },
    fee: (code, v) => hold(tag(ECON_OUT.fee(code, v))),
    close() {
      closed = true;
      held.clear();
      if (timer) { clearTimeout(timer); timer = 0; }
      const s = ws; ws = null;
      if (s) try { s.close(); } catch (e) {}
    },
  };
}

export { D, openPresence };
