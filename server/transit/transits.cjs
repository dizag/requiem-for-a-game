// transits.cjs — Transits: what the owner of a maze hears about the seats
// that came into it (an attack's alert, a paid transit, its truce off, its
// end), the transit's settlement, the wallet's earned points, and toCid
// (every socket of an identity).
/* World-map Task 9 (R12, R14). A transit that paid (ws.paid) and got a
   live seat is kept on r.transits (seat -> {cid, owner, off?}) and told
   to the maze's owner; one that got no seat has its fee given back.
   endTransit emits "transitEnded" (r, seat) at the spot where the queued
   commands aimed at the seat die (the composition root drops them), so
   this class never refers to the XC code. seatAttacks/attackersIn are
   Conquest's (Task 8), passed in as functions. */
"use strict";
const Wallet = require("../../relay-wallet.cjs");

class Transits {
  constructor({ wallets, records, homes, knowledge, events, timeline, seatAttacks, attackersIn,
                tagOf, clients }) {
    this.wallets = wallets;         // relay-wallet.cjs createWallets
    this.records = records;         // MazeRecords (ownedRec)
    this.homes = homes;             // HomeSquares (homes.grid)
    this.knowledge = knowledge;     // MapKnowledge (addKnown, pushMap)
    this.events = events;           // RelayEvents ("transitEnded", "transitPaid")
    this.timeline = timeline;       // RoomTimeline (pushLog)
    this.seatAttacks = seatAttacks; // (r, i) -> the seat came in as an attack
    this.attackersIn = attackersIn; // r -> the live attacking seats
    this.tagOf = tagOf;             // cid -> its short log tag
    this.clients = clients;         // () -> the open sockets (any state)
  }

  // every socket of an identity: the lobby, any room, watching or seated
  toCid(cid, msg) {
    if (!cid) return;
    const out = JSON.stringify(msg);
    for (const c of this.clients()) if (c.cid === cid && c.readyState === 1) c.send(out);
  }
  // a seat entered a room by a join: the owner's alert (an attack), and
  // the square becomes known — the CID's map is pushed
  entered(r, ws) {
    this.alertOwner(r, ws);
    if (ws.room !== r || ws.idx < 0 || !r.sq || !ws.cid || !this.homes.grid) return;
    this.knowledge.addKnown(ws.cid, r.sq.x, r.sq.y);
    // everyone in the room: the map's seats give the newcomer its colour
    const cids = new Set([ws.cid]);
    for (const p of r.players || []) if (p && p.cid) cids.add(p.cid);
    for (const cid of cids) this.knowledge.pushMap(cid);
  }
  /* World-map Task 9 (R12, R14): the end of a join's turn. A transit that
     paid (ws.paid) and got a live seat is told to the maze's owner —
     {t:"transit", code, seat, label}, to all its sockets, never a CID; one
     that got no seat (refused, full, watching) has its fee given back. */
  settleTransit(ws) {
    const p = ws.paid;
    if (!p) return;
    delete ws.paid;
    const r = ws.room;
    const seated = !!r && !ws.watch && ws.idx >= 0 && r.players[ws.idx] === ws;
    if (!seated) {
      this.wallets.refund(ws.cid, p.to, p.fee, p.code);
      console.log("[stая " + p.code + "] транзит без място — таксата се връща");
      return;
    }
    r.transits = r.transits || new Map();
    r.transits.set(ws.idx, { cid: ws.cid, owner: p.to });
    this.events.emit("transitPaid", { cid: ws.cid, owner: p.to, fee: p.fee });   // Task 6: stats
    this.tellTransit(r, ws.idx, ws);
  }
  // the owner hears the transit on `seat` (seated now, or back on it)
  tellTransit(r, seat, ws) {
    const t = r.transits.get(seat);
    if (t.off) return;                // its truce is already off: nothing to unleash
    this.toCid(t.owner, { t: "transit", code: r.code, seat: seat, label: ws.nick || this.tagOf(t.cid) });
  }
  /* final review: the owner's truceOff for the transit on `seat` is
     stamped at `tick` — the owner hears it landed (its notice goes) */
  truceOffAt(r, seat, tick) {
    const t = r.transits ? r.transits.get(seat) : null;
    if (!t) return;
    t.off = true;
    this.toCid(t.owner, { t: "transitOff", code: r.code, seat: seat, tick: tick });
  }
  /* the transit on `seat` is over: it left (leave), went out (its resume
     window or away time ran out), another identity took the seat, or the
     room ended. A dropped socket is none of these — its seat waits. */
  endTransit(r, seat) {
    const t = r.transits ? r.transits.get(seat) : null;
    if (!t) return;
    r.transits.delete(seat);
    // re-review: a queued command aimed at it dies with it (owner: ok:false)
    this.events.emit("transitEnded", r, seat);
    this.toCid(t.owner, { t: "transitEnd", code: r.code, seat: seat });
  }
  endTransits(r) {
    if (r.transits) for (const seat of Array.from(r.transits.keys())) this.endTransit(r, seat);
  }
  // the map of the square `code`; undefined for a room with no square
  mapOf(code) {
    const grid = this.homes.grid, sq = grid ? grid.byCode(code) : null;
    return sq ? sq.form : undefined;
  }
  /* {t:"earned", code, score}: the points of a stay in room `code` (a room
     this socket sat in, once per stay) go to its CID's wallet — at most
     WALLET_EARN_MAX (final review: the score is the page's own word) */
  onEarned(ws, m) {
    const code = String(m.code), gain = Wallet.earnOf(m.score, this.mapOf(code));
    if (!ws.cid || !ws.stays || !ws.stays.has(code) || gain === null) return;
    ws.stays.delete(code);
    this.wallets.add(ws.cid, gain, "earned", code);
  }
  // Siege Task 18 (spec §7.2): a non-owner took a seat in an owned maze
  alertOwner(r, ws) {
    if (!this.records.ownedRec(r) || ws.room !== r || ws.cid === r.owner) return;
    if (ws.idx >= 0 && !this.seatAttacks(r, ws.idx)) return;
    const n = this.attackersIn(r);
    this.toCid(r.owner, { t: "alert", code: r.code, n: n });
    this.knowledge.pushMap(r.owner);   // its squares' `attackers` (a reloaded page shows the frame)
    this.timeline.pushLog(r, { q: ++r.seq, t: "ALERT", n: n });
  }
}

module.exports = { Transits };
