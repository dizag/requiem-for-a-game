// owner-bait.cjs — OwnerBait: the owner's bait (ghost-command plan, Task 4).
// {t:"bait", code, type, x, y} puts one item of the owner's backpack on the
// floor of the maze at `code`; {t:"bait", code, clear:true} takes the bait
// away. The answer is {t:"bait", code, ok:true} or {t:"bait", code,
// refused: key} (refused.baitOwner, refused.baitAsleep, refused.baitNoItem).
// The piece must never be doubled or lost, so it is taken where the backpack
// lives and stamped on the floor only after it is out:
//  - the owner sits in no mission room: KitBook.takeOne, then baitSet into
//    the maze's room at once;
//  - the owner sits in a mission room (any, the maze's own too): packTake
//    into that room; the agreed report baitTook {seat, type, left, hp}
//    then brings baitSet into the maze's room. Requests wait per owner in
//    order (a queue by cid); a report of another seat, or with none
//    waiting, does nothing;
//  - a baitSet that cannot land (the maze fell asleep between the steps)
//    gives the piece back (kits.add, giveAt if the owner sits);
//  - the report baitBack {type, count} from the maze's room goes to whoever
//    owns the square's record now (a capture passes the bait on): add,
//    then giveAt if that owner sits. The piece comes back fresh (a give
//    carries {type, count} only): a worn shield returns whole, which is no
//    duplication.
/* Ids: the owner is ws.cid, as in OwnerTempo. A cid is the key of the queue
   and is never sent to a page or written to a log. */
"use strict";

const { hasMission } = require("../mission/mission-rooms.cjs");
const { cidAt } = require("../mission/kit-book.cjs");

const sendTo = (ws, m) => ws.send(JSON.stringify(m));
const isInt = Number.isInteger;
const sameSq = (a, sq) => !!a && !!sq && a.x === sq.x && a.y === sq.y && a.gen === sq.gen;
const isAsk = (m) => typeof m.type === "string" && isInt(m.x) && isInt(m.y);

class OwnerBait {
  constructor({ records, homes, kits, stamps, registry, events, send = sendTo }) {
    this.records = records;         // MazeRecords (recAt: the square's owner)
    this.homes = homes;             // HomeSquares (grid.byCode, grid.at)
    this.kits = kits;               // KitBook (takeOne, add, giveAt, seatOf)
    this.stamps = stamps;           // RoomStamps (stamp, tickOf)
    this.registry = registry;       // RoomRegistry (values)
    this.events = events;           // RelayEvents ("report")
    this.send = send;               // (ws, msg) -> the reply
    this.waiting = new Map();       // cid -> [{code, type, x, y, r, seat}] in order
    // the refusals in their order: the first that holds is the answer
    this.REFUSALS = [
      ["refused.baitOwner", (pid, sq) => !this.owns(pid, sq)],
      ["refused.baitAsleep", (pid, sq) => this.stamps.tickOf(this.roomOf(sq)) === null],
    ];
    // by "the message clears": what it does -> the reply's refusal key or null
    this.ACTS = {
      true:  (pid, sq) => this.stamps.stamp(this.roomOf(sq), null, { k: "baitClear" }) === null
        ? "refused.baitAsleep" : null,
      false: (pid, sq, m) => this.SOURCES[this.sourceOf(pid)](pid, sq, m),
    };
    // by where the backpack lives: take the piece and bring it to the floor
    this.SOURCES = {
      kit:   (pid, sq, m) => this.fromKit(pid, sq, m),
      world: (pid, sq, m) => this.fromWorld(pid, sq, m),
    };
    this.REPORTS = {
      baitTook: (r, e) => this.took(r, e),
      baitBack: (r, e) => this.back(r, e),
    };
    events.on("report", ({ r, e }) => {
      if (e && Object.hasOwn(this.REPORTS, e.k)) this.REPORTS[e.k](r, e);
    });
  }

