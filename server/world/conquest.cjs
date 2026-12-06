// conquest.cjs — Conquest: a maze changes hands. The ghost count a siege
// room keeps (pinGhosts), the seats that came in as an attack (seatAttacks,
// attackersIn), the two win paths (a grey maze won, an owned maze taken)
// and the loser's new home square (starterFor).
/* The two win paths stay apart (spec: no merge into one handOver): each
   keeps its own order of messages, log entries and console lines.
   - winGrey: the "conquered" outcome; on a grey square the record is made
     and the square goes to the winner: lost, then STARTER, then owned.
   - winOwned: the "owner:" outcome; the record moves with the owner:
     OWNER, then lost, owned, then STARTER only when the maze has a record.
   The lost/owned notices to every socket of an identity are emitted as
   "tellCid" (cid, msg) on RelayEvents: Transits (which owns toCid) is built
   after this class and takes its seatAttacks/attackersIn, so it is the
   higher one and subscribes in the composition root (synchronous, so the
   order is today's). seatLive is SeatQueries' (Task 9), passed in as a
   function by the composition root. */
"use strict";
const { cellOf } = require("./home-squares.cjs");
const { onSquare } = require("./maze-records.cjs");

class Conquest {
  constructor({ records, homes, knowledge, timeline, events, seatLive, notAttack, tagOf,
                roomMaps, createWorld }) {
    this.records = records;         // MazeRecords
    this.homes = homes;             // HomeSquares (homes.grid set by its load)
    this.knowledge = knowledge;     // MapKnowledge (addKnown, pushKnowers)
    this.timeline = timeline;       // RoomTimeline (pushLog)
    this.events = events;           // RelayEvents ("tellCid"; Task 6: mazeWon, mazeLost, defended)
    this.seatLive = seatLive;       // (r, i) -> the seat's socket is live
    this.notAttack = notAttack;     // Set of the seat kinds that are not an attack
    this.tagOf = tagOf;             // cid -> its short log tag
    this.roomMaps = roomMaps;       // RoomMaps (geoOf)
    this.createWorld = createWorld; // the core's createWorld
  }

  /* Siege Task 12 / world-map Task 7 (R4): a conquest room of SIEGE_SEATS
     seats keeps the ghost count of the 1-seat world of its rules and seed;
     it travels in worldOpts, so the page and every catch-up build the same
     world. */
  pinGhosts(r) {
    const wo = Object.assign({}, r.worldOpts);
    delete wo.owned; delete wo.ghosts; delete wo.nHeroes;
    const cw = this.createWorld({ ...wo, ...this.roomMaps.geoOf(r.map), plugins: r.pluginSet,
                                  seed: r.seed >>> 0, mode: "conquest" });
    r.worldOpts = Object.assign({}, r.worldOpts, { ghosts: cw.cq.start.n0 });
  }
  // the live seats of a room that are not its owner's identity, and came
  // in as an attack (world-map Task 8: a transit, enter or own seat is not)
  seatAttacks(r, i) { return !this.notAttack.has((r.seatHow || [])[i]); }
  attackersIn(r) {
    let n = 0;
    for (let i = 0; i < r.N; i++)
      if (this.seatLive(r, i) && r.players[i].cid !== r.owner && this.seatAttacks(r, i)) n++;
    return n;
  }
  /* containers-login Task 6: a seat went out ("seatOut"); when it was the
     last attacker in an owned maze, its owner defended it ("defended").
     Review fix 1: an attacker away (cut, or in its resume window: waiting
     in r.pending, not live) is still in the siege — it may come back */
  noteOut({ r, seat, cid }) {
    if (!r.owner || cid === r.owner || !this.records.ownedRec(r) || !this.seatAttacks(r, seat)) return;
    if (this.attackersIn(r) === 0 && this.attackersAway(r) === 0)
      this.events.emit("defended", { cid: r.owner, code: r.code });
  }
  attackersAway(r) {
    let n = 0;
    for (const [s, pd] of (r.pending || [])) if (pd.cid && pd.cid !== r.owner && this.seatAttacks(r, s)) n++;
    return n;
  }
  // every live seat of the room that is that identity hears it owns the maze
  owned(r, cid) {
    for (const p of r.players)
      if (p && p.readyState === 1 && p.cid && p.cid === cid)
        p.send(JSON.stringify({ t: "owned", tick: r.ownedAt }));
  }
  /* the loser with no square left gets a new starter (world-map Task 6:
     first vacated, then a new spot — grid.place: a new square, its own seed
     and code; phase A again) */
  starterFor(cid, r) {
    if (this.homes.grid.ownedBy(cid).length !== 0) return;
    const ns = this.homes.placeHome(cid);
    this.timeline.pushLog(r, { q: ++r.seq, t: "STARTER", кому: this.tagOf(cid), x: ns.x, y: ns.y });
  }

