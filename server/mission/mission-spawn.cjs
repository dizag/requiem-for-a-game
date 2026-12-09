// mission-spawn.cjs — MissionSpawn: every MISSION_EVERY_MS the relay may
// place a mission package (economy plan, Task 10). Only in a maze someone
// plays now: a running conquest room (r.sq) with the mission plugin and a
// live seat whose player can leave it through a portal (canLeave: it owns its
// maze — before that every exit is closed for it, portal/controller.js, and
// a package it took could never be delivered). The destination is a square of the world grid MISSION_DIST_MIN
// ..MISSION_DIST_MAX (Manhattan) from the room's square, never that square,
// that a player seated there knows (the union of their known lists) and that
// is not the own maze of any of them (economy spec: a destination is never
// the carrier's own maze — it would never deliver, MissionCarry.isDest). The
// reward is MISSION_PER_SQUARE x dist, the deadline now + MISSION_DEADLINE_MS.
// The package's cell is a random "." cell of the room's own map text
// (pre-flight F21: never "-", the ghost house, nor "o"); it is only a hint,
// the sim's nearestFree settles it (the agreed pkgPlaced, MissionBook.placed).
// A room-wide pkgPlace{x,y} is stamped (RoomStamps, seat null); no stamp, no
// mission. At MISSION_MAX_OPEN open game missions (a posted one, with a
// `poster`, does not count), or with no room that has both
// a destination and a cell, a tick does nothing.
/* Every random pick goes through the constructor's rand() (tests seed it).
   The timer is started by the composition root (Task 12), not here. */
"use strict";

const { isRunning } = require("./room-stamps.cjs");
const { hasMission } = require("./mission-rooms.cjs");

const FLOOR = ".";
const MINE = "mine";                // MapKnowledge.whoseOf: the asker's own maze
const pickOf = (rand, list) => list[Math.floor(rand() * list.length)];
const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
// the "." cells of a map text, as the core parses it (sim.js parseLayout:
// blank and ";" lines are not rows)
function floorCells(text) {
  if (typeof text !== "string") return [];
  const rows = text.split("\n").map((l) => l.replace(/\r$/, ""))
                   .filter((l) => l.trim() !== "" && l[0] !== ";");
  const out = [];
  rows.forEach((row, y) => { for (let x = 0; x < row.length; x++) if (row[x] === FLOOR) out.push({ x, y }); });
  return out;
}

class MissionSpawn {
  constructor({ book, registry, homes, knowledge, queries, stamps, maps, nums, clock, rand,
                canLeave = () => true }) {
    this.book = book;               // MissionBook
    this.registry = registry;       // RoomRegistry (values)
    this.homes = homes;             // HomeSquares (grid.at)
    this.knowledge = knowledge;     // MapKnowledge (knownOf, whoseOf)
    this.queries = queries;         // SeatQueries (seatLive)
    this.stamps = stamps;           // RoomStamps (stamp)
    this.maps = maps;               // RoomMaps (mapOnlyOf: the room's map text)
    this.nums = nums;               // MISSION_* (numbers.js DEFAULTS)
    this.clock = clock;             // { now, setInterval, clearInterval }
    this.rand = rand;               // () -> [0, 1)
    this.canLeave = canLeave;       // cid -> the player may pass a portal (owns its maze)
    this.timer = null;
    this.seq = 0;
  }

  // economy Task 12: a second start keeps the one timer (stop clears it)
  start() {
    if (this.timer) return;
    this.timer = this.clock.setInterval(() => this.tick(), this.nums.MISSION_EVERY_MS);
    this.timer.unref();
  }
  stop() { if (this.timer) this.clock.clearInterval(this.timer); this.timer = null; }

  // one spawn -> the new mission, or null (nothing placed)
  tick() {
    if (!this.book.loaded || this.book.open().filter((m) => !m.poster).length >= this.nums.MISSION_MAX_OPEN) return null;
    const rooms = this.candidates();
    if (!rooms.length) return null;
    const { r, dests, cells } = pickOf(this.rand, rooms);
    const dest = pickOf(this.rand, dests), cell = pickOf(this.rand, cells);
    if (this.stamps.stamp(r, null, { k: "pkgPlace", x: cell.x, y: cell.y }) === null) return null;
    const dist = manhattan(r.sq, dest), now = this.clock.now();
    return this.book.add({ id: this.newId(now), from: { x: r.sq.x, y: r.sq.y }, dest, dist,
                           reward: this.nums.MISSION_PER_SQUARE * dist,
                           until: now + this.nums.MISSION_DEADLINE_MS, where: "floor", code: r.code,
                           cell: null, hint: cell, cid: null, seat: null, handUntil: null });
  }

  // the played conquest rooms with a destination and a floor cell
  candidates() {
    const out = [];
    for (const r of this.registry.values()) {
      if (!this.played(r)) continue;
      const dests = this.destsOf(r), cells = dests.length ? this.cellsOf(r) : [];
      if (cells.length) out.push({ r, dests, cells });
    }
    return out;
  }
  played(r) {
    return isRunning(r) && !!r.sq && hasMission(r) && this.seatedCids(r).some((cid) => this.canLeave(cid));
  }
  seatedCids(r) {
    const out = [];
    for (let i = 0; i < r.N; i++) if (this.queries.seatLive(r, i) && r.players[i].cid) out.push(r.players[i].cid);
    return out;
  }
  // the squares the seated players know, in range of r.sq, on the grid,
  // none of them a seated player's own maze
  destsOf(r) {
    const { MISSION_DIST_MIN: lo, MISSION_DIST_MAX: hi } = this.nums;
    const cids = this.seatedCids(r), seen = new Set(), out = [];
    for (const cid of cids)
      for (const c of this.knowledge.knownOf(cid)) {
        const key = c.x + "," + c.y, d = manhattan(r.sq, c);
        if (seen.has(key)) continue;
        seen.add(key);
        if (d >= lo && d <= hi && this.deliverable(c, cids)) out.push({ x: c.x, y: c.y });
      }
    return out;
  }
  // a square of the grid that no one of `cids` owns (theirs never delivers)
  deliverable(c, cids) {
    const sq = this.homes.grid.at(c.x, c.y);
    return !!sq && !cids.some((cid) => this.knowledge.whoseOf(sq, cid) === MINE);
  }
  cellsOf(r) {
    const mo = this.maps.mapOnlyOf(r);
    return floorCells(mo && mo.layout);
  }
  // a store-safe id (MISSION_ID: [A-Za-z0-9_-]{1,64}), new in the book
  newId(now) {
    let id;
    do id = "m" + now.toString(36) + "-" + (++this.seq).toString(36); while (this.book.get(id));
    return id;
  }
}

module.exports = { MissionSpawn, floorCells };
