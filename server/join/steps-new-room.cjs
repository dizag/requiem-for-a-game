// steps-new-room.cjs — the step of the join/create chain (steps.cjs) that
// makes the room when the code has none: the nick's old room closes, then
// the room (classic, new core, cold square, conquest / owned / open maze).
// newRoom gets only the deps NEEDS names (JoinFlow builds them once):
//   registry, roomSleep, records, siegeSeats, maxN, hotDefault, randomSeed,
//   clock, proto, vacancy, homes, cooldowns, timeline, conquests, seats
// (15 of the chain's 34: making a room touches that much; the helpers
// shapeOf and conquestRoom take the same object)
"use strict";
const { upgradeSnap } = require("../world/snap-upgrade.cjs");
const { MY_ROOM_GHOSTS } = require("../../src/config/relay-numbers.cjs");

// the seats, hot or not, and the kind of an owned / open maze
function shapeOf(ctx, f) {
  const { ws, m, conquest } = ctx;
  // Броя играчи го КАЗВА първият, който отваря картата (код "ЛАБ@4"
  // или --n=4). По-рано беше резба 2..4 — трима+ клиенти нямаха шанс.
  // Siege Task 12: MY MAZE of a new-core page whose owner has a snap
  // = an owned maze with SIEGE_SEATS seats (the base below)
  // (siege Task 18, the task 12 ruling: with no snap too — the clean
  // owned maze of the seed, made by worldOpts owned below)
  const ownBase = conquest && ctx.mRules !== undefined && f.records.ownedBy(ws.cid);
  const sieged = !!(ownBase && ownBase.rules);
  /* World-map Task 7 (R4): a room on a square code is open — the
     owner's starter, or a cold square anyone enters — with
     SIEGE_SEATS seats, the ghosts pinned to the 1-seat count */
  const openSq = !sieged && ctx.mRules !== undefined && !!ctx.sqc &&
                 (ctx.coldSq || (conquest && ctx.sqc.owner === ws.cid));
  /* MY ROOM (owner 2026-11-28): an open conquest maze off the world map —
     corner towers, SIEGE_SEATS seats, nobody's until won */
  const openRoom = !sieged && !openSq && !conquest && !ctx.coldSq && ctx.isCreate &&
                   ctx.mRules !== undefined && m.open === true;
  const nSeat = (sieged || openSq || openRoom) ? f.siegeSeats : conquest ? 1 :
                Math.max(2, Math.min(f.maxN || 9999, Math.round(Number(m.N) || 2)));
  // HOT по подразбиране (v9): местата на картата НЕ се свиват до
  // дошлите — непостъпилите са обявени дупки от тик 0 и се поемат
  // и насред рунда. PAC_HOT=0 връща старото поведение за регресиите.
  // (an owned maze is always hot: its free seats are holes from 0)
  // (hotDefault reads PAC_HOT now, in net-server.js, as before)
  const hotOn = (sieged || openSq || openRoom) ? true : (m.hot != null) ? !!m.hot : f.hotDefault();
  return { sieged, openSq, openRoom, nSeat, hotOn };
}

// the conquest maze: one seat (or the owned maze's), the creator's square
function conquestRoom(ctx, f, r, sieged, openSq) {
  const { ws, m } = ctx;
  // Едно място, лабиринтът от началното семе на създателя, режимът
  // и coolTicks пътуват със стаята (welcome, bundle, mapOptsOf).
  // Невалиден coolTicks (не положително цяло) се ПРЕНЕБРЕГВА:
  // ядрото взима своя COOLDOWN_TICKS, всички страни — същото.
  r.kind = "conquest";
  r.mode = "conquest";
  r.creator = ws.cid;
  r.ownerSeat = 0;   // net §6.3а: the maze's one seat is its owner's
  // world-map Task 6: the room is on the creator's home square
  const hs = openSq ? ctx.sqc : f.homes.placeHome(ws.cid);
  f.vacancy.markRoom(r, hs);
  r.seed = hs.seed;
  if (!r.rules && Number.isInteger(m.coolTicks) && m.coolTicks > 0)
    r.coolTicks = f.cooldowns.coolTicksOf(m.coolTicks);
  // I1: табът вече притежава лабиринта си — новата стая е завладяна
  // от самото начало (не опит 1 без собственик)
  const own = f.records.ownedBy(ws.cid);
  if (!own) return;
  r.owner = ws.cid;
  r.ownedAt = own.ownedAt;
  r.ownedHash = own.ownedHash;
  f.timeline.pushLog(r, { q: ++r.seq, t: "OWNED", tick: own.ownedAt });
  // B0 T11: снимката на лабиринта е началото на новия свят
  // (само за новото ядро: старото не я чете)
  /* Siege Task 12: the owned world keeps the ghost count of
     the conquest (the 1-seat world of these rules and seed),
     whatever its seats: it travels in worldOpts, so the page
     and every catch-up build the same world. */
  if (sieged) {
    r.sieged = true;
    f.conquests.pinGhosts(r);
    /* Siege Task 18: no snap yet (it never reached the relay) =
       the clean owned maze of the seed, built so by worldOpts */
    if (!own.snap) r.worldOpts.owned = true;
  }
  if (own.snap && r.rules) {
    // economy T16: an older code's snap, upgraded to the room's set
    r.base = upgradeSnap(own.snap.data, r.pluginSet);
    // final review I1: a saved base — its heroes may hold kit / a package,
    // so the relay's kit and carry stamps read it (seat-marks.cjs). Not
    // r.baseAt: that names a wake's base for the catch-up (no rebase).
    r.savedBase = true;
    f.timeline.pushLog(r, { q: ++r.seq, t: "BASE", tick: own.snap.tick,
                            hash: own.snap.hash });
    /* Fix round 1 (I1, net §6.8): the close snap holds the
       owner's exit, so its hero is out in the base. MY MAZE
       brings it in at tick 0 the way the wake brings its
       entrant in: a hole [0, 0) that closes at once = "out"
       then "in" at tick 0 in every catch-up; the owner's page
       stages the same "in" at tick 0 (relay-net onWelcome). */
    r.vac.set(r.ownerSeat, [[0, 0]]);
  }
}

