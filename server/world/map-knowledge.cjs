// map-knowledge.cjs — MapKnowledge: who knows which world-map squares, and
// the player's map message built from that.
// Known squares: CID -> ["x,y", ...] (the map's lit cells), kept in the
// store; a freed square leaves every list (R13). A reverse index cell ->
// CIDs answers knowersOf without a scan; its answer is in the order of the
// known lists (the order a CID first got a list), as the scan gave it.
"use strict";
const { cellOf } = require("./home-squares.cjs");
const { TEMPO_PCT } = require("../../src/config/tempo.js");

class MapKnowledge {
  constructor({ homes, records, store, world, onStoreErr, tagOf, socketsOf,
                tempoOf = () => TEMPO_PCT }) {
    this.homes = homes;             // HomeSquares (homes.grid set by its load)
    this.records = records;         // MazeRecords
    this.store = store;
    this.world = world;             // world.json (its sides)
    this.onStoreErr = onStoreErr;   // what -> (e) => log
    this.tagOf = tagOf;             // cid -> its short log tag
    this.socketsOf = socketsOf;     // cid -> its sockets (any state)
    this.tempoOf = tempoOf;         // sq -> its maze's tempo percent (maze tempo Task 7)
    this.known = new Map();         // cid -> ["x,y", ...]
    this.rank = new Map();          // cid -> when it first got a list
    this.knowers = new Map();       // "x,y" -> Set of cids
  }

  setList(cid, l) {
    if (!this.rank.has(cid)) this.rank.set(cid, this.rank.size);
    this.known.set(cid, l);
  }
  index(cid, c) {
    let s = this.knowers.get(c);
    if (!s) { s = new Set(); this.knowers.set(c, s); }
    s.add(cid);
  }
  saveList(cid, l) {
    this.store.putKnown(cid, l.slice()).catch(this.onStoreErr("познати на " + this.tagOf(cid)));
  }
  // the known lists from the store: runs ONCE at startup, before listen and
  // before any addKnown (it only adds to the lists and the index, so a second
  // load over existing lists would leave stale index entries)
  load(known) {
    if (this.known.size) throw new Error("MapKnowledge.load runs once, before any addKnown");
    for (const [cid, l] of Object.entries(known)) {
      this.setList(cid, l.slice());
      for (const c of l) this.index(cid, c);
    }
  }
  addKnown(cid, x, y) {
    const l = this.known.get(cid) || [], c = cellOf(x, y);
    if (l.includes(c)) return;
    l.push(c);
    this.setList(cid, l);
    this.index(cid, c);
    this.saveList(cid, l);
  }
  forgetCell(x, y) {
    const c = cellOf(x, y);
    for (const cid of this.knowersOf(x, y)) {
      const l = this.known.get(cid);
      l.splice(l.indexOf(c), 1);
      if (!l.includes(c)) this.knowers.get(c).delete(cid);
      this.saveList(cid, l);
    }
    const s = this.knowers.get(c);
    if (s && s.size === 0) this.knowers.delete(c);
  }
  /* containers-login Task 7: `to` knows the union of both lists (its own
     order first) and `from` knows nothing; returns `to`'s cells. Nothing
     is saved here: the caller commits the list. */
  moveList(from, to) {
    const mine = this.known.get(from) || [];
    const l = (this.known.get(to) || []).slice();
    for (const c of mine) {
      const s = this.knowers.get(c);
      s.delete(from);
      s.add(to);
      if (!l.includes(c)) l.push(c);
    }
    this.known.delete(from);
    this.setList(to, l);
    return l.slice();
  }
  // economy Task 10: the squares cid knows, as {x, y} (in its list's order)
  knownOf(cid) {
    return (this.known.get(cid) || []).map((c) => {
      const [x, y] = c.split(",").map(Number);
      return { x, y };
    });
  }
  knowersOf(x, y) {
    const s = this.knowers.get(cellOf(x, y));
    if (!s) return [];
    return [...s].sort((a, b) => this.rank.get(a) - this.rank.get(b));
  }

  /* World-map Task 8: a square as one CID sees it — its own ("mine"),
     another's maze ("foreign": a record of another CID), or nobody's
     ("empty": grey, even if placed as another's starter). The label is
     the record's owner label, never a CID. */
  whoseOf(sq, cid) {
    const rec = this.records.recAt(sq);
    if (rec) return rec.cid === cid ? "mine" : "foreign";
    return (cid && sq.owner === cid) ? "mine" : "empty";
  }
  labelOf(sq) { const rec = this.records.recAt(sq); return rec ? String(rec.label || "") : ""; }

  /* World-map Task 8: THE PLAYER'S MAP. {t:"map", here, squares, fog} —
     here: the square of the room this socket plays in (or null); squares:
     the CID's known squares as it sees them {x, y, whose, label, home,
     tempo} (home: the owner's home square, ownerHome; tempo: the maze's
     speed percent, a gray one's is its map's base); fog: the
     existing squares next to them that it does not know, only {x, y};
     seats: my room's seats' home squares (seatsOf).
     Never a CID (labels are owner labels). Pushed to every socket of the
     CID when it enters a square (it becomes known) and when a known square
     changes owner or is freed. */
  mapOf(cid, sock) {
    const grid = this.homes.grid;
    const r = sock && sock.room;
    const here = (r && sock.idx >= 0 && r.sq) ? { x: r.sq.x, y: r.sq.y } : null;
    const cells = this.known.get(cid) || [];
    const squares = [], fog = [], seen = new Set(cells);
    for (const c of cells) {
      const [x, y] = c.split(",").map(Number);
      const sq = grid.at(x, y);
      if (!sq) continue;
      squares.push({ x: x, y: y, whose: this.whoseOf(sq, cid), label: this.labelOf(sq),
                     home: this.ownerHome(sq), tempo: this.tempoOf(sq) });
      for (const side of Object.keys(this.world.sides)) {
        const nb = grid.neighbour(x, y, side);
        if (!nb || seen.has(cellOf(nb.x, nb.y))) continue;
        seen.add(cellOf(nb.x, nb.y));
        fog.push({ x: nb.x, y: nb.y });
      }
    }
    return { t: "map", here: here, squares: squares, fog: fog, seats: this.seatsOf(r) };
  }
  // a square's owner's home square {x, y} (its colour on every map) or null
  ownerHome(sq) {
    const rec = this.records.recAt(sq), h = rec ? this.homes.homeSq(rec.cid) : null;
    return h ? { x: h.x, y: h.y } : null;
  }
  /* seats: per seat of my room, its player's home square {x, y} (the
     colour both maps give that player) or null — never the CID. */
  seatsOf(r) {
    if (!r || !Array.isArray(r.seatCid)) return [];
    const out = [];
    for (let i = 0; i < (r.N || r.seatCid.length); i++) {
      const sq = this.homes.homeSq(r.seatCid[i]);
      out.push(sq ? { x: sq.x, y: sq.y } : null);
    }
    return out;
  }
  pushMap(cid) {
    if (!cid || !this.homes.grid) return;
    for (const c of this.socketsOf(cid))
      if (c.readyState === 1) c.send(JSON.stringify(this.mapOf(cid, c)));
  }
  pushKnowers(x, y) { for (const cid of this.knowersOf(x, y)) this.pushMap(cid); }
}

module.exports = { MapKnowledge };
