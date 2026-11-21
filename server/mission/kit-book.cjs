// kit-book.cjs — KitBook: every player's paid kit {bombs, rescue} on the
// relay (economy plan, Task 9). The kit is what the player has bought and
// not yet spent, inside a maze or out of one. On every seat grant
// ("joined") the relay stamps it absolutely into the room (kit{seat,
// bombs, rescue}, a zero kit too: it overwrites a stale snapshot and ends
// the rescue's safe window). The agreed mission reports ("report") lower
// it: spent takes one item. A capped report (a give the world cut) changes
// nothing here: the cut stays in the kit, no refund (pre-flight F19; bought
// items travel with the player, the next kit stamp gives them).
/* Ids: a kit is keyed by the player id the wallets use (ws.cid). A report
   names a seat; its player is the seat's live socket, else the seat's
   last identity (r.seatCid, OwnerCommands.noteSeatCid). Each change goes
   to the store as one {k:"kit"} op without waiting (pre-flight F11; a
   failure is logged). kitOf answers null for a player with no kit, as
   PlayerMove's kits collaborator expects (moveKit: memory only, its own
   commit writes the store). */
"use strict";

const { itemOf, ZERO_KIT } = require("./shop-items.cjs");
const { hasMission } = require("./mission-rooms.cjs");
const { SeatMarks } = require("./seat-marks.cjs");
const { kitClearIn } = require("./base-holds.cjs");

const logErr = (e) => console.log("[магазин] записът на комплект не мина — " + e.message);
const isCount = (n) => Number.isSafeInteger(n) && n >= 0;
const isEmpty = (kit) => kit.bombs === 0 && kit.rescue === 0;
// by "the kit is empty": memory keeps no entry for it
const KEEP = {
  true:  (book, pid) => { book.delete(pid); },
  false: (book, pid, kit) => { book.set(pid, kit); },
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
    this.book = new Map();          // pid -> {bombs, rescue}, never an empty one
    // economy T9/T10 fix (ruling 1b; shared in T11): per round, the seats
    // whose hero is KNOWN to hold no paid kit (seat-marks.cjs)
    // (T16: a woken round reads its base snapshot, base-holds.cjs)
    this.zeroSeats = new SeatMarks(kitClearIn);
    // the agreed reports this book acts on; any other kind (capped too,
    // F19: the cut stays in the kit) is not its own
    this.REPORTS = {
      spent: (r, e) => { this.take(cidAt(r, e.seat), e.item, 1); },
    };
    events.on("joined", (j) => this.onJoined(j));
    events.on("report", (rep) => this.onReport(rep));
  }

  // the stored kits ({pid: {bombs, rescue}}, store.loadKits), at the start
  load(map) {
    this.book = new Map();
    for (const [pid, kit] of Object.entries(map || {})) this.keep(pid, kit);
  }

  // pid's kit (a copy), or null when it has none
  kitOf(pid) {
    const kit = this.book.get(pid);
    return kit ? { bombs: kit.bombs, rescue: kit.rescue } : null;
  }

  // pid's kit plus {bombs, rescue} (each a count >= 0), written to the store
  add(pid, { bombs = 0, rescue = 0 }) {
    if (!pid || !isCount(bombs) || !isCount(rescue)) return;
    const kit = this.kitOf(pid) || ZERO_KIT;
    this.save(pid, { bombs: kit.bombs + bombs, rescue: kit.rescue + rescue });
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
    if (zero && this.zeroSeats.has(r, seat)) return;
    const at = this.stamps.stamp(r, seat, { k: "kit", seat, bombs: kit.bombs, rescue: kit.rescue });
    this.zeroSeats.set(r, seat, zero && at !== null);
  }

  // a give{seat, bombs, rescue} stamped on seat `seat` of r (Shop) -> the
  // tick it lands at, or null: none outside a mission room (the ware stays
  // in the kit: an out-of-maze buy). The seat is no longer known zero.
  giveAt(r, seat, give) {
    if (!hasMission(r) || !r.cmds) return null;
    this.zeroSeats.set(r, seat, false);
    return this.stamps.stamp(r, seat, { k: "give", seat, ...give });
  }

  // "report" {r, tick, e}: the kinds of REPORTS lower a kit
  onReport({ r, e }) {
    if (Object.hasOwn(this.REPORTS, e.k)) this.REPORTS[e.k](r, e);
  }

  // up to n of `item` off pid's kit -> how many it had to give
  take(pid, item, n) {
    const it = itemOf(item), kit = pid ? this.kitOf(pid) : null;
    if (!it || !kit || !Number.isSafeInteger(n) || n <= 0) return 0;
    const took = Math.min(n, kit[it.field]);
    kit[it.field] -= took;
    this.save(pid, kit);
    return took;
  }

  keep(pid, kit) {
    const k = { bombs: kit.bombs, rescue: kit.rescue };
    KEEP[isEmpty(k)](this.book, pid, k);
  }

  save(pid, kit) {
    this.keep(pid, kit);
    this.store.commit([{ k: "kit", pid, kit: { bombs: kit.bombs, rescue: kit.rescue } }])
      .catch(this.onStoreErr);
  }
}

module.exports = { KitBook, cidAt };
