// mission-carry.cjs — MissionCarry: a mission package moves with its
// carrier (economy plan, Task 11). It acts only on what every live seat
// agreed ("report", MissionReports: on a dissent nothing arrives and the
// package stays where the relay last knew it) and on the relay's own
// seat events:
//   pkgPlaced   the stamped pkgPlace landed: MissionBook.placed;
//   pkgTaken    the floor package at (x, y) is carried by the seat's player;
//               the taker's window {t:"mission", id, dest:{x,y,label},
//               reward, left (ms)}. One package at a time (owner
//               2026-12-06): the core lets only a free-handed hero take, so
//               a carrier walks over a second one. A take by a player the
//               book already has carrying in this seat (its carry stamp had
//               not landed yet) keeps the first: the second goes back to its
//               cell (pkgPlace), no window, nothing "gone";
//   pkgDropped  the seat's package lies at (x, y) (a death, or the relay's
//               pkgDrop); x = -1: no free cell, the mission ends "noRoom";
//   carried     carry 1 landed on the seat: nothing more (the carry stamp
//               already says where the mission is);
//   atGoal      (owner 2026-12-06) the carrier stood on the goal cell of
//               the destination (mission-goal.cjs picks it; the carry
//               stamp in that room names it, gx/gy): not the carrier's own
//               maze -> delivered (wallets.add reason "mission", carry 0,
//               {t:"mission", id, paid});
//   seatOut     (alive) a carrier left: "hand" for handMs — only
//               the portal hop (pre-flight F6: seatOut already ends the
//               resume window); MissionSweep then drops it (handOver);
//               the hero left behind gets carry 0 (final review M5);
//   joined      carry{seat, on, gx?, gy?} absolutely (the goal cell in the
//               destination) (F7, T11 ruling: on = 1 when the
//               player holds a mission, a 0 only where the seat is not known
//               clear this round, SeatMarks); the code's lost missions are
//               placed again (pkgPlace on a "." cell of the map); commands
//               the code missed while it slept are stamped (`later`); a
//               round on a snapshot first sets its parcels against the
//               book (wake-parcels.cjs, final review I2);
//   roomWiped   its floor packages are lost (placed on its next join).
// Market T6: holdAtMarket(cid) — a package in hand stays in hand at a
// market (handUntil null: MissionSweep never drops it).
/* States beyond the book's four: "drop" = the relay stamped pkgDrop{seat}
   and waits for its pkgDropped (cid null: the carrier no longer holds it).
   A package report the relay has no mission for (an expired one still in
   flight) clears the package: pkgClear, room-wide. Every room-wide stamp
   reads its target from the command (pre-flight F8). Nothing waits on the
   store (F11): MissionBook and the wallet write fire-and-forget. */
"use strict";

const { hasMission } = require("./mission-rooms.cjs");
const { floorCells } = require("./mission-spawn.cjs");
const { cidAt } = require("./kit-book.cjs");
const { SeatMarks } = require("./seat-marks.cjs");
const { carryClearIn } = require("./base-holds.cjs");
const { WakeParcels } = require("./wake-parcels.cjs");
const { MissionGoal } = require("./mission-goal.cjs");

const NO_CELL = -1;
const ON = 1, OFF = 0;
const sameSq = (a, b) => !!a && !!b && a.x === b.x && a.y === b.y;
const gone = (id) => ({ t: "mission", id, gone: true });
const ON_FLOOR = { cid: null, seat: null, handUntil: null };
// the order pkgDropped looks for the seat's mission: a stamped drop first
const DROP_ORDER = { drop: 0, carried: 1 };

