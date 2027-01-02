// room-sleep.cjs — RoomSleep: a room's end. The last seat gone: a room
// with a snap sleeps on it (canSleep, sleepRoom), else it is forgotten
// (wipeRoom) (restRoom; allGone: no seat socket is open). A room closed
// for a reason (killRoom), dropped without a trace (dropRoom), and the
// sleeping room of a conquered maze's record (buildOwnedRoom, reviveOwned).
/* SOLID split Task 11. Built after Seats (clearRoomTimers, seatsChanged)
   and before SnapJudge and Outcomes, which take its buildOwnedRoom and
   killRoom. Seats and ResumeWindow (lower) do not call it: their "the last
   seat is gone" goes out as the "roomEmpty" event on RelayEvents, which
   the composition root hands to this.restRoom. The wake side is RoomWake
   (room-wake.cjs). The relay numbers come in through the constructor.
   Economy Task 7: a room wiped, killed or dropped goes out as "roomWiped"
   {code, sq} on RelayEvents (sq null off the grid); a missing bus is
   NO_EVENTS. */
"use strict";
const { onSquare } = require("../world/maze-records.cjs");
const { NO_EVENTS } = require("../events.cjs");
const { upgradeSnap, upgradeRecSnap } = require("../world/snap-upgrade.cjs");

// a rules map's geometry as createWorld takes it
const geoOf = (mo) => ({ ...(mo.layout ? { layout: mo.layout } : {}),
                         ...(mo.cols ? { cols: mo.cols, rows: mo.rows } : {}) });

// stateless: no seat socket is open (Seats and ResumeWindow take it too)
const allGone = (r) => r.players.every((p) => !p || p.readyState !== 1);

class RoomSleep {
  constructor({ registry, timeline, clock, records, homes, roomMaps, archive, transits, seats,
                createWorld, siegeSeats, sleepMax, proto, events = NO_EVENTS }) {
    this.registry = registry;       // RoomRegistry
    this.timeline = timeline;       // RoomTimeline (pushLog)
    this.clock = clock;             // { now, clearTimeout, clearInterval }
    this.records = records;         // MazeRecords (ownedRec)
    this.homes = homes;             // HomeSquares (homes.grid)
    this.roomMaps = roomMaps;       // RoomMaps (rulesMapOf)
    this.archive = archive;         // ArchiveRing (push)
    this.transits = transits;       // Transits (endTransits)
    this.seats = seats;             // Seats (clearRoomTimers, seatsChanged)
    this.createWorld = createWorld; // the core's createWorld
    this.siegeSeats = siegeSeats;   // SIEGE_SEATS: the seats of an owned maze
    this.sleepMax = sleepMax;       // SLEEP_MAX: sleeping rooms at most
    this.proto = proto;             // PROTO
    this.events = events;           // RelayEvents ("roomWiped")
  }
  // economy Task 7: the room's code and square, once it is gone
  wiped(r) { this.events.emit("roomWiped", { code: r.code, sq: r.sq || null }); }

