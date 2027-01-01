// portal-pair.cjs — PortalPair: the two portals of one passage light up
// together (owner 2027-01-01). A page tells which edge portals its own ship
// is close to, {t:"near", sides:["N"]}, on every change and again each
// second; the players of the maze behind such a portal hear
// {t:"gateNear", sides:["S"]} — their own portals that somebody is near on
// the other side. A picture and a warning only: no rule reads it, and it
// never says who is there.
// A ship that is no longer told about (left, lost its line, hid its tab)
// goes off by itself after keepMs. A socket is told only what is new to it,
// so one that joins later hears it with the next "near".
"use strict";

const OPEN = 1;
const noEntry = Object.freeze({ code: "", sides: Object.freeze([]), at: -Infinity });

class PortalPair {
  // homes: HomeSquares (homes.grid); rooms: RoomRegistry (get);
  // world: world.json (sides, opposite); gapMs: a sooner "near" is dropped
  constructor({ homes, rooms, world, clock, keepMs, gapMs }) {
    Object.assign(this, { homes, rooms, clock, keepMs, gapMs });
    this.opposite = world.opposite;
    this.sides = Object.keys(world.sides);
    this.near = new Map();      // ws -> {code, sides, at, timer}
    this.told = new WeakMap();  // ws -> "code:sides" it last heard
  }

  // {t:"near", sides} from a seated player of a maze on the world map
  onNear(ws, m) {
    const sq = this.squareOf(ws);
    const last = this.near.get(ws) || noEntry;
    if (!sq || !Array.isArray(m.sides) || this.clock.now() - last.at < this.gapMs) return;
    this.put(ws, last, { code: sq.code, sides: this.sides.filter((s) => m.sides.includes(s)) });
  }

  // the live square this socket is seated in, or null
  squareOf(ws) {
    const r = ws.room, grid = this.homes.grid;
    if (!r || !r.sq || r.sleeping || !grid || !(ws.idx >= 0) || r.players[ws.idx] !== ws) return null;
    const sq = grid.at(r.sq.x, r.sq.y);
    return sq && sq.gen === r.sq.gen ? sq : null;
  }

  put(ws, last, { code, sides }) {
    this.clock.clearTimeout(last.timer);
    const timer = this.clock.setTimeout(() => this.drop(ws), this.keepMs);
    if (timer && timer.unref) timer.unref();
    this.near.set(ws, { code, sides, at: this.clock.now(), timer });
    this.tellBehind(last);              // what it left may go off
    this.tellBehind({ code, sides });   // what it is near now goes on
  }

  drop(ws) {
    const last = this.near.get(ws);
    this.near.delete(ws);
    if (last) this.tellBehind(last);
  }

  // the mazes behind these portals hear what is lit in them now
  tellBehind({ code, sides }) {
    const grid = this.homes.grid, sq = grid.byCode(code);
    for (const side of sq ? sides : []) {
      const nb = grid.neighbour(sq.x, sq.y, side);
      if (nb) this.tell(nb);
    }
  }

  // the portals of square sq with a ship near their other end
  litIn(sq) {
    return this.sides.filter((side) => {
      const nb = this.homes.grid.neighbour(sq.x, sq.y, side);
      return !!nb && [...this.near.values()].some((e) => e.code === nb.code && e.sides.includes(this.opposite[side]));
    });
  }

  tell(sq) {
    const r = this.rooms.get(sq.code);
    if (!r || r.sleeping) return;
    const sides = this.litIn(sq), key = sq.code + ":" + sides, msg = JSON.stringify({ t: "gateNear", sides });
    for (const ws of [...r.players, ...(r.watch || [])]) {
      if (!ws || ws.readyState !== OPEN || (this.told.get(ws) || sq.code + ":") === key) continue;
      this.told.set(ws, key);
      ws.send(msg);
    }
  }
}

module.exports = { PortalPair };