class MissionCarry {
  constructor({ book, stamps, wallets, homes, knowledge, registry, events, send, handMs, clock, rand,
                maps }) {
    this.book = book;               // MissionBook
    this.stamps = stamps;           // RoomStamps (stamp)
    this.wallets = wallets;         // relay-wallet.cjs createWallets (add)
    this.homes = homes;             // HomeSquares (grid.at)
    this.knowledge = knowledge;     // MapKnowledge (whoseOf, labelOf, ownerOf)
    this.registry = registry;       // RoomRegistry (get)
    this.events = events;           // RelayEvents ("delivered": clans part 1)
    this.send = send;               // (cid, msg) -> every socket of cid (transits.toCid)
    this.handMs = handMs;           // MISSION_HAND_MS (relay-numbers.cjs): the hand window
    this.clock = clock;             // { now }
    this.rand = rand;               // () -> [0, 1)
    this.maps = maps;               // RoomMaps (mapOnlyOf)
    this.clear = new SeatMarks(carryClearIn);   // per round: the seats known to carry nothing
    this.later = new Map();         // code -> commands to stamp on its next join
    this.wake = new WakeParcels({ book, stamps });   // final review I2: a base's parcels vs the book
    this.goal = new MissionGoal({ book, maps, rand });    // the destination's goal cell
    this.REPORT = {
      pkgPlaced: (r, e) => this.placed(r, e),
      pkgTaken: (r, e) => this.taken(r, e),
      pkgDropped: (r, e) => this.dropped(r, e),
      atGoal: (r, e) => this.atGoal(r, e),
    };
    this.EVENT = {
      seatOut: (e) => this.seatOut(e),
      joined: (e) => this.joined(e),
      roomWiped: (e) => this.roomWiped(e),
    };
    // by "the carrier stands on the goal, in the destination, not their own
    // maze"; not: nothing (a late report must not undo a later hand-over)
    this.ARRIVED = {
      true:  (r, m, seat, cid) => this.deliver(r, m, seat, cid),
      false: () => {},
    };
    // a take by "this room is the destination": the goal cell is stamped
    this.AIM = {
      true:  (r, m, seat) => this.stamps.stamp(r, null, { k: "carry", seat, on: ON, ...this.goal.argsFor(r, m) }),
      false: () => {},
    };
    // pkgTaken by "the book has this seat's player carrying already"
    this.TAKE = {
      true:  (r, e, m) => this.putBack(r, e, m),
      false: (r, e, m, cid) => this.takeFirst(r, e, m, cid),
    };
    // pkgDropped by "the core found no free cell"
    this.DROPPED = {
      true:  (r, m) => this.book.end(m.id, "noRoom"),
      false: (r, m, e) => this.book.set(m.id, { where: "floor", code: r.code, cell: { x: e.x, y: e.y },
                                                ...ON_FLOOR }),
    };
    // MissionSweep: what an expired mission leaves in its room, by where
    this.EXPIRE = {
      // final review I2: not placed yet (a dissent on pkgPlaced): its hint
      floor: (m) => { const c = m.cell || m.hint; if (c) this.stampIn(m.code, { k: "pkgClear", x: c.x, y: c.y }); },
      carried: (m) => this.stampIn(m.code, { k: "carry", seat: m.seat, on: OFF }),
      hand: () => {},       // the seat is out: its next joiner gets carry 0 (not known clear)
      drop: () => {},       // its pkgDropped finds no mission: cleared then
      lost: () => {},       // in no room
      market: () => {},     // posted at a market: no room holds it
    };
    events.on("report", (rep) => this.onReport(rep));
    for (const [name, fn] of Object.entries(this.EVENT)) events.on(name, fn);
  }

  // "report" {r, tick, e}: the package kinds of REPORT (the book loaded)
  onReport({ r, e }) {
    if (this.book.loaded && Object.hasOwn(this.REPORT, e.k)) this.REPORT[e.k](r, e);
  }

  placed(r, e) {
    if (!this.book.placed(r.code, e)) this.clearOrphan(r, e.x, e.y);
  }

