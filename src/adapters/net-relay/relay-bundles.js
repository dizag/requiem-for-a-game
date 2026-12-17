// src/adapters/net-relay/relay-bundles.js — the relay's welcome and its
// {t:"C"} bundles: a seat's (resume / taker / wake) and a watcher's, and a
// refusal.
"use strict";
import { t } from "../../lang/index.js";
import { createLock, D } from "./lockstep.js";
import { createRowFeed, splitBundle } from "./catchup.js";
import MAPS from "../../config/maps.json" with { type: "json" };

// a map's name without its file ending: the page names the file it loaded
// ("x.txt"), the relay names a square's room by the square's form ("x")
// (owner 2026-12-05: an entry into an empty square died as "another map")
// a stale page's refusals (an open tab after a numbers / version change):
// another room would refuse it too, so the line only says to reload
const STALE = { "refused.rules": "net.refusedStale", "refused.proto": "net.refusedStale" };
const HAS_EXT = new RegExp(MAPS.names.hasExt);
const mapName = (s) => String(s || "").toLowerCase().replace(HAS_EXT, "");

// R: createRelayState's context; adds this part's functions to R
export function installBundles(R) {
  const { S, mapId } = R;
  function onWelcome(m) {
    if (mapName(S.map) !== mapName(m.map)) {
      R.refuseSeat("net.diffMap", { room: m.map || "generator", mine: S.map || "generator" });
      return;
    }
    if (R.rulesDiffer(m)) return;
    if (m.owned) S.owned = true;
    S.N = m.N; S.seed = m.seed >>> 0; S.seat = m.role;
    S.relTop = -1; S.backPending = false; S.pending = new Map(); S.mine = new Map();
    // world-map Task 8 (R3): the relay's tick-0 cmds (an entrant's portalIn)
    for (const e of (Array.isArray(m.cmds) ? m.cmds : []))
      if (Array.isArray(e) && Number.isInteger(e[0])) R.addPending(e[0], e[1], e[2]);
    S.topSure = true;            // a fresh room: the relay's top starts at -1
    S.ls = createLock({ me: m.role, N: m.N, send: R.netSend, now: R.now, ackTop: R.ackTop });
    R.linkReseat(-1);            // the relay's top of my seat starts at -1
    S.ls.preload();
    R.note("net.playing", { role: m.role, n: m.N, seed: S.seed });
    // the room is the authority on its rules (pac-net.js netRoomRules): its
    // worldOpts and plugin ids come back as the relay stored them (§6.8)
    const res = { seat: m.role, N: m.N, seed: S.seed, mode: m.mode || undefined,
                  worldOpts: m.worldOpts, plugins: m.plugins };
    // (my snap is my own maze's base: the relay's welcome says owned only
    // for it, never for an empty square I enter by a portal)
    if (m.owned && S.mode === "conquest" && S.home && S.home.owned && S.home.snap){
      res.base = S.home.snap.data; res.snap = S.home.snap;      // T16: the page checks its hash
      // Fix round 1 (I1, net §6.8): the snap holds my exit — my hero comes
      // in at tick 0, the "in" seat event the wake uses (the relay's
      // timeline for my seat is the hole [0, 0), so catch-up agrees)
      S.ls.reviveAt.set(m.role, 0);
    }
    R.resolveOpen(res);
    R.linkStart();               // a seated page offers its frame channel
  }
  // a {t:"C"} bundle with `seat`: resume or taker (pac-net.js:262-349, the
  // lock half; the world half is replayBundle in the app)
  function onSeatBundle(m) {
    if (m.mapId && mapId && mapId !== m.mapId) {
      R.die("net.resumeMap", { room: m.mapId, mine: mapId });
      return;
    }
    const sb = splitBundle(m);
    const first = !!R.openRes;
    S.carry = [];             // I1: a reseat starts with no carry
    S.N = m.N; S.seed = m.seed >>> 0; S.seat = m.seat;
    const RA = (m.resumeAt != null) ? m.resumeAt : m.C;
    const ls = createLock({ me: m.seat, N: m.N, send: R.netSend, startTick: m.C, now: R.now, ackTop: R.ackTop });
    R.linkReseat(Math.max(m.C - 1, RA - 1));   // the relay's seed of my top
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
    if (RA > m.C || (m.fresh && RA === m.C)) ls.reviveAt.set(m.seat, RA);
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
    S.relTop = Math.max(S.relTop, m.C - 1, RA - 1);
    S.topSure = false;
    S.topNeed = m.C + D - 1;
    // Task 9 (net §6.8): a wake bundle starts a fresh archive — the relay's
    // top for my seat is exactly C - 1 (no previous holder)
    if (m.fresh) { S.relTop = m.C - 1; S.topSure = true; }
    R.takeLater(sb.later);
    S.ls = ls; S.feed = null; S.watch = false;
    S.ownH = new Map(); S.hIn = new Map(); S.stalled = false;
    // Fix round 1 (net §6.4.5): a wake bundle carries the empty maze's
    // queued XC; they are stamped now, at C (relTop = C - 1), before the
    // preload I below covers C — so they run at the first tick, before
    // its step, on every machine
    if (m.fresh && Array.isArray(m.carry)) {
      for (const q of m.carry)
        if (q && q.c !== undefined) S.carry.push(R.carryOf(q));
      R.tryCarry();
    }
    ls.resumeAt(m.C);
    R.linkStart();               // (once per socket; a resume's new socket offers anew)
    R.note("net.back", { seat: m.seat, c: m.C });
    const res = { seat: m.seat, N: m.N, seed: S.seed, bundle: sb.bundle };
    if (first) { R.resolveOpen(res); return; }
    if (!R.resumeCb) { R.die("net.resumeNoHandler"); return; }
    try { R.resumeCb(sb.bundle); }
    catch (err) { R.die("net.resumeBroken", { err: err.message }); }
  }
  // a {t:"C"} without `seat`: watcher (createWatcher's feed, without world)
  function onWatchBundle(m) {
    const sb = splitBundle(m);
    S.N = m.N; S.seed = m.seed >>> 0; S.seat = -1; S.watch = true; S.ls = null;
    R.linkClose("watcher");     // a watcher's frames are the socket's only
    S.feed = createRowFeed({ N: m.N, start: m.C, out: m.out, tl: m.tl });
    R.takeLater(sb.later);
    R.note("net.watcher", { c: m.C });
    const first = !!R.openRes;
    if (first) { R.resolveOpen({ seat: -1, N: m.N, seed: S.seed, bundle: sb.bundle }); return; }
    // Task 9: an empty maze woke under me — the world restarts from its snap
    if (!R.resumeCb) { R.die("net.resumeNoHandler"); return; }
    try { R.resumeCb(sb.bundle); }
    catch (err) { R.die("net.resumeBroken", { err: err.message }); }
  }

  // a relay refusal ({t:"refused"} or {t:"C", refused:true}) names a key
  function refusedBy(m) {
    S.refused = String(m.key || "");
    S.refusedArgs = m.args || null;           // the key's lang args (a portal refusal shown at home)
    S.refusedState = String(m.state || "");   // seat states Task 1: the seat's state
    if (R.stopBack) R.stopBack();   // a refusal ends the way back
    return R.die(Object.hasOwn(STALE, S.refused) ? STALE[S.refused] : "net.refused", { why: t(S.refused, m.args) });
  }
  R.onWelcome = onWelcome;
  R.onSeatBundle = onSeatBundle;
  R.onWatchBundle = onWatchBundle;
  R.refusedBy = refusedBy;
}
