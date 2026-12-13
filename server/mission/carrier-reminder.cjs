// carrier-reminder.cjs — CarrierReminder: owner 2026-12-14, a reload's
// start screen knows the carried package. When a socket is identified
// (IdentityGate's onIdentified, every socket's first word) and its player
// carries a mission, the carrier's window goes out again (MissionCarry
// remind) and then the player's map, so the world map pulses the
// destination before any room is entered. Anyone else: nothing.
"use strict";

class CarrierReminder {
  constructor({ book, carry, mapOf }) {
    this.book = book;       // MissionBook (loaded, carriedBy)
    this.carry = carry;     // MissionCarry (remind)
    this.mapOf = mapOf;     // ws -> the player's {t:"map"} or null (no grid yet)
  }

  onIdentified(ws) {
    if (!ws.cid || !this.book.loaded || !this.book.carriedBy(ws.cid)) return;
    this.carry.remind(ws.cid);
    const map = this.mapOf(ws);
    if (map) ws.send(JSON.stringify(map));
  }
}

module.exports = { CarrierReminder };
