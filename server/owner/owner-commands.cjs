// owner-commands.cjs — OwnerCommands: the owner's commands (XC, net §6.2).
// Who carries a queued command (the lowest live seat that is not its
// target), the hand to it (XR), its hold and TTL, its drop (the owner
// hears ok:false), its landing (stamped by the carrier or the relay), and
// each seat's last occupant (noteSeatCid).
/* SOLID split Task 7. seatLive and reserved are still closure functions of
   the relay, passed in (Task 9's Seats takes them over). A transit that
   ends (Transits emits "transitEnded") takes the commands aimed at its
   seat with it: this class subscribes in its constructor. */
"use strict";
const Xc = require("../../relay-xc.cjs");

class OwnerCommands {
  constructor({ transits, events, clock, xcHoldMs, xcTtl, cmdMax, seatLive, reserved, timeline,
                registry, sendX, relayOnly, nextXcId }) {
    this.transits = transits;       // Transits (truceOffAt, endTransit, tellTransit)
    this.events = events;           // RelayEvents ("transitEnded")
    this.clock = clock;             // { now, setTimeout, clearTimeout }
    this.xcHoldMs = xcHoldMs;       // XC_HOLD_MS (PAC_XC_HOLD)
    this.xcTtl = xcTtl;             // XC_TTL
    this.cmdMax = cmdMax;           // CMD_MAX: the biggest XC message
    this.seatLive = seatLive;       // (r, i) -> the seat plays now
    this.reserved = reserved;       // (r, s, ws) -> the owner's seat, kept for its identity
    this.timeline = timeline;       // RoomTimeline (pushLog, revivalTick)
    this.registry = registry;       // RoomRegistry (get)
    this.sendX = sendX;             // (r, tick, seat, c, but) -> the relay's own X to the room
    this.relayOnly = relayOnly;     // c -> a command only the relay may stamp
    this.nextXcId = nextXcId;       // () -> a new XC id, unique per relay process
    // what a stamped XC tells besides its X (one row per command kind)
    this.XC_LANDED = {
      truceOff: (r, e, tick) => this.transits.truceOffAt(r, e.target, tick),
    };
    // re-review: a queued command aimed at an ended transit dies with it
    // (owner: ok:false)
    events.on("transitEnded", (r, seat) => {
      if (r.xc) for (const e of Xc.aimedAt(r.xc.values(), seat)) this.dropXC(r, e);
    });
  }

