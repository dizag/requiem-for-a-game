// kit-book.cjs — KitBook: every player's kit {pack, hp, rescue} on the
// relay (economy plan Task 9; artifacts plan Task 10, spec §6.9): the
// hero's backpack (artifact slots), its life points and the paid rescues,
// inside a maze or out of one. On every seat grant ("joined") the relay
// stamps it absolutely into the room (kit{seat, pack, hp, rescue}, a zero
// kit too: it overwrites a stale snapshot and ends the rescue's safe
// window). The agreed mission reports ("report") change it: a pack report
// {k:"pack", seat, pack, hp} sets pack and hp absolutely, after checkPack
// (a death is a pack report with pack []); spent takes one rescue (a spent
// artifact is in the next pack report). A capped report (a give the world
// cut) changes nothing here: the cut stays in the kit, no refund
// (pre-flight F19; the next kit stamp gives it).
/* Ids: a kit is keyed by the player id the wallets use (ws.cid). A report
   names a seat; its player is the seat's live socket, else the seat's
   last identity (r.seatCid, OwnerCommands.noteSeatCid). Each change goes
   to the store as one {k:"kit"} op without waiting (pre-flight F11; a
   failure is logged). kitOf answers null for a player with no kit, as
   PlayerMove's kits collaborator expects (moveKit: memory only, its own
   commit writes the store). A stored kit of before the artifacts
   ({bombs, rescue}) is read through upgradeKit (record-upgrade.cjs). */
"use strict";

const { itemOf, ZERO_KIT, addGive, copyKit } = require("./shop-items.cjs");
const { checkPack } = require("./pack-check.cjs");
const { CATALOG } = require("../../src/plugins/artifacts/catalog.js");
const { upgradeKit } = require("../world/record-upgrade.cjs");
const { hasMission } = require("./mission-rooms.cjs");
const { SeatMarks } = require("./seat-marks.cjs");
const { kitClearIn } = require("./base-holds.cjs");
const { SeatSince } = require("./seat-since.cjs");
const { fresh } = require("../../src/plugins/artifacts/pack.js");

const logErr = (e) => console.log("[магазин] записът на комплект не мина — " + e.message);
const isCount = (n) => Number.isSafeInteger(n) && n >= 0;
const isEmpty = (kit) => kit.pack.length === 0 && kit.hp === ZERO_KIT.hp && kit.rescue === 0;
// a kit the book may hold: pack and hp through checkPack, rescue a count
const cleanKit = (kit) => ({ ...checkPack(CATALOG, kit.pack, kit.hp),
                             rescue: isCount(kit.rescue) ? kit.rescue : 0 });
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
// by "the kit is empty": memory keeps no entry for it
const KEEP = {
  true:  (book, pid) => { book.delete(pid); },
  false: (book, pid, kit) => { book.set(pid, kit); },
};
// by the ware's kit field: how `take` lowers it
const TAKE = {
  pack: () => 0,
  rescue: (book, pid, kit, n) => {
    const took = Math.min(n, kit.rescue);
    book.save(pid, { ...kit, rescue: kit.rescue - took });
    return took;
  },
};
// the player of seat `seat` of room r, or null
const cidAt = (r, seat) => (r.players && r.players[seat] && r.players[seat].cid) ||
                           (r.seatCid && r.seatCid[seat]) || null;

class KitBook {
  constructor({ store, events, stamps, registry, queries, onStoreErr = logErr }) {
    this.store = store;             // the store port (commit)
    this.stamps = stamps;           // RoomStamps (stamp)
    this.registry = registry;       // RoomRegistry (values), pre-flight F13
    this.queries = queries;         // SeatQueries (seatLive), pre-flight F13
    this.onStoreErr = onStoreErr;   // e -> a failed write's log line
    this.book = new Map();          // pid -> {pack, hp, rescue}, never an empty one
    // economy T9/T10 fix (ruling 1b; shared in T11): per round, the seats
    // whose hero is KNOWN to hold no paid kit (seat-marks.cjs)
    // (T16: a woken round reads its base snapshot, base-holds.cjs)
    this.zeroSeats = new SeatMarks(kitClearIn);
    // artifacts T10 fix 1: per round, the tick each seat's current player
    // starts at (a pack report of an earlier tick is the previous player's)
    this.since = new SeatSince();
    // the agreed reports this book acts on; any other kind (capped too,
    // F19: the cut stays in the kit) is not its own
    this.REPORTS = {
      spent: (r, e) => { this.take(cidAt(r, e.seat), e.item, 1); },
      pack: (r, e, tick) => { this.setPack(r, e, tick); },
    };
    events.on("joined", (j) => this.onJoined(j));
    events.on("report", (rep) => this.onReport(rep));
  }

  // the stored kits ({pid: kit}, store.loadKits; an old {bombs, rescue}
  // upgraded), at the start
  load(map) {
    this.book = new Map();
    for (const [pid, kit] of Object.entries(map || {}))
      if (isObj(kit)) this.keep(pid, cleanKit(upgradeKit(kit)));
  }

