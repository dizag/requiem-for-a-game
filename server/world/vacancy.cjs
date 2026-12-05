// vacancy.cjs — Vacancy: freeing abandoned world-map squares.
/* VACATING (world-map Task 6, R13). A room on a square carries r.sq =
   {x, y, gen}; it is "live" while a seat of it has an open socket.
   The waits below are VACATE_MS (relay.vacate); 0 = nothing is ever freed
   (owner 2026-12-05: "не трябва въобще да изчезва").
   - a square whose room was live and is quiet RESUME_MS: grey (no record)
     -> freed, even if its player is online elsewhere (R13);
   - a CID with no open socket RESUME_MS is gone: its squares are freed,
     each only once its room is quiet RESUME_MS (records dropped).
   One sweep timer looks; nothing here touches the game path.
   dropRoom comes in as a function dependency (RoomSleep.dropRoom; it is not
   here); clients() is the relay's open sockets (wss.clients).
   Final fix wave I2: when a guest's ("g-") last square is freed, its
   player doc goes through the store port's dropPlayer op (commit) — a
   guest is never kept past the vacating rules. store is optional (none =
   nothing dropped); a failed commit is logged by onStoreErr. */
"use strict";
const { cellOf } = require("./home-squares.cjs");
const { sweepMs } = require("../../src/config/relay-numbers.cjs");
const { isGuestId } = require("../identity/guest-id.cjs");

// stateless: the room is on that square (same generation); a seat is open
const sqOfRoom = (r, sq) => !!r.sq && r.sq.x === sq.x && r.sq.y === sq.y && r.sq.gen === sq.gen;
const roomLive = (r) => r.players.some((p) => p && p.readyState === 1);

class Vacancy {
  constructor({ rooms, homes, records, knowledge, clock, resumeMs, vacateMs = resumeMs, dropRoom, tagOf, clients,
                keeps = () => false, store = null, onStoreErr = () => () => {} }) {
    this.rooms = rooms;             // RoomRegistry
    this.homes = homes;             // HomeSquares (homes.grid set by its load)
    this.records = records;         // MazeRecords
    this.knowledge = knowledge;     // MapKnowledge
    this.clock = clock;
    this.resumeMs = resumeMs;       // the sweep's period comes from it
    this.vacateMs = vacateMs;       // VACATE_MS: the wait before a square is freed; 0 = never
    this.dropRoom = dropRoom;       // r -> the room dropped without a trace
    this.tagOf = tagOf;             // cid -> its short log tag
    this.clients = clients;         // () -> the open sockets (any state)
    this.keeps = keeps;             // pid -> true: its squares stay (an account)
    this.store = store;             // the store port (commit), or null
    this.onStoreErr = onStoreErr;   // what -> (e) => log
    this.quiet = new Map();         // "x,y" -> since when its seen room is quiet
    this.seenRoom = new Set();      // "x,y#gen" — a room on it has been opened
    this.offSince = new Map();      // CID -> since when it has no open socket
    this.timer = null;
  }

  // the sweep timer (period sweepMs(resumeMs)); it never keeps the process up
  start() {
    this.timer = this.clock.setInterval(() => this.sweepWorld(), sweepMs(this.resumeMs));
    this.timer.unref();
  }
  sqOfRoom(r, sq) { return sqOfRoom(r, sq); }
  roomLive(r) { return roomLive(r); }
  markRoom(r, sq) {
    r.sq = { x: sq.x, y: sq.y, gen: sq.gen };
    this.seenRoom.add(cellOf(sq.x, sq.y) + "#" + sq.gen);
    this.quiet.delete(cellOf(sq.x, sq.y));
  }
  cidOnline(cid) {
    for (const c of this.clients()) if (c.cid === cid && c.readyState === 1) return true;
    return false;
  }
  freeSquare(sq, why) {
    const rec = this.records.recAt(sq);
    if (rec) {
      const r = this.rooms.get(rec.code);
      if (r && this.records.ownedRec(r) === rec) this.dropRoom(r);
      this.records.dropRec(rec);
    }
    for (const r of [...this.rooms.values()]) if (sqOfRoom(r, sq) && !roomLive(r)) this.dropRoom(r);
    this.homes.grid.vacateAt(sq.x, sq.y);
    this.homes.saveGrid();
    const knew = this.knowledge.knowersOf(sq.x, sq.y);     // world-map Task 8: their map changes
    this.knowledge.forgetCell(sq.x, sq.y);
    for (const cid of knew) this.knowledge.pushMap(cid);
    this.quiet.delete(cellOf(sq.x, sq.y));
    this.seenRoom.delete(cellOf(sq.x, sq.y) + "#" + sq.gen);
    console.log("[свят] квадрат " + cellOf(sq.x, sq.y) + " освободен (" + why + ")" +
                (rec ? " — записът " + rec.code + " отпадна" : ""));
    this.dropGuest(sq.owner);
  }
  // I2: a guest with no square left loses its player doc (known, wallet, profile)
  dropGuest(pid) {
    if (!this.store || !isGuestId(pid) || this.homes.grid.ownedBy(pid).length) return;
    this.store.commit([{ k: "dropPlayer", pid }]).catch(this.onStoreErr("гост " + this.tagOf(pid) + " отпадна"));
  }
  sweepWorld() {
    const grid = this.homes.grid;
    if (!grid || !this.vacateMs) return;      // owner 2026-12-05: 0 = a maze never disappears
    const now = this.clock.now();
    for (const c of this.clients()) if (c.cid && c.readyState === 1) this.offSince.delete(c.cid);
    const live = new Set();
    for (const r of this.rooms.values())
      if (r.sq && roomLive(r)) live.add(cellOf(r.sq.x, r.sq.y) + "#" + r.sq.gen);
    for (const sq of grid.all()) {
      if (sq.owner === null || this.keeps(sq.owner)) continue;
      const k = cellOf(sq.x, sq.y);
      if (live.has(k + "#" + sq.gen)) { this.quiet.delete(k); continue; }
      const gone = this.offSince.has(sq.owner) && now - this.offSince.get(sq.owner) >= this.vacateMs;
      const seen = this.seenRoom.has(k + "#" + sq.gen);
      if (!seen && !gone) continue;
      if (!this.quiet.has(k)) this.quiet.set(k, now);
      if (now - this.quiet.get(k) < this.vacateMs) continue;
      if (gone) this.freeSquare(sq, "собственикът " + this.tagOf(sq.owner) + " го няма");
      else if (!this.records.recAt(sq)) this.freeSquare(sq, "сив, стаята му е празна");
    }
    for (const [cid, t] of this.offSince)
      if (now - t >= this.vacateMs && grid.ownedBy(cid).length === 0) this.offSince.delete(cid);
  }
  // a socket of `cid` closed: with none left it is offline from now
  cidMaybeGone(cid) {
    if (!cid || !this.homes.grid || this.cidOnline(cid) || this.offSince.has(cid)) return;
    if (this.homes.grid.ownedBy(cid).length) this.offSince.set(cid, this.clock.now());
  }
  // containers-login Task 7: `cid` moved to another id — its offline mark goes
  forget(cid) { this.offSince.delete(cid); }
  // startup: every owner is offline from `now` — back within resumeMs or vacated
  ownersOfflineFrom(now) {
    for (const sq of this.homes.grid.all()) if (sq.owner !== null) this.offSince.set(sq.owner, now);
  }
}

module.exports = { Vacancy, sqOfRoom, roomLive };