  // net §6.2: the carrier is the lowest live seat
  carrierOf(r) {
    for (let i = 0; i < r.N; i++) if (this.seatLive(r, i)) return r.players[i];
    return null;
  }
  /* world-map final review: an XC's carrier is the lowest live seat that is
     not the command's target (e.target, relay-xc.cjs) — a target could hold
     its own truceOff back unstamped */
  carrierFor(r, e) {
    for (let i = 0; i < r.N; i++) if (i !== e.target && this.seatLive(r, i)) return r.players[i];
    return null;
  }
  /* Fix round 1 (I3): the identity of each seat's last occupant, kept
     after its socket closed — an accepted owner outcome binds r.owner from
     here, so r.owner and r.ownerSeat always move together. */
  noteSeatCid(r, seat, ws) {
    r.seatCid = r.seatCid || [];
    /* world-map Task 7: how the seat came in (ws.how, validated at its
       join); a new identity on the seat brings its own (none = unknown) */
    r.seatHow = r.seatHow || [];
    if (ws && (ws.viaJoin || r.seatCid[seat] !== ws.cid)) r.seatHow[seat] = ws.how;
    if (ws && ws.cid) r.seatCid[seat] = ws.cid;
    // Siege Task 18: the seat's label, the owned maze's owner label if it wins
    r.seatNick = r.seatNick || [];
    if (ws) r.seatNick[seat] = ws.nick || "";
    // world-map Task 9: a room this socket sat in may report its points once
    if (ws) (ws.stays || (ws.stays = new Set())).add(r.code);
    // world-map Task 9 (R14): a transit's seat taken by another identity
    // ends it; its own identity back on it (resume, BACK) is told again
    const t = (ws && r.transits) ? r.transits.get(seat) : null;
    if (t && t.cid !== ws.cid) this.transits.endTransit(r, seat);
    else if (t) this.transits.tellTransit(r, seat, ws);
  }
  // the carrier still holds the XC: its socket is the live seat it took it on
  holds(r, e) {
    return !!e.cws && r.players[e.cws.__idx] === e.cws && this.seatLive(r, e.cws.__idx);
  }
  dropXC(r, e) {
    this.clock.clearTimeout(e.timer); this.clock.clearTimeout(e.hold);
    r.xc.delete(e.id);
    this.timeline.pushLog(r, { q: ++r.seq, t: "XC-", xc: e.id });
    if (e.from.readyState === 1) e.from.send(JSON.stringify({ t: "XC", id: e.id, ok: false }));
  }
  /* (re)hand every XC whose carrier is gone. Fix round 1 (I1): one carrier
     at a time, and a re-hand only after that carrier's seat is dead (a dead
     carrier comes back through catch-up, so it can never apply the id
     twice). An id past XC_TTL whose carrier died is dropped, not re-handed. */
  carryXC(r) {
    if (!r.xc || !r.xc.size) return;
    for (const e of Array.from(r.xc.values())) {
      if (this.holds(r, e)) continue;
      if (e.late) { this.dropXC(r, e); continue; }
      const cw = this.carrierFor(r, e);
      // final review: the live target is alone — the relay stamps it
      if (!cw && e.target !== null && this.seatLive(r, e.target)) {
        this.selfStampXC(r, e, this.timeline.revivalTick(r, this.clock.now(), null).at, true);
        continue;
      }
      e.cws = cw;
      this.armXC(r, e, !!cw);
      this.holdXC(r, e, !!cw);
      if (cw) cw.send(JSON.stringify({ t: "XR", id: e.id, seat: e.seat, c: e.c, hold: this.xcHoldMs }));
    }
  }
  /* world-map final review: the relay stamps the XC e itself at `tick`, as
     it stamps a portalIn (relayCmd): archived as the commander's seat's
     cmd, sent to the room (`send` false: it rides in a bundle built after) */
  selfStampXC(r, e, tick, send) {
    let list = r.cmds.get(tick);
    if (!list) r.cmds.set(tick, (list = []));
    list.push([e.seat, e.c]);
    this.timeline.pushLog(r, { q: ++r.seq, t: "X", от: "релето", tk: tick, за: e.seat, xc: e.id });
    this.xcLanded(r, e, tick);
    if (send) this.sendX(r, tick, e.seat, e.c, null);
  }
  // the XC e is stamped at `tick` (by its carrier or the relay): off the queue
  xcLanded(r, e, tick) {
    this.clock.clearTimeout(e.timer); this.clock.clearTimeout(e.hold);
    r.xc.delete(e.id);
    const k = e.c && e.c.k;
    if (typeof k === "string" && Object.hasOwn(this.XC_LANDED, k)) this.XC_LANDED[k](r, e, tick);
  }
  /* Task 9 (dispatch ruling): XC_TTL runs only while a seat is live. No
     carrier = the clock stops (the timer is cleared); a carrier again = a
     full XC_TTL from then. Fix round 1 (I1): judged here only, on the
     relay's clock, and only for an id never stamped (a stamped id has left
     r.xc). An id a live carrier holds is not dropped under it; the id is
     dropped at the TTL only when no live carrier holds it. */
  armXC(r, e, run) {
    if (!run) { this.clock.clearTimeout(e.timer); e.timer = 0; return; }
    if (e.timer || e.late) return;
    e.timer = this.clock.setTimeout(() => {
      e.timer = 0;
      if (!r.xc || r.xc.get(e.id) !== e) return;
      e.late = true;
      if (!this.holds(r, e)) this.dropXC(r, e);
    }, this.xcTtl);
  }
  /* Siege answers В7: each hand of an XC to a live carrier (re)starts its
     hold; no carrier = no hold. When the hold fires and the id still waits
     unstamped, it is dropped — a later stamp finds no r.xc entry and goes
     nowhere. dropXC and the stamp clear it. */
  holdXC(r, e, run) {
    this.clock.clearTimeout(e.hold); e.hold = 0;
    if (!run) return;
    e.hold = this.clock.setTimeout(() => {
      e.hold = 0;
      if (r.xc && r.xc.get(e.id) === e) this.dropXC(r, e);
    }, this.xcHoldMs);
  }

  /* net §6.2: {t:"XC", c} from the commander — the room's owner identity
     (ws.cid === r.owner; identity only, seated or watching). Anything else
     (no room, no rules, no owner, another identity, too big, no c) is
     answered {t:"XC", id, ok:false} and goes nowhere. */
  onXC(ws, m, buf) {
    /* world-map Task 8 (R14): {t:"XC", code, c} names the room — the
       owner's truceOff from outside it (its lobby, another maze); the
       owner check below holds the same, the stamp is r.ownerSeat */
    const r = m.code !== undefined ? this.registry.get(String(m.code).toUpperCase()) : ws.room,
          id = this.nextXcId();
    const no = () => { if (ws.readyState === 1) ws.send(JSON.stringify({ t: "XC", id: id, ok: false })); };
    if (!(r && this.registry.get(r.code) === r && r.cmds && r.owner && ws.cid && ws.cid === r.owner &&
          Number.isInteger(r.ownerSeat) && buf.length <= this.cmdMax && m.c !== undefined &&
          !this.relayOnly(m.c) && Xc.aimOk(m.c, r.transits))) {   // re-review: a live transit
      no(); return;
    }
    r.xc = r.xc || new Map();
    const e = { id: id, seat: r.ownerSeat, c: m.c, target: Xc.targetOf(m.c),
                cws: null, timer: 0, hold: 0, from: ws, late: false };
    // (XC_TTL: armXC — it runs only while a seat is live, Task 9)
    this.armXC(r, e, !!this.carrierOf(r));
    r.xc.set(id, e);
    this.timeline.pushLog(r, { q: ++r.seq, t: "XC", xc: id, за: e.seat });
    this.carryXC(r);
  }
}

module.exports = { OwnerCommands };