  killRoom(r, why) {
    this.seats.clearRoomTimers(r);
    // resume-прозорците угасват заедно със стаята — иначе таймерите биха
    // дръпнали keepalive/V към мъртва стая
    if (r.pending) {
      for (const pd of r.pending.values()) {
        this.clock.clearInterval(pd.iv);
        this.clock.clearTimeout(pd.timer);
      }
      r.pending = new Map();
    }
    this.registry.delete(r.code);
    this.registry.markEnded(r.code, { seed: r.seed });
    this.registry.dropRoomNicks(r.code);
    const doomed = r.players.slice();
    r.players = [];
    for (const wt of (r.watch || [])) { try { wt.close(); } catch (e) {} }
    r.watch = [];
    for (const p of doomed) {
      if (!p) continue;           // HOT стая: празните седалки са null (иначе релето пада)
      p.room = null;              // close handler-ът да не пипа затворена стая
      if (p.readyState === 1) {
        try { p.send(JSON.stringify({ t: "roomGone", room: r.code, why: why })); }
        catch (e) {}
        try { p.close(); } catch (e) {}
      }
    }
    this.archive.push({ стая: r.code, seed: r.kind === "conquest" ? undefined : r.seed,
               затворена: true, причина: why,
               кадри: r.log.slice(-120) });
    console.log("[staya " + r.code + "] закрита: " + why);
    this.wiped(r);
    // Siege Task 18: a conquered maze is never gone — it sleeps again on
    // its record (the players heard roomGone; the maze stays the owner's)
    this.reviveOwned(r);
  }
  /* Task 9 (net §6.8): the empty maze. A rules room (not a private
     conquest maze) whose last seat left sleeps on its last accepted snap;
     without one it is forgotten as before. */
  /* Owner 2026-12-05 ("не трябва въобще да изчезва"): a maze on a world
     square (the owner's grey starter, a cold square) sleeps on its snap
     too, never wiped, never evicted; its owner's next ENTER wakes it. */
  canSleep(r) {
    return !!(r.rules && r.hot && r.started && r.snap &&
              (r.kind !== "conquest" || (r.open && !!r.sq) ||
               (r.sieged && r.N === this.siegeSeats && this.records.ownedRec(r) && r.snapMode === "owned")));
  }
  // a square's maze whose seats are all away (the resume wait): it sleeps
  // now, so a create on it wakes it instead of making a new world
  napNow(r) {
    if (r.sleeping || !r.open || !r.sq || !allGone(r) || !this.canSleep(r)) return false;
    this.sleepRoom(r);
    return true;
  }
  sleepRoom(r) {
    if (r.oRep) { for (const e of r.oRep.values()) this.clock.clearTimeout(e.timer); r.oRep.clear(); }
    if (r.snapWait) { this.clock.clearTimeout(r.snapWait.timer); r.snapWait = null; }
    if (r.pending) {
      for (const pd of r.pending.values()) { this.clock.clearInterval(pd.iv); this.clock.clearTimeout(pd.timer); }
      r.pending = new Map();
    }
    this.transits.endTransits(r);          // world-map Task 9 (R14)
    r.sleeping = true;
    r.sleptAt = this.clock.now();
    this.seats.seatsChanged(r);                  // steward -1; the XC clocks stop
    this.timeline.pushLog(r, { q: ++r.seq, t: "SLEEP", at: r.snap.at });
    console.log("[stая " + r.code + "] празна → спи на снимката (тик " + r.snap.at + ")");
    // (a conquered maze is not evicted: it lives on its record, spec §7.2;
    //  nor a square's maze: owner 2026-12-05)
    const sleepers = Array.from(this.registry.values()).filter((q) => q.sleeping && !this.records.ownedRec(q) && !q.sq);
    if (sleepers.length > this.sleepMax) {
      sleepers.sort((x, y) => x.sleptAt - y.sleptAt);
      this.killRoom(sleepers[0], "твърде много празни лабиринти");
    }
  }
  /* Net §6.7: room helpers shared by close, leave and the AWAY_MS expiry. */
  allGone(r) { return allGone(r); }
  wipeRoom(r) {
    this.seats.clearRoomTimers(r);
    if (r.pending) {
      for (const pd of r.pending.values()) { this.clock.clearInterval(pd.iv); this.clock.clearTimeout(pd.timer); }
      r.pending = new Map();
    }
    this.registry.delete(r.code);
    this.registry.markEnded(r.code, { seed: r.seed });
    for (const wt of (r.watch || [])) { try { wt.close(); } catch (e) {} }
    r.watch = [];
    this.registry.dropRoomNicks(r.code);
    // Запаметяваме огледа: иначе след като затворя браузерите, няма какво
    // да чета, а точно тогава ми трябва (кое отиде и кое не).
    this.archive.push({ стая: r.code, seed: r.kind === "conquest" ? undefined : r.seed,
               затворена: true, кадри: r.log.slice(-120) });
    console.log("[staya " + r.code + "] prazna → zabravena");
    this.wiped(r);
  }
  // Task 9: the last seat gone: a room with a snap sleeps, else forgotten
  /* Siege Task 18 (spec §7.2): a conquered maze is never wiped when empty.
     A room of SIEGE_SEATS seats with a snap sleeps on it as any maze; any
     other (the 1-seat room of the win, no snap yet) is wiped and sleeps
     again built from its record. */
  restRoom(r) {
    if (this.canSleep(r)) this.sleepRoom(r);
    else { this.wipeRoom(r); this.reviveOwned(r); }
  }
  /* Siege Task 18 (net §6.8, spec §7.2): the sleeping room of a record.
     SIEGE_SEATS seats (task 12), the record's last snap (or, with none,
     the clean owned maze of its seed) restored and rebased the way the page
     does it (loop.js fromSnap), as a snap at net tick 1 of a fresh archive:
     its first entrant wakes it like any empty maze (wakeRoom). Task 17:
     only the entrant's hero comes in — every other seat, the owner's too,
     is a hole from the wake. */
  /* Fix round 1 (I1): with `live` (an accepted snap of the won 1-seat
     room) the world is that snap grown to SIEGE_SEATS heroes with its
     clock kept, a snap at the live net tick (siegeNow wakes it there). */
  buildOwnedRoom(rec, live) {
    const wo = { ...rec.baseOpts, ghosts: rec.ghosts };
    const mo = this.roomMaps.rulesMapOf(rec.map);
    if (mo === null) return null;
    const geo = geoOf(mo);
    let w;
    try {
      const one = live ? live.data : rec.snap ? rec.snap.data : JSON.parse(this.createWorld({
        ...wo, ...geo, owned: true, plugins: rec.pluginSet, seed: rec.seed >>> 0,
        nHeroes: 1 }).serialize());
      w = this.createWorld({ ...wo, ...geo, plugins: rec.pluginSet,
                                seed: rec.seed >>> 0, nHeroes: this.siegeSeats });
      // economy T16: a record's snap from older code is upgraded first
      w.restore(live ? one : upgradeSnap(one, rec.pluginSet));
      if (live) w.grow(); else w.rebase();
    } catch (e) {
      console.log("[stая " + rec.code + "] запис: светът не се построи — " + e.message);
      return null;
    }
    const r = {
      code: rec.code, seed: rec.seed, N: this.siegeSeats, hot: true,
      players: new Array(this.siegeSeats).fill(null),
      log: [], seq: 0, dropTo: -1, dropLeft: 0, maxT: 0, started: true,
      born: this.clock.now(), lobbyTimer: null, proto: this.proto,
      arch: new Map(), vac: new Map(), name: rec.label + " maze", host: rec.label,
      hid: "", map: rec.map || "",
      rules: rec.rules, cmds: new Map(), plugins: rec.plugins, pluginSet: rec.pluginSet,
      worldOpts: wo, kind: "conquest", mode: "conquest", creator: rec.cid,
      // the world decides the owner's seat (the guards obey it): the record's snap can be from before
      // the last win, or none (the clean world: seat 0) (owner 2027-01-02: a stranger had the guards)
      owner: rec.cid, ownerSeat: w.ownerSeat, ownedAt: rec.ownedAt,
      ownedHash: rec.ownedHash, sieged: true, watch: [],
      snap: { tick: live ? live.tick : 0, at: live ? live.at : 1, wtick: w.tick,
              h: w.wireHash() >>> 0, data: JSON.parse(w.serialize()) },
      snapMode: w.mode,
      sleeping: true, sleptAt: this.clock.now(),
    };
    r.afterStart = () => this.seats.seatsChanged(r);
    // world-map Task 6: the sleeping maze is on its record's square
    const sq = onSquare(rec) && this.homes.grid ? this.homes.grid.at(rec.x, rec.y) : null;
    if (sq) r.sq = { x: sq.x, y: sq.y, gen: sq.gen };
    this.timeline.pushLog(r, { q: ++r.seq, t: "SLEEP", at: r.snap.at, от: live ? "победа" : "запис" });
    return r;
  }
  /* Economy T16 fix round 1 (C1): a record's stored snap from older code,
     upgraded and hashed again in the record's world (its set, SIEGE_SEATS
     heroes, its map) — the world buildOwnedRoom restores it in and the
     page's MY MAZE (loop.js fromSnap) checks it in. The same snap when
     nothing is to upgrade or it does not restore (logged). */
  upgradedSnap(rec) {
    const mo = rec.snap && rec.pluginSet ? this.roomMaps.rulesMapOf(rec.map) : null;
    if (!mo) return rec.snap;
    try {
      return upgradeRecSnap(rec.snap, rec.pluginSet, () => this.createWorld({
        ...rec.baseOpts, ghosts: rec.ghosts, ...geoOf(mo), plugins: rec.pluginSet,
        seed: rec.seed >>> 0, nHeroes: this.siegeSeats }));
    } catch (e) {
      console.log("[stая " + rec.code + "] запис: снимката не се обнови — " + e.message);
      return rec.snap;
    }
  }
  // the room of a record is gone (wiped, killed): it sleeps again
  reviveOwned(r) {
    const rec = this.records.ownedRec(r);
    if (!rec || this.registry.has(r.code)) return;
    const nr = this.buildOwnedRoom(rec);
    if (!nr) return;
    this.registry.set(r.code, nr);
    this.registry.clearEnded(r.code);
    console.log("[stая " + r.code + "] завладян лабиринт → спи на записа си");
  }
  // a room dropped without a trace (the owner opens its MY MAZE again)
  dropRoom(r) {
    this.seats.clearRoomTimers(r);
    if (r.pending) {
      for (const pd of r.pending.values()) { this.clock.clearInterval(pd.iv); this.clock.clearTimeout(pd.timer); }
      r.pending = new Map();
    }
    this.registry.delete(r.code);
    for (const wt of (r.watch || [])) { try { wt.close(); } catch (e) {} }
    r.watch = [];
    for (const p of r.players) if (p) { p.room = null; try { p.terminate(); } catch (e) {} }
    r.players = [];
    this.wiped(r);                 // economy T7 fix 1: Vacancy frees squares through here
  }
}

module.exports = { RoomSleep, allGone };
