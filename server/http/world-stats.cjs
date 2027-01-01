// world-stats.cjs — WorldStats: what the start screen tells about the world
// (GET /stats, owner 2027-01-02). Counts only: no id, name or address ever
// leaves here.
//   read() -> {online, today, players, mazes, attacked}
//     online    players with an open tab now (two tabs are one player)
//     today     players seen since today's UTC midnight (the admin tab's count)
//     players   every player there has been, the live ones included
//     mazes     squares of the world map that have an owner
//     attacked  mazes with an attacker inside now
// One count is kept keepMs: many start screens ask, the rows are walked once.
"use strict";
const { statsOf } = require("../admin/player-stats.cjs");
const { mergedRows } = require("../admin/player-rows.cjs");

class WorldStats {
  constructor({ tracker, directory, homes, rooms, records, conquests, clock, keepMs }) {
    this.tracker = tracker;       // VisitTracker: live()
    this.directory = directory;   // PlayerDirectory: rows()
    this.homes = homes;           // HomeSquares: grid.all() (grid: set at load)
    this.rooms = rooms;           // RoomRegistry: values()
    this.records = records;       // MazeRecords: ownedRec(room)
    this.conquests = conquests;   // Conquest: attackersIn(room)
    this.clock = clock;           // { now }
    this.keepMs = keepMs;
    this.last = null;             // {at, counts}
  }

  read() {
    const now = this.clock.now();
    if (!this.last || now - this.last.at >= this.keepMs) this.last = { at: now, counts: this.count(now) };
    return this.last.counts;
  }

  count(now) {
    const live = this.tracker.live();
    const rows = mergedRows(this.directory.rows(), live);
    const seen = statsOf({ rows, live, now, days: 1 });
    return {
      online: seen.now, today: seen.today, players: rows.length,
      mazes: this.homes.grid.all().filter((sq) => sq.owner !== null).length,
      attacked: [...this.rooms.values()].filter((r) => this.isAttacked(r)).length,
    };
  }

  isAttacked(r) { return !r.sleeping && !!this.records.ownedRec(r) && this.conquests.attackersIn(r) > 0; }
}

module.exports = { WorldStats };
