// map-knowledge.cjs — MapKnowledge: who knows which world-map squares, and
// the player's map message built from that.
// Known squares: CID -> ["x,y", ...] (the map's lit cells), kept in the
// store; a freed square leaves every list (R13). A reverse index cell ->
// CIDs answers knowersOf without a scan; its answer is in the order of the
// known lists (the order a CID first got a list), as the scan gave it.
"use strict";
const { cellOf } = require("./home-squares.cjs");
const { playerTag } = require("./player-tag.cjs");
const { TEMPO_PCT } = require("../../src/config/tempo.js");

class MapKnowledge {
  constructor({ homes, records, store, world, onStoreErr, tagOf, socketsOf,
                tempoOf = () => TEMPO_PCT, normalOf = () => TEMPO_PCT, hues = null, attackersOf = () => 0,
                frameOf = () => null }) {
    this.homes = homes;             // HomeSquares (homes.grid set by its load)
    this.records = records;         // MazeRecords
    this.store = store;
    this.world = world;             // world.json (its sides)
    this.onStoreErr = onStoreErr;   // what -> (e) => log
    this.tagOf = tagOf;             // cid -> its short log tag
    this.socketsOf = socketsOf;     // cid -> its sockets (any state)
    this.tempoOf = tempoOf;         // sq -> its maze's tempo percent (maze tempo Task 7)
    this.normalOf = normalOf;       // sq -> its maze's normal tempo (the map's base; owner 2026-12-06)
    this.attackersOf = attackersOf; // code -> attackers in that maze's live room (0 if none)
    this.hues = hues;               // HueBook (a player's colour square) or null
    this.frameOf = frameOf;         // cid -> its clan's frame colour or null (clans part 2)
    this.known = new Map();         // cid -> ["x,y", ...]
    this.rank = new Map();          // cid -> when it first got a list
    this.knowers = new Map();       // "x,y" -> Set of cids
    this.allHeard = [];             // admin world map: () -> after every pushAll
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
    if (sq.kind === "market") return "market"; // Market T3: never owned, first check
    const rec = this.records.recAt(sq);
    if (rec) return rec.cid === cid ? "mine" : "foreign";
    return (cid && sq.owner === cid) ? "mine" : "empty";
  }
  // clans trial: the CID that owns square sq (stays in the relay), or null
  ownerOf(sq) { const rec = this.records.recAt(sq); return rec ? rec.cid : null; }
  labelOf(sq) { const rec = this.records.recAt(sq); return rec ? String(rec.label || "") : ""; }

