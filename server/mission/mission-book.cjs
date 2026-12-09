// mission-book.cjs — MissionBook: the relay's open missions (economy plan,
// Task 10). A mission record:
//   { id, from:{x,y}, dest:{x,y}, dist, reward, until,
//     where: "floor"|"carried"|"hand"|"drop"|"lost", code, cell:{x,y}|null,
//     hint:{x,y}, cid|null, seat|null, handUntil|null }
// from: the square the package appeared in (its room's r.sq); code: the
// room the package is in (floor, lost) or was taken in; cell: where it
// lies (null until the room's agreed pkgPlaced sets it); hint: the cell
// the relay stamped pkgPlace at (the sim's nearestFree settles the real
// one, pre-flight F9/F21) — the pkgPlaced report's ref names it.
// Task 11 (MissionCarry): "hand" = the carrier left a maze alive and has
// till handUntil to join the next one; "drop" = the relay stamped pkgDrop
// and waits for its pkgDropped.
/* Every change goes to the store as one {k:"mission"} / {k:"dropMission"}
   op without waiting (pre-flight F11; a failure is logged). The book is
   read with store.loadMissions() once at the start (world-load.cjs),
   before any op: on Firestore the missions are empty until then, so an op
   or an /export before the load would lose the live ones. An op before
   load() throws. Every answer is a copy: the book changes only through
   add / set / end. */
"use strict";

const logErr = (e) => console.log("[мисия] записът на мисия не мина — " + e.message);
const copy = (m) => JSON.parse(JSON.stringify(m));
const same = (c, x, y) => !!c && c.x === x && c.y === y;
// by "the sim found no free cell" (x = -1): the pkgPlaced report's effect
const PLACED = {
  true:  (book, m) => book.end(m.id, "noRoom"),
  false: (book, m, e) => book.set(m.id, { cell: { x: e.x, y: e.y } }),
};

class MissionBook {
  constructor({ store, clock, onStoreErr = logErr }) {
    this.store = store;             // the store port (commit)
    this.clock = clock;             // { now }
    this.onStoreErr = onStoreErr;   // e -> a failed write's log line
    this.book = new Map();          // id -> m
    this.loaded = false;
    this.enders = [];               // fn(ended) per onEnd, in the order added
  }

  // the stored missions ({id: m}, store.loadMissions), once, at the start
  load(map) {
    if (this.loaded) throw new Error("MissionBook.load runs once, at the start");
    for (const [id, m] of Object.entries(map || {})) this.book.set(id, copy(m));
    this.loaded = true;
  }
  mustBeLoaded() {
    if (!this.loaded) throw new Error("MissionBook: load the missions (loadMissions) before any op");
  }

  open() { return [...this.book.values()].map(copy); }
  get(id) { const m = this.book.get(id); return m ? copy(m) : null; }
  find(hit) { return this.open().filter(hit); }

  add(m) {
    this.mustBeLoaded();
    this.save(copy(m));
    return this.get(m.id);
  }
  // m's fields changed by patch -> the new m, or null (no such mission)
  set(id, patch) {
    this.mustBeLoaded();
    const m = this.book.get(id);
    if (!m) return null;
    this.save({ ...m, ...copy(patch), id });
    return this.get(id);
  }
  // m ends (why: noRoom, delivered, expired, ...) -> {...m, why}, or null
  end(id, why) {
    this.mustBeLoaded();
    const m = this.book.get(id);
    if (!m) return null;
    this.book.delete(id);
    this.store.commit([{ k: "dropMission", id }]).catch(this.onStoreErr);
    const ended = { ...copy(m), why };
    this.tellEnd(ended);
    return ended;
  }
  // fn(ended) hears every successful end() once, after the delete (a refund
  // listens here); a listener that throws is logged and the rest still hear
  onEnd(fn) { this.enders.push(fn); }
  tellEnd(ended) {
    for (const fn of this.enders) {
      try { fn(copy(ended)); } catch (e) { this.onStoreErr(e); }
    }
  }

  // the package lying on (x, y) in room `code`, or null
  onFloor(code, x, y) {
    return this.find((m) => m.where === "floor" && m.code === code && same(m.cell, x, y))[0] || null;
  }
  // the package cid holds: carried, or in hand between two rooms; or null
  carriedBy(cid) {
    return this.find((m) => (m.where === "carried" || m.where === "hand") && m.cid === cid)[0] || null;
  }
  // the packages left in room `code` when it closed
  lostIn(code) { return this.find((m) => m.where === "lost" && m.code === code); }
  // the missions whose deadline has come
  expired(now) { return this.find((m) => m.until <= now); }

  // the agreed pkgPlaced {ref:"x,y", x, y} of room `code`: the mission
  // stamped at ref and not yet placed gets its cell; x = -1 (no free
  // cell) ends it "noRoom". -> the changed / ended mission, or null
  placed(code, e) {
    const m = this.find((o) => o.where === "floor" && o.code === code && o.cell === null &&
                               o.hint && o.hint.x + "," + o.hint.y === e.ref)[0];
    return m ? PLACED[e.x === -1](this, m, e) : null;
  }

  save(m) {
    this.book.set(m.id, m);
    this.store.commit([{ k: "mission", id: m.id, m: copy(m) }]).catch(this.onStoreErr);
  }
}

module.exports = { MissionBook };