  owns(pid, sq) {
    const rec = sq ? this.records.recAt(sq) : null;
    return !!rec && rec.cid === pid;
  }
  // the room that plays on the square now, or null
  roomOf(sq) {
    for (const r of this.registry.values()) if (sameSq(r.sq, sq)) return r;
    return null;
  }
  // "world": the owner's pack lives in a mission room's hero; else the kit book
  sourceOf(pid) {
    const at = this.kits.seatOf(pid);
    return at && hasMission(at.r) ? "world" : "kit";
  }
  floorCmd(sq, m, piece) {
    return { k: "baitSet", type: m.type, count: 1, left: piece.left, hp: piece.hp, x: m.x, y: m.y };
  }

  // {t:"bait", code, type, x, y} or {t:"bait", code, clear:true}
  onBait(ws, m) {
    const pid = ws.cid;
    if (!pid || !m) return;
    const code = m.code, grid = this.homes.grid;
    const sq = (typeof code === "string" && grid) ? grid.byCode(code) : null;
    const no = this.REFUSALS.find(([, holds]) => holds(pid, sq, m));
    const clear = m.clear === true;
    if (!no && !clear && !isAsk(m)) return;
    const refused = no ? no[0] : this.ACTS[clear](pid, sq, m);
    this.send(ws, refused ? { t: "bait", code, refused } : { t: "bait", code, ok: true });
  }

  // out of the kit book, onto the floor at once
  fromKit(pid, sq, m) {
    const piece = this.kits.takeOne(pid, m.type);
    if (!piece) return "refused.baitNoItem";
    this.land(pid, sq, m, piece);
    return null;
  }
  // a packTake into the owner's room; the floor waits for baitTook
  fromWorld(pid, sq, m) {
    const at = this.kits.seatOf(pid), kit = this.kits.kitOf(pid);
    if (!kit || !kit.pack.some((s) => s.type === m.type)) return "refused.baitNoItem";
    const tick = this.stamps.stamp(at.r, at.seat, { k: "packTake", seat: at.seat, type: m.type });
    if (tick === null) return "refused.baitAsleep";
    const list = this.waiting.get(pid) || [];
    list.push({ code: sq.code, type: m.type, x: m.x, y: m.y, r: at.r, seat: at.seat });
    this.waiting.set(pid, list);
    return null;
  }

  // the piece on the floor of the maze at sq, or back to its owner
  land(pid, sq, m, piece) {
    const room = this.roomOf(sq);
    const tick = room ? this.stamps.stamp(room, null, this.floorCmd(sq, m, piece)) : null;
    if (tick === null) this.give(pid, m.type, 1);
  }
  // pid's kit gets the piece; the room it sits in hears it
  give(pid, type, count) {
    this.kits.add(pid, { type, count });
    const at = this.kits.seatOf(pid);
    if (at) this.kits.giveAt(at.r, at.seat, { type, count });
  }

  // an agreed baitTook: the oldest waiting request of that seat and type
  took(r, e) {
    for (const [pid, list] of this.waiting) {
      const i = list.findIndex((w) => w.r === r && w.seat === e.seat && w.type === e.type
        && cidAt(r, w.seat) === pid);
      if (i < 0) continue;
      const [w] = list.splice(i, 1);
      if (!list.length) this.waiting.delete(pid);
      const grid = this.homes.grid, sq = grid ? grid.byCode(w.code) : null;
      this.land(pid, sq, w, { left: e.left, hp: e.hp });
      return;
    }
  }
  // an agreed baitBack from the maze's room: to the square's owner now
  back(r, e) {
    const grid = this.homes.grid, sq = r.sq && grid ? grid.at(r.sq.x, r.sq.y) : null;
    const rec = sq ? this.records.recAt(sq) : null;
    if (rec && rec.cid) this.give(rec.cid, e.type, e.count);
  }
}

module.exports = { OwnerBait };