  /* World-map Task 8: THE PLAYER'S MAP. {t:"map", here, squares, fog} —
     here: the square of the room this socket plays in (or null); squares:
     the CID's known squares as it sees them {x, y, whose, label, home,
     tempo} (home: the owner's home square, ownerHome; tempo: the maze's
     speed percent, a gray one's is its map's base); fog: the
     existing squares next to them (and next to the market squares) that it
     does not know, only {x, y};
     seats: my room's seats' colour squares (seatsOf); tags: their players'
     three characters (tagsOf; an owned square's owner's are its `tag`).
     Never a CID (labels are owner labels, a tag is three characters). Pushed to every socket of the
     CID when it enters a square (it becomes known) and when a known square
     changes owner or is freed. */
  mapOf(cid, sock) {
    const grid = this.homes.grid;
    const r = this.playRoom(cid, sock);
    const here = (r && r.sq) ? { x: r.sq.x, y: r.sq.y } : null;
    const cells = this.known.get(cid) || [];
    // 2026-12-06 (owner): every owned square is on everyone's map, with its
    // owner's colour, known or not; fog only around the CID's own known ones
    const shown = [...cells, ...this.ownedCells().filter((c) => !cells.includes(c))];
    const squares = [], fog = [], seen = new Set(shown);
    for (const c of shown) {
      const [x, y] = c.split(",").map(Number);
      const sq = grid.at(x, y);
      if (!sq) continue;
      const whose = this.whoseOf(sq, cid);
      squares.push({ x: x, y: y, whose: whose, label: this.labelOf(sq),
                     home: this.ownerHome(sq), tempo: this.tempoOf(sq), normal: this.normalOf(sq), ...this.mineExtra(sq, whose), ...this.clanExtra(sq), ...this.tagExtra(sq) });
    }
    const markets = this.homes.grid.markets().map((m) => cellOf(m.x, m.y));
    // fog around the CID's own known squares, and around the market (owner
    // 2026-12-09: it is entered only by a portal from a neighbour, so those show)
    for (const c of [...cells, ...markets]) this.fogAround(c, seen, fog);
    return { t: "map", here: here, squares: squares, fog: fog, seats: this.seatsOf(r), tags: this.tagsOf(r) };
  }
  // push the existing grid neighbours of cell "x,y" not yet in `seen` into `fog`
  fogAround(c, seen, fog) {
    const grid = this.homes.grid;
    const [x, y] = c.split(",").map(Number);
    if (!grid.at(x, y)) return;
    for (const side of Object.keys(this.world.sides)) {
      const nb = grid.neighbour(x, y, side);
      if (!nb || seen.has(cellOf(nb.x, nb.y))) continue;
      seen.add(cellOf(nb.x, nb.y));
      fog.push({ x: nb.x, y: nb.y });
    }
  }
  /* remote command Task 1: only MY squares carry the maze `code` and the
     `attackers` now in it (a sleeping or unopened maze: 0); others: nothing */
  mineExtra(sq, whose) {
    const rec = this.records.recAt(sq);
    const table = { mine: () => rec ? { code: rec.code, attackers: this.attackersOf(rec.code) } : {},
                    foreign: () => ({}), empty: () => ({}), market: () => ({}) };
    return table[whose]();
  }
  /* clans part 2: an owned square's owner's clan frame colour, as `frame`;
     the owner is the maze record's, else the home square's (a home with no
     record yet is still "mine"); no clan (or no owner): no field */
  clanExtra(sq) {
    const rec = this.records.recAt(sq), owner = rec ? rec.cid : sq.owner;
    const frame = owner ? this.frameOf(owner) : null;
    return frame ? { frame } : {};
  }
  // the "x,y" of every square a maze record sits on (an owned maze) and of
  // every market square (Market T3: on everyone's map)
  ownedCells() {
    return this.homes.grid.all().filter((sq) => sq.kind === "market" || this.records.recAt(sq)).map((sq) => cellOf(sq.x, sq.y));
  }
  /* a player's COLOUR square {x, y} or null: its HueBook square, set once
     and never moved; a player with none yet (before the HueBook) claims its
     current home now, so its colour freezes from here on */
  hueOf(cid) {
    const set = this.hues ? this.hues.of(cid) : null;
    if (set) return set;
    const h = this.homes.homeSq(cid);
    if (!h) return null;
    if (this.hues) this.hues.claim(cid, h);
    return { x: h.x, y: h.y };
  }
  // a square's owner's colour square {x, y} (its colour on every map) or null
  ownerHome(sq) {
    const rec = this.records.recAt(sq);
    return rec ? this.hueOf(rec.cid) : null;
  }
  // an owned square's owner's three characters, as `tag` (a home with no record yet too); no owner: no field
  tagExtra(sq) {
    const rec = this.records.recAt(sq), tag = playerTag(rec ? rec.cid : sq.owner);
    return tag ? { tag } : {};
  }
  // tags: per seat of my room, its player's three characters, or null
  tagsOf(r) {
    if (!r || !Array.isArray(r.seatCid)) return [];
    return Array.from({ length: r.N || r.seatCid.length }, (_, i) => playerTag(r.seatCid[i]));
  }
  /* seats: per seat of my room, its player's colour square {x, y} (the
     colour both maps give that player) or null — never the CID. */
  seatsOf(r) {
    if (!r || !Array.isArray(r.seatCid)) return [];
    const out = [];
    for (let i = 0; i < (r.N || r.seatCid.length); i++) {
      out.push(this.hueOf(r.seatCid[i]));
    }
    return out;
  }
  /* the room the CID plays in: this socket's, else (owner 2026-12-08) the
     room of another of its sockets — the page's lobby line (shop, fee) has
     none, and its map, heard last, wiped "here" off the world map */
  playRoom(cid, sock) {
    const seated = (s) => !!s && !!s.room && s.idx >= 0;
    if (seated(sock)) return sock.room;
    const other = this.socketsOf(cid).find((s) => s !== sock && s.readyState === 1 && seated(s));
    return other ? other.room : null;
  }
  pushMap(cid) {
    if (!cid || !this.homes.grid) return;
    for (const c of this.socketsOf(cid))
      if (c.readyState === 1) c.send(JSON.stringify(this.mapOf(cid, c)));
  }
  pushKnowers(x, y) { for (const cid of this.knowersOf(x, y)) this.pushMap(cid); }
  /* 2026-12-06: an owned square changed (owner, tempo, freed) — every map
     shows it, so every CID with a map hears it (offline ones have no socket) */
  pushAll() {
    for (const cid of this.known.keys()) this.pushMap(cid);
    for (const fn of this.allHeard) fn();
  }
  // admin world map Task 1: fn runs after every pushAll (the admin map)
  onPushAll(fn) { this.allHeard.push(fn); }
}

module.exports = { MapKnowledge };
