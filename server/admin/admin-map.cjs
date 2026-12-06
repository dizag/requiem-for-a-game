// admin-map.cjs — admin world map Task 1: AdminMap, the admin page's world
// map. {t:"adminMap", squares}: every square of the world grid, no fog, in
// the shape of the players' map squares (MapKnowledge.mapOf) plus what the
// admin card shows:
//   {x, y, whose, label, home, tempo, code, form, busy, fee, attackers,
//    ownedAt, ghosts}
// whose: "foreign" for a taken square (a maze record on it: the owner's
// tint), "empty" for a free one (the admin has no "mine"). label: the
// owner's label, never a CID. busy: a room at the square's code that is
// awake with a live seat (a game in play). fee, ownedAt, ghosts: null when
// not set (fee: the owner's transit fee; ownedAt (the game tick it was taken at) and ghosts: the record's).
"use strict";

const orNull = (v) => (v === undefined || v === null ? null : v);
// a square's taken part: a record -> foreign with its record's facts; none -> empty
const TAKEN = {
  true: (rec) => ({ whose: "foreign", ownedAt: orNull(rec.ownedAt), ghosts: orNull(rec.ghosts) }),
  false: () => ({ whose: "empty", ownedAt: null, ghosts: null }),
};

class AdminMap {
  constructor({ homes, records, knowledge, registry, live }) {
    this.homes = homes;             // HomeSquares (homes.grid: all, the squares)
    this.records = records;         // MazeRecords (recAt)
    this.knowledge = knowledge;     // MapKnowledge (labelOf, ownerHome, tempoOf, attackersOf)
    this.registry = registry;       // RoomRegistry (get)
    this.live = live;               // room -> its live seats
  }

  busy(code) {
    const r = this.registry.get(code);
    return !!r && !r.sleeping && this.live(r) > 0;
  }

  square(sq) {
    const k = this.knowledge, rec = this.records.recAt(sq);
    return { x: sq.x, y: sq.y, label: k.labelOf(sq), home: k.ownerHome(sq), tempo: k.tempoOf(sq),
             normal: k.normalOf(sq),
             code: sq.code, form: sq.form, busy: this.busy(sq.code), fee: orNull(sq.fee),
             attackers: k.attackersOf(sq.code), ...TAKEN[!!rec](rec) };
  }

  message() {
    const grid = this.homes.grid;
    return { t: "adminMap", squares: grid ? grid.all().map((sq) => this.square(sq)) : [] };
  }
  out() { return JSON.stringify(this.message()); }
}

module.exports = { AdminMap };
