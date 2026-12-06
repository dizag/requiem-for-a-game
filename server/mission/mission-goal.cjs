// mission-goal.cjs — MissionGoal: the delivery's goal cell (owner
// 2026-12-06: the mission ends on one spot of the destination maze, not
// at its door). The cell is picked once, the first time the carrier is in
// the destination room: a random "." cell of that room's map (the maze
// game knows "." cells are floor), kept in the book as m.goal {x, y}, so a
// carrier who leaves and comes back is sent to the same spot.
//   argsFor(r, m) -> {gx, gy} for the carry stamp, or {} (no "." cell: the
//   stamp names no goal and nothing can be delivered there — the mission
//   runs out as any other).
"use strict";

const { floorCells } = require("./mission-spawn.cjs");

const NONE = Object.freeze({});
const argsOf = (c) => (c ? { gx: c.x, gy: c.y } : NONE);

class MissionGoal {
  constructor({ book, maps, rand }) {
    this.book = book;               // MissionBook (set)
    this.maps = maps;               // RoomMaps (mapOnlyOf)
    this.rand = rand;               // () -> [0, 1)
  }

  argsFor(r, m) {
    return argsOf(m.goal || this.pick(r, m));
  }

  pick(r, m) {
    const mo = this.maps.mapOnlyOf(r), cells = floorCells(mo && mo.layout);
    if (!cells.length) return null;
    const goal = cells[Math.floor(this.rand() * cells.length)];
    this.book.set(m.id, { goal });
    return goal;
  }
}

module.exports = { MissionGoal };