const newRoom = {
  name: "newRoom", kind: "act",
  run(ctx, f) {
    if (ctx.r) return null;
    const { ws, m, code, nick0, conquest } = ctx;
    // Една стая на играч (Adit): новата стая на НОСИТЕЛЯ замества
    // старата му — старата се закрива (ws-овете ѝ чуват "roomGone").
    // При join към ЧУЖДА стая той е гост — не пипаме неговата собствена.
    // MY MAZE стои ВЪН от правилото „една стая на играч“ в двете
    // посоки (final review I1): частната стая не закрива класическата
    // стая на същия CID (там може да седят приятели), и обратно.
    const who = (conquest || ctx.coldSq) ? "" : (ws.cid || ctx.nk || "").toLowerCase();
    // v3 identity rule: a player is his auto CID (typed name is only
    // a label). Raw clients without id fall back to the nick, so the
    // old test protocol (S3/S4) keys exactly as before.
    if (who && f.registry.nickRoom(who) && f.registry.nickRoom(who) !== code) {
      const old = f.registry.get(f.registry.nickRoom(who));
      if (old) f.roomSleep.killRoom(old, "собственикът направи нова стая");
    }
    if (who) f.registry.setNickRoom(who, code);
    const { sieged, openSq, openRoom, nSeat, hotOn } = shapeOf(ctx, f);
    const r = {
      code: code,
      seed: (m.seed >>> 0) || f.randomSeed(),
      N: nSeat,
      hot: hotOn,
      players: hotOn ? new Array(nSeat).fill(null) : [],
      log: [], seq: 0, dropTo: -1, dropLeft: 0,
      maxT: 0, started: false, born: f.clock.now(), lobbyTimer: null,
      proto: m.proto === f.proto ? f.proto : 0,   // net §6.7: cut on/off
      arch: new Map(),   // седалка -> Map(тик -> код): архивът на
                         // мъртвия се излъчва при напускане
      vac: new Map(),    // седалка -> интервали без герой (виж spanOpen)
      name: nick0 ? nick0 + " maze" : code,   // план A.4 (UI is EN)
      host: nick0,
      hid: (String(ws.cid || "").replace(/[^0-9a-f]/gi, "")
            .slice(0, 6).toUpperCase() || "GUEST"),
      map: String(m.map || "").slice(0, 40).toLowerCase(),
    };
    // B0 T11: стая на новото ядро — правила + архив на командите
    if (ctx.mRules !== undefined) {
      r.rules = ctx.mRules; r.cmds = new Map();
      // net §6.0/§6.8: the envelope, stored and returned unchanged
      r.plugins = ctx.mSet.map((p) => p.id);
      r.pluginSet = ctx.mSet;
      r.worldOpts = (ctx.isCreate && m.worldOpts !== undefined) ? m.worldOpts : {};
    }
    if (ctx.coldSq) {
      /* World-map Task 7: a cold square — its own seed and form, its
         player (if any) the creator; nobody owns it until it is won */
      r.kind = "conquest";
      r.mode = "conquest";
      r.creator = ctx.sqc.owner;
      r.ownerSeat = 0;
      r.seed = ctx.sqc.seed;
      r.map = ctx.sqc.form;
      f.vacancy.markRoom(r, ctx.sqc);
      r.worldOpts = { mode: "conquest" };
    }
    if (openRoom) {
      /* MY ROOM: the cold square's rules on a plain code — the first to
         win it (every flag, every dot) owns it and commands the ghosts */
      r.kind = "conquest";
      r.mode = "conquest";
      r.creator = ws.cid;
      r.ownerSeat = 0;
      r.openRoom = true;
      r.worldOpts = { mode: "conquest" };
    }
    if (conquest) conquestRoom(ctx, f, r, sieged, openSq);
    if (openSq) { r.open = true; f.conquests.pinGhosts(r); }
    /* MY ROOM (owner 2026-11-28: one ghost for a room of kids barely
       chased): a fixed MY_ROOM_GHOSTS, in worldOpts as the pinned count */
    if (openRoom) { r.open = true; r.worldOpts = { ...r.worldOpts, ghosts: MY_ROOM_GHOSTS }; }
    f.registry.set(code, r);
    r.afterStart = () => f.seats.seatsChanged(r);   // Task 9: doStart's steward
    // нов свят по същия код = нов живот: старият белег „приключила“
    // не бива да виси над жива стая (marker-ът важи само когато стаята
    // я няма — тук я има)
    f.registry.clearEnded(code);
    console.log("[staya " + code + "] nova, seed=" + r.seed + ", N=" + r.N +
                (nick0 ? " · стопанин " + nick0 : ""));
    ctx.r = r;
    return null;
  },
};

const NEEDS = Object.freeze({
  newRoom: ["registry", "roomSleep", "records", "siegeSeats", "maxN", "hotDefault", "randomSeed",
            "clock", "proto", "vacancy", "homes", "cooldowns", "timeline", "conquests", "seats"],
});

module.exports = { NEEDS, newRoom };
