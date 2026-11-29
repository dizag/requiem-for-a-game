// cooldowns.cjs — Cooldowns: ATTACK_COOL (who may not enter an owned maze
// again yet) and the clamp of an old-page room's coolTicks.
/* Siege Task 18 (spec §2.2): ATTACK_COOL. A seat that went out of an
   owned maze (left, or away past AWAY_MS — the relay sees a death as
   that) may not enter it again for ATTACK_COOL_MS from then: an attacker
   always, the owner only when attackers were in or it died (it was
   eaten, not a peaceful exit). Keyed by CID and maze. В4: `at` is the
   death moment (ms; default now), `died` true when the seat died. For
   the owner "died" means eaten by an attacker only because ghosts cannot
   kill the owner (siege ownBlocksGhost); a rule change there would widen
   the owner's cool to ghost deaths too.
   seatAttacks/attackersIn are Conquest's (Task 8); they come in as
   function dependencies.
   Owner 2026-11-29: the wait is off by default (siege.attackCool 0): a
   caught hero comes straight back, shielded for spawn.shield instead
   (src/plugins/spawn-shield). With coolMs 0 no seat is cooled, no COOL. */
"use strict";

class Cooldowns {
  constructor({ clock, min, max, coolMs, records, timeline, seatAttacks, attackersIn }) {
    this.clock = clock;
    this.min = min;                 // COOL_MIN: an old-page coolTicks at least ...
    this.max = max;                 // COOL_MAX: ... and at most (ticks)
    this.coolMs = coolMs;           // ATTACK_COOL_MS
    this.records = records;         // MazeRecords (ownedRec)
    this.timeline = timeline;       // RoomTimeline (pushLog)
    this.seatAttacks = seatAttacks; // (r, i) -> the seat came in as an attack
    this.attackersIn = attackersIn; // r -> the live attacking seats
    this.cools = new Map();         // CID|code -> until (ms)
  }

  coolSeat(r, cid, at, died, seat) {
    if (!(this.coolMs > 0) || !cid || !this.records.ownedRec(r)) return;
    if (Number.isInteger(seat) && !this.seatAttacks(r, seat)) return;   // Task 8
    if (cid === r.owner && !died && !this.attackersIn(r)) return;
    const now = this.clock.now();
    for (const [k, v] of this.cools) if (v <= now) this.cools.delete(k);
    this.cools.set(cid + "|" + r.code, (at || now) + this.coolMs);
    this.timeline.pushLog(r, { q: ++r.seq, t: "COOL", ms: this.coolMs });
  }

  coolLeft(r, cid) {
    const u = cid ? this.cools.get(cid + "|" + r.code) : undefined;
    return u === undefined ? 0 : Math.max(0, u - this.clock.now());
  }

  // an old-page room's coolTicks from the client, kept in COOL_MIN..COOL_MAX
  coolTicksOf(n) { return Math.max(this.min, Math.min(this.max, n)); }
}

module.exports = { Cooldowns };