  // pid's kit (a copy), or null when it has none
  kitOf(pid) {
    const kit = this.book.get(pid);
    return kit ? copyKit(kit) : null;
  }

  // pid's kit plus a give {type, count} (into the pack, capped) or
  // {rescue} (shop-items.cjs giveOf), written to the store
  add(pid, give) {
    if (!pid || !isObj(give)) return;
    this.save(pid, addGive(this.kitOf(pid) || ZERO_KIT, give));
  }

  // an agreed {k:"pack", seat, pack, hp} of `tick`: the seat's player's
  // pack and hp are the world's (checked), absolutely; the seat is no
  // longer known zero (a floor pickup changed the hero outside the book).
  // Fix 1: only in a mission room (as onJoined / giveAt: no other room
  // stamps the kit, so its hero is not the book's), and only a report of
  // the seat's current player (SeatSince: not of a tick before its join)
  setPack(r, e, tick) {
    if (!hasMission(r) || !this.since.owns(r, e.seat, tick)) return;
    const pid = cidAt(r, e.seat);
    this.zeroSeats.set(r, e.seat, false);
    if (!pid) return;
    const { pack, hp } = checkPack(CATALOG, e.pack, e.hp);
    const kit = this.kitOf(pid) || copyKit(ZERO_KIT);
    this.save(pid, { pack, hp, rescue: kit.rescue });
  }

  // one piece of `type` out of pid's pack (ghost-command Task 4, the bait):
  // {type, left, hp} of that piece (the last piece of a slot: the slot's own
  // wear; else a fresh one), written to the store; null when pid has none
  takeOne(pid, type) {
    const kit = pid ? this.kitOf(pid) : null;
    const i = kit ? kit.pack.findIndex((s) => s.type === type && s.count > 0) : -1;
    if (i < 0) return null;
    const s = kit.pack[i];
    const piece = { type, ...(s.count === 1 ? { left: s.left, hp: s.hp } : fresh(CATALOG, type)) };
    s.count -= 1;
    if (s.count === 0) kit.pack.splice(i, 1);
    this.save(pid, kit);
    return piece;
  }

  // PlayerMove (economy Task 8): `from`'s kit is gone, `to` has `kit`; in
  // memory only (the mover's commit writes the store)
  moveKit(from, to, kit) {
    this.book.delete(from);
    this.keep(to, kit);
  }

  // a live seat of pid -> {r, seat}, or null (any room)
  seatOf(pid) {
    for (const r of this.registry.values())
      for (let i = 0; i < r.N; i++)
        if (this.queries.seatLive(r, i) && r.players[i].cid === pid) return { r, seat: i };
    return null;
  }

  // "joined": the seat gets the kit of its player, absolutely — only in a
  // mission room (hasMission: no other room applies kit), and a zero kit
  // only where the hero may be stale (not known zero)
  onJoined({ r, seat, cid }) {
    if (!hasMission(r) || !r.cmds) return;
    const kit = this.kitOf(cid) || ZERO_KIT, zero = isEmpty(kit);
    if (zero && this.zeroSeats.has(r, seat)) { this.markJoin(r, seat); return; }
    const at = this.stamps.stamp(r, seat, { k: "kit", seat, ...copyKit(kit) });
    this.zeroSeats.set(r, seat, zero && at !== null);
    this.since.mark(r, seat, at);
  }

  // fix 1: a known-zero join stamps nothing; its player starts where a
  // stamp would land (RoomStamps.tickOf)
  markJoin(r, seat) {
    this.since.mark(r, seat, this.stamps.tickOf(r));
  }

  // a give{seat, type, count} or give{seat, rescue} stamped on seat `seat` of r (Shop) -> the
  // tick it lands at, or null: none outside a mission room (the ware stays
  // in the kit: an out-of-maze buy). The seat is no longer known zero.
  giveAt(r, seat, give) {
    if (!hasMission(r) || !r.cmds) return null;
    this.zeroSeats.set(r, seat, false);
    return this.stamps.stamp(r, seat, { k: "give", seat, ...give });
  }

  // "report" {r, tick, e}: the kinds of REPORTS lower a kit
  onReport({ r, tick, e }) {
    if (Object.hasOwn(this.REPORTS, e.k)) this.REPORTS[e.k](r, e, tick);
  }

  // up to n rescues off pid's kit -> how many it had to give; a pack
  // ware is not taken here (its spending is in the next pack report)
  take(pid, item, n) {
    const it = itemOf(item), kit = pid ? this.kitOf(pid) : null;
    if (!it || !kit || !Number.isSafeInteger(n) || n <= 0) return 0;
    return TAKE[it.field](this, pid, kit, n);
  }

  keep(pid, kit) {
    const k = copyKit(kit);
    KEEP[isEmpty(k)](this.book, pid, k);
  }

  save(pid, kit) {
    this.keep(pid, kit);
    this.store.commit([{ k: "kit", pid, kit: copyKit(kit) }]).catch(this.onStoreErr);
  }
}

module.exports = { KitBook, cidAt };