  taken(r, e) {
    const cid = cidAt(r, e.seat);
    if (!cid) return;
    this.mark(r, e.seat, false);                         // the hero carries now
    const prev = this.book.carriedBy(cid);
    const holds = !!prev && prev.where === "carried" && prev.code === r.code && prev.seat === e.seat;
    this.TAKE[holds](r, e, this.book.onFloor(r.code, e.x, e.y), cid);
  }
  takeFirst(r, e, m, cid) {
    if (!m) { this.takePhantom(r, e); return; }
    const held = this.book.set(m.id, { where: "carried", code: r.code, cell: null, cid, seat: e.seat,
                                       handUntil: null });
    this.tell(cid, m);
    this.AIM[this.isDest(r, held, cid)](r, held, e.seat);
  }
  // the carrier's window: where to, what for, how long is left
  tell(cid, m) {
    const label = this.knowledge.labelOf(this.squareOf(m.dest));
    this.send(cid, { t: "mission", id: m.id, dest: { x: m.dest.x, y: m.dest.y, label },
                     reward: m.reward, left: Math.max(0, m.until - this.clock.now()) });
  }
  // owner 2026-12-14: a reload loses the page's window; the home ask
  // brings it back to a carrier (carried or in hand)
  remind(cid) {
    const m = cid && this.book.loaded ? this.book.carriedBy(cid) : null;
    if (m) this.tell(cid, m);
  }
  // one mission per player, the first stays: the second lies on its cell
  // again (its pkgPlaced settles the cell; no stamp: lost, placed on the
  // room's next join). No mission on that cell: nothing to put back.
  putBack(r, e, m) {
    if (!m) return;
    const hint = { x: e.x, y: e.y };
    const at = this.stamps.stamp(r, null, { k: "pkgPlace", ...hint });
    this.book.set(m.id, at !== null ? { where: "floor", cell: null, hint, ...ON_FLOOR }
                                    : { where: "lost", cell: null, ...ON_FLOOR });
  }
  // final review I2: a package no mission lies on (a stale snapshot's): the
  // hero carries nothing the relay knows, and the cell holds nothing
  takePhantom(r, e) {
    this.carryOff(r, e.seat);
    this.clearOrphan(r, e.x, e.y);
  }

  dropped(r, e) {
    const m = this.book.find((o) => Object.hasOwn(DROP_ORDER, o.where) && o.code === r.code &&
                                    o.seat === e.seat)
                       .sort((a, b) => DROP_ORDER[a.where] - DROP_ORDER[b.where])[0];
    if (!m) { this.clearOrphan(r, e.x, e.y); return; }
    this.DROPPED[e.x === NO_CELL](r, m, e);
    if (m.cid) this.send(m.cid, gone(m.id));
  }

  atGoal(r, e) {
    const cid = cidAt(r, e.seat), m = cid ? this.book.carriedBy(cid) : null;
    if (m) this.ARRIVED[m.where === "carried" && m.code === r.code && m.seat === e.seat &&
                        this.isDest(r, m, cid)](r, m, e.seat, cid);
  }

  deliver(r, m, seat, cid) {
    if (!this.book.end(m.id, "delivered")) return;
    this.wallets.add(cid, m.reward, "mission", m.id);
    this.carryOff(r, seat);
    this.send(cid, { t: "mission", id: m.id, paid: m.reward });
    // clans: the delivered count, and the owner for the clan trial
    this.events.emit("delivered", { cid, id: m.id, owner: this.knowledge.ownerOf(this.squareOf(m.dest)) });
  }

  // a seat out alive: the carrier's package waits in hand for the next room
  seatOut({ r, seat, cid, dead }) {
    if (dead || !this.book.loaded) return;   // a death drops it in the core (pkgDropped)
    const m = this.book.carriedBy(cid);
    if (!m || m.where !== "carried" || m.code !== r.code || m.seat !== seat) return;
    this.book.set(m.id, { where: "hand", handUntil: this.clock.now() + this.handMs });
    // final review M5: the hero left behind drops the carry flag (a pkgDrop
    // after the hand window still lays the package: the core drops it by
    // the seat, flag or not)
    this.carryOff(r, seat);
  }

  // Market T6: the player stepped onto a market — its package in hand
  // waits there with no clock (the sweep's hand rule needs a handUntil);
  // the next join carries it on (carryOn)
  holdAtMarket(cid) {
    const m = this.book.loaded ? this.book.carriedBy(cid) : null;
    if (m && m.where === "hand") this.book.set(m.id, { handUntil: null });
  }

