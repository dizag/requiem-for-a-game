// maze-records.cjs — MazeRecords: the records of the conquered mazes and
// their writes to the store.
// СОБСТВЕНОСТ (спец §3.6, final review I1; siege Task 18, spec §7.2).
// Ownership is by MAZE: code -> record of the conquered maze {code, cid,
// ownerSeat, seed, ownedAt, ownedHash, snap, rules, plugins, pluginSet,
// baseOpts, ghosts, map, label, x, y}. World-map Task 6: a record sits on its
// square (x, y; the cell index = cell -> its code); one CID may own many
// squares (it takes them by an owner outcome). The CID's MY MAZE is the record
// on its home square. The record outlives every room of its code: an empty
// owned maze sleeps on it.
"use strict";
const PacCore = require("../../pacman-core.js");
const { cellOf } = require("./home-squares.cjs");

/* World-map Task 6: the HOME_MAX cap of the records (code -> record, the
   oldest first). Only a record with no square goes: the record of a square
   (integer x and y) is never evicted. Returns the dropped records. */
const onSquare = (rec) => !!rec && Number.isInteger(rec.x) && Number.isInteger(rec.y);
function trimRecords(recs, max) {
  const gone = [];
  if (recs.size <= max) return gone;
  for (const [k, rec] of recs) {
    if (recs.size <= max) break;
    if (onSquare(rec)) continue;
    recs.delete(k);
    gone.push(rec);
  }
  return gone;
}

class MazeRecords {
  constructor({ store, homeMax, onStoreErr, homeSq }) {
    this.store = store;
    this.homeMax = homeMax;
    this.onStoreErr = onStoreErr;   // what -> (e) => log
    this.homeSq = homeSq;           // cid -> its home square or null
    this.mazes = new Map();         // code -> record
    this.recCell = new Map();       // "x,y" -> code of the record on that square
  }

  /* the records from the store (startup): the plugin set is rebuilt from the
     ids (pluginsFor throws when one is missing); each(rec) runs after each
     record is in, in the file's order */
  load(records, pluginsFor, each) {
    for (const rec of records) {
      if (Array.isArray(rec.plugins)) {
        try { rec.pluginSet = pluginsFor(rec.plugins); }
        catch (e) { console.log("[свят] запис " + rec.code + ": добавките не се намериха — " + e.message); }
      }
      this.mazes.set(rec.code, rec);
      if (onSquare(rec)) this.recCell.set(cellOf(rec.x, rec.y), rec.code);
      if (each) each(rec);
    }
  }
  get(code) { return this.mazes.get(code); }
  has(code) { return this.mazes.has(code); }
  values() { return this.mazes.values(); }

  recAt(sq) { return sq ? this.mazes.get(this.recCell.get(cellOf(sq.x, sq.y))) || null : null; }
  ownedBy(cid) {
    const rec = this.recAt(this.homeSq(cid));
    return rec && rec.cid === cid ? rec : null;
  }
  // the record of the conquered maze this room is (its owner owns it), or null
  ownedRec(r) {
    if (!r || r.kind !== "conquest" || !r.rules || !r.owner) return null;
    const rec = this.mazes.get(r.code);
    return rec && rec.rules && rec.cid === r.owner ? rec : null;
  }
  // the stored copy of a record: pluginSet holds functions (rebuilt on load)
  recToStore(rec) {
    const o = Object.assign({}, rec);
    delete o.pluginSet;
    return o;
  }
  saveRec(rec) {
    return this.store.putRecord(this.recToStore(rec)).catch(this.onStoreErr("запис " + rec.code));
  }
  putRec(rec) {
    this.mazes.set(rec.code, rec);
    if (onSquare(rec)) this.recCell.set(cellOf(rec.x, rec.y), rec.code);
    this.saveRec(rec);
    for (const old of trimRecords(this.mazes, this.homeMax))
      this.store.dropRecord(old.code).catch(this.onStoreErr("изтриване " + old.code));
  }
  dropRec(rec) {
    if (this.mazes.get(rec.code) === rec) this.mazes.delete(rec.code);
    if (onSquare(rec) && this.recCell.get(cellOf(rec.x, rec.y)) === rec.code)
      this.recCell.delete(cellOf(rec.x, rec.y));
    this.store.dropRecord(rec.code).catch(this.onStoreErr("изтриване " + rec.code));
  }
  /* containers-login Task 7: every record of `from` is `to`'s now;
     returns their stored copies (the caller commits them) */
  moveOwner(from, to) {
    const moved = [];
    for (const rec of this.mazes.values())
      if (rec.cid === from) { rec.cid = to; moved.push(this.recToStore(rec)); }
    return moved;
  }
  /* Кодът MAZE-xxxxxxxx (fnv1a на CID-а) е старият код на MY MAZE (същата
     сметка като pac-rooms.js conquestCode()). World-map Task 6: кодът на
     началния лабиринт е кодът на квадрата; старият се приема още само за
     conquest create на същия CID (на неговия квадрат). Чужд CID не може да
     заеме нито един от двата. */
  mazeCodeOf(cid) {
    return "MAZE-" + PacCore.fnv1a(String(cid || "")).toString(16).padStart(8, "0").toUpperCase();
  }
  starterOk(cid, code) {
    const sq = this.homeSq(cid);
    return code === this.mazeCodeOf(cid) || (!!sq && code === sq.code);
  }
}

module.exports = { MazeRecords, trimRecords, onSquare };
