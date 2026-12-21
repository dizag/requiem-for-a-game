// visit-tracker.cjs — VisitTracker({geo, directory, queue, clock, graceMs}):
// one visit per player tab (key = cid + "|" + tab). The sockets of a tab
// share its visit; the visit ends when the last one has gone.
//   enter(ws)        a socket is someone (identified, a new guest, an account
//                    taken): a socket whose key changed (a login) leaves its old
//                    visit first ("switch"); an open or in-grace visit of the key
//                    takes the socket and its grace stops; else a visit opens
//                    with the place of ws.addr (geo; none: ""). Idempotent: the
//                    same socket and key again changes nothing.
//   leave(ws, why)   the socket goes; with none left, "switch" (a login, a
//                    logout) ends the visit now, "close" waits graceMs for the
//                    tab to come back and otherwise ends it at that close.
//   live()           the visits with a socket: [{pid, nick, kind, ip, country, city, start}]
//   stop()           every open and in-grace visit ends now (the relay's shutdown)
// An ended visit {pid, kind, nick, ip, country, city, start, end, ms, tab}
// goes to the queue once (key visitId) and to directory.visitEnded. Admin
// and side sockets (the clans page) are never tracked. The ip is kept in
// full in the visit (its purpose); nothing here logs.
/* players-admin Task 9 (Review Focus 2). */
"use strict";
const { visitId } = require("./visit-keys.cjs");

const NOWHERE = Object.freeze({ country: "", city: "" });
const named = (v) => typeof v === "string" && v.length > 0;
// a socket any of these hold is not a player's tab
const UNTRACKED = [
  (ws) => ws.admin === true,
  (ws) => ws.side === true,
  (ws) => !named(ws.cid),
  (ws) => !named(ws.tab),
];
const keyOf = (ws) => ws.cid + "|" + ws.tab;
const liveOf = ({ pid, nick, kind, ip, country, city, start }) => ({ pid, nick, kind, ip, country, city, start });

class VisitTracker {
  #geo; #directory; #queue; #clock; #graceMs;
  #open = new Map();   // key -> {key, pid, kind, nick, ip, country, city, start, tab, socks, timer, closedAt}
  #lastGone;           // why -> (visit) when its last socket left

  constructor({ geo, directory, queue, clock, graceMs }) {
    this.#geo = geo;               // GeoPort: lookup(ip) -> {country, city} | null
    this.#directory = directory;   // PlayerDirectory: nickOf, visitEnded
    this.#queue = queue;           // RecordQueue of the visit record: add(id, visit)
    this.#clock = clock;           // { now, setTimeout, clearTimeout }
    this.#graceMs = graceMs;
    this.#lastGone = {
      switch: (v) => this.#end(v, this.#clock.now()),
      close: (v) => this.#graceFor(v),
    };
  }

  enter(ws) {
    if (UNTRACKED.some((no) => no(ws))) return;
    const key = keyOf(ws);
    if (ws.visitKey && ws.visitKey !== key) this.leave(ws, "switch");
    const visit = this.#open.get(key) || this.#opened(key, ws);
    visit.socks.add(ws);
    this.#stopGrace(visit);
    ws.visitKey = key;
  }

  leave(ws, why) {
    const visit = this.#open.get(ws.visitKey);
    ws.visitKey = undefined;
    if (!visit || !visit.socks.delete(ws) || visit.socks.size > 0) return;
    this.#lastGone[why](visit);
  }

  live() { return [...this.#open.values()].filter((v) => v.socks.size > 0).map(liveOf); }

  stop() {
    const now = this.#clock.now();
    for (const visit of [...this.#open.values()]) this.#end(visit, now);
  }

  #opened(key, ws) {
    const place = this.#geo.lookup(ws.addr) || NOWHERE;
    const visit = { key, pid: ws.cid, kind: ws.kind, nick: this.#directory.nickOf(ws.cid), ip: ws.addr,
                    country: place.country, city: place.city, start: this.#clock.now(), tab: ws.tab,
                    socks: new Set(), timer: null, closedAt: null };
    this.#open.set(key, visit);
    return visit;
  }

  #graceFor(visit) {
    visit.closedAt = this.#clock.now();
    visit.timer = this.#clock.setTimeout(() => this.#end(visit, visit.closedAt), this.#graceMs);
  }

  #stopGrace(visit) {
    if (visit.timer !== null) this.#clock.clearTimeout(visit.timer);
    visit.timer = null;
    visit.closedAt = null;
  }

  // the visit is over: out of the map, then written once and added to its row
  #end(visit, end) {
    this.#stopGrace(visit);
    this.#open.delete(visit.key);
    const { pid, kind, ip, country, city, start, tab } = visit;
    const done = { pid, kind, nick: this.#directory.nickOf(pid) || visit.nick, ip, country, city,
                   start, end, ms: end - start, tab };
    this.#queue.add(visitId(done), done);
    this.#directory.visitEnded(done);
  }
}

module.exports = { VisitTracker };