  joined({ r, seat, cid }) {
    if (!this.book.loaded || !hasMission(r) || !r.cmds) return;
    this.stampLater(r);                      // first: a queued carry 0 never beats a fresh carry 1
    this.wake.onJoin(r);                     // a snapshot round: its parcels against the book
    this.carryOn(r, seat, cid);
    this.placeLost(r);
  }
  // carry{seat, on} absolutely; a held mission is carried in this room now
  carryOn(r, seat, cid) {
    const m = this.book.carriedBy(cid);
    if (!m && this.clear.has(r, seat)) return;
    const goal = m && this.isDest(r, m, cid) ? this.goal.argsFor(r, m) : {};
    const at = this.stamps.stamp(r, seat, { k: "carry", seat, on: m ? ON : OFF, ...goal });
    this.clear.set(r, seat, !m && at !== null);
    if (m && at !== null) this.book.set(m.id, { where: "carried", code: r.code, seat, handUntil: null });
  }
  // the commands this code missed while it slept (an expiry)
  stampLater(r) {
    const cmds = this.later.get(r.code);
    if (!cmds) return;
    const left = cmds.filter((c) => this.stamps.stamp(r, null, c) === null);
    if (left.length) this.later.set(r.code, left); else this.later.delete(r.code);
  }
  // the code's lost packages on distinct "." cells of its map (hints: the
  // sim's nearestFree settles each, its pkgPlaced names the hint)
  placeLost(r) {
    const lost = this.book.lostIn(r.code);
    if (!lost.length) return;
    const mo = this.maps.mapOnlyOf(r), cells = floorCells(mo && mo.layout);
    for (const m of lost) {
      if (!cells.length) return;
      const cell = cells.splice(Math.floor(this.rand() * cells.length), 1)[0];
      if (this.stamps.stamp(r, null, { k: "pkgPlace", x: cell.x, y: cell.y }) === null) return;
      this.book.set(m.id, { where: "floor", cell: null, hint: cell, ...ON_FLOOR });
    }
  }

  roomWiped({ code }) {
    if (!this.book.loaded) return;
    this.later.delete(code);
    for (const m of this.book.find((o) => o.code === code && (o.where === "floor" || o.where === "drop")))
      this.book.set(m.id, { where: "lost", cell: null, ...ON_FLOOR });
  }

  /* MissionSweep: the hand window passed. Room A running with a live
     seat: pkgDrop{seat} room-wide (its pkgDropped lays the package);
     else the mission is lost. Either way the carrier no longer holds it. */
  handOver(m) {
    const r = this.registry.get(m.code);
    const at = r && hasMission(r) ? this.stamps.stamp(r, null, { k: "pkgDrop", seat: m.seat }) : null;
    const patch = at !== null ? { where: "drop", cid: null, handUntil: null }
                              : { where: "lost", cell: null, ...ON_FLOOR };
    this.book.set(m.id, patch);
    if (m.cid) this.send(m.cid, gone(m.id));
  }
  // MissionSweep: the deadline passed — it ends wherever it is, nobody paid
  expire(m) {
    if (Object.hasOwn(this.EXPIRE, m.where)) this.EXPIRE[m.where](m);
    this.book.end(m.id, "expired");
    if (m.cid) this.send(m.cid, gone(m.id));
  }

  // c room-wide into room `code` now, else on its next join
  stampIn(code, c) {
    const r = this.registry.get(code);
    if (r && this.stamps.stamp(r, null, c) !== null) return;
    this.later.set(code, [...(this.later.get(code) || []), c]);
  }
  carryOff(r, seat) {
    if (this.stamps.stamp(r, null, { k: "carry", seat, on: OFF }) !== null) this.mark(r, seat, true);
  }
  clearOrphan(r, x, y) {
    if (x !== NO_CELL) this.stamps.stamp(r, null, { k: "pkgClear", x, y });
  }
  mark(r, seat, on) { if (r.cmds) this.clear.set(r, seat, on); }

  squareOf(sq) { return (this.homes.grid && this.homes.grid.at(sq.x, sq.y)) || sq; }
  // r is m's destination square and not the carrier's own maze
  isDest(r, m, cid) {
    return sameSq(r.sq, m.dest) && this.knowledge.whoseOf(this.squareOf(m.dest), cid) !== "mine";
  }
}

module.exports = { MissionCarry };