  /* the "conquered" outcome: the winner is the finisher's seat identity
     (seat; null = the creator), known (settleO refused it otherwise) */
  winGrey(r, seat, tick, h, winner) {
    if (!r.owner) {
      r.owner = winner;
      if (seat !== null) r.ownerSeat = seat;
      r.ownedAt = tick;
      r.ownedHash = h;
      this.timeline.pushLog(r, { q: ++r.seq, t: "CONQUERED", tick: tick, hash: h });
      console.log("[stая " + r.code + "] завладяна на тик " + tick);
    }
    /* I1: собствеността оцелява закриването на стаята. Siege Task 18:
       it is the maze's record (by code). World-map Task 6: the record sits
       on the room's square (this generation of it, still the owner's,
       with no record yet) and goes to the store. */
    const homes = this.homes, records = this.records, knowledge = this.knowledge;
    const sq = r.sq ? homes.grid.at(r.sq.x, r.sq.y) : null;
    if (r.owner && sq && sq.gen === r.sq.gen && !records.recAt(sq) && !records.has(r.code)) {
      /* World-map Task 7 (R5): anyone may win a grey maze — the square
         goes to the winner; its player hears lost and, with no square
         left, gets a new starter (the lost-maze path below) */
      const was = sq.owner;
      if (was !== r.owner) {
        homes.grid.give(sq.x, sq.y, r.owner);
        homes.saveGrid();
        if (r.creator !== r.owner) {
          const nk = r.seatNick && r.seatNick[r.ownerSeat];
          r.host = nk || this.tagOf(r.owner); r.name = r.host + " maze";
        }
      }
      const baseOpts = Object.assign({}, r.worldOpts || {});
      delete baseOpts.owned; delete baseOpts.ghosts; delete baseOpts.nHeroes;
      let ghosts;
      if (r.rules) try {
        ghosts = (r.worldOpts && r.worldOpts.ghosts !== undefined) ? r.worldOpts.ghosts
          : this.createWorld({ ...baseOpts, ...this.roomMaps.geoOf(r.map), plugins: r.pluginSet,
                               seed: r.seed >>> 0, mode: "conquest" }).cq.start.n0;
      } catch (e) { ghosts = undefined; }
      records.putRec({ code: r.code, cid: r.owner, ownerSeat: r.ownerSeat, seed: r.seed,
               ownedAt: r.ownedAt, ownedHash: r.ownedHash, snap: null,
               rules: ghosts === undefined ? undefined : r.rules,
               plugins: r.plugins, pluginSet: r.pluginSet, baseOpts: baseOpts,
               ghosts: ghosts, map: r.map || "",
               label: r.host || this.tagOf(r.owner), x: sq.x, y: sq.y });
      knowledge.addKnown(r.owner, sq.x, sq.y);
      knowledge.pushAll();          // world-map Task 8: the map changed (every map shows owners)
      console.log("[свят] квадрат " + cellOf(sq.x, sq.y) + " завладян — запис " + r.code);
      this.events.emit("mazeWon", { cid: r.owner, code: r.code, x: sq.x, y: sq.y, from: null });
      if (was && was !== r.owner) {
        this.events.emit("tellCid", was, { t: "lost", code: r.code });
        this.events.emit("mazeLost", { cid: was, code: r.code, x: sq.x, y: sq.y });
        this.starterFor(was, r);
        console.log("[stая " + r.code + "] чужд спечели сивия лабиринт (седалка " + r.ownerSeat + ")");
      }
    }
    this.owned(r, r.owner);
  }

  /* the "owner:" outcome past its gates: the seat's identity cid takes the
     maze. Siege Task 18 (spec §7.2): the maze changes hands with the room —
     its record moves with r.owner/r.ownerSeat (one step). */
  winOwned(r, seat, tick, cid) {
    const homes = this.homes, records = this.records, knowledge = this.knowledge;
    const was = r.owner, rec = records.ownedRec(r);
    if (r.owner !== cid) r.ownedAt = tick;
    r.ownerSeat = seat;
    r.owner = cid;
    this.timeline.pushLog(r, { q: ++r.seq, t: "OWNER", seat: seat, tick: tick });
    if (rec) {
      rec.cid = cid; rec.ownerSeat = seat; rec.ownedAt = r.ownedAt;
      const nk = r.seatNick && r.seatNick[seat];
      rec.label = nk || this.tagOf(cid);
      r.host = rec.label; r.name = rec.label + " maze";
      // World-map Task 6: the square goes with its record
      if (onSquare(rec)) {
        homes.grid.give(rec.x, rec.y, cid);
        homes.saveGrid();
        knowledge.addKnown(cid, rec.x, rec.y);
      }
      records.saveRec(rec);
      if (onSquare(rec) && was !== cid) knowledge.pushAll();   // Task 8: every map shows owners
    }
    if (was === cid) { this.owned(r, cid); return; }
    // every tab of the old identity hears it lost the maze; the new one
    // hears it owns it, wherever it is (lobby, this room, another room)
    if (was) this.events.emit("tellCid", was, { t: "lost", code: r.code });
    this.events.emit("tellCid", cid, { t: "owned", tick: r.ownedAt, code: r.code });
    const where = { code: r.code, x: rec ? rec.x : undefined, y: rec ? rec.y : undefined };
    this.events.emit("mazeWon", { cid, ...where, from: was || null });
    if (was) this.events.emit("mazeLost", { cid: was, ...where });
    if (rec && was) this.starterFor(was, r);
    console.log("[stая " + r.code + "] лабиринтът смени собственика (седалка " + seat + ")");
  }
}

module.exports = { Conquest };
