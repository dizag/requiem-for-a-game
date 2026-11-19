// room-registry.cjs — RoomRegistry: the live rooms by code, the marks of the
// closed ones (G4 v9: a join on a code closed less than endedMs ago is
// refused; endedMs 0 = never refused) and the one room of each nick (Lobby
// v1: a player's new room replaces his old one).
"use strict";

const ENDED_KEEP = 64;   // closed-room marks kept at most (the oldest goes first)

class RoomRegistry {
  constructor({ endedMs, clock }) {
    this.endedMs = endedMs;
    this.clock = clock;
    this.rooms = new Map();        // code -> room
    this._ended = new Map();       // code -> {at, seed}
    this._nickRooms = new Map();   // nick (lower case) -> code
  }

  get(code) { return this.rooms.get(code); }
  set(code, r) { this.rooms.set(code, r); return this; }
  delete(code) { return this.rooms.delete(code); }
  values() { return this.rooms.values(); }
  has(code) { return this.rooms.has(code); }

  // the room of `code` closed now (info: {seed})
  markEnded(code, info) {
    this._ended.set(code, { at: this.clock.now(), ...info });
    if (this._ended.size > ENDED_KEEP) this._ended.delete(this._ended.keys().next().value);
  }
  // a live room is on `code` again: its old mark goes
  clearEnded(code) { this._ended.delete(code); }
  // the mark of `code` while a join on it is refused, else null
  endedInfo(code) {
    if (!(this.endedMs > 0)) return null;
    const en = this._ended.get(code);
    return en && this.clock.now() - en.at < this.endedMs ? en : null;
  }

  nickRoom(nick) { return this._nickRooms.get(nick); }
  setNickRoom(nick, code) { this._nickRooms.set(nick, code); }
  dropNick(nick) { this._nickRooms.delete(nick); }
  // every nick whose room is `code` loses it (the room closed)
  dropRoomNicks(code) {
    for (const [k, v] of this._nickRooms) if (v === code) this._nickRooms.delete(k);
  }
}

module.exports = { RoomRegistry };
