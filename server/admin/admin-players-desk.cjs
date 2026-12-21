// admin-players-desk.cjs — AdminPlayersDesk({directory, tracker, bans,
// visits, clients, clock, nums, log}): the admin page's Players messages.
// table() -> {adminPlayers, adminVisits, adminBan, adminUnban}, handlers
// (ws, m) for AdminFeed's `more` table — so only a logged-in admin socket
// reaches them (MessageRouter's ws.admin gate).
//   {t:"adminPlayers", q?}         -> {t:"adminPlayers", stats, rows, bans, more, geoNote:true}
//   {t:"adminVisits", pid, before?} -> {t:"adminVisits", pid, items, next}: one page,
//                                     read from the visit record on demand
//   {t:"adminBan", pid, scope, days} -> {t:"adminBan", ok:true, ban, kicked} | {ok:false, why},
//                                     then a fresh adminPlayers on ok
//   {t:"adminUnban", id}           -> {t:"adminUnban", ok, id}, then a fresh adminPlayers
// Each message's fields go through a refusal list (the first that holds
// answers). The admin page shows full addresses and pids (its purpose);
// nothing here logs them.
/* players-admin Task 10. */
"use strict";
const N = require("../../src/config/relay-numbers.cjs");
const { docSafe } = require("../players/pid-safe.cjs");
const { kick } = require("../players/ban-kick.cjs");
const { statsOf } = require("./player-stats.cjs");
const { mergedRows, matching, capped } = require("./player-rows.cjs");
const { isPublicAddr } = require("../players/public-addr.cjs");

const OPEN = 1;   // WebSocket.OPEN
const str = (v) => typeof v === "string";
const named = (v, max) => str(v) && v.length > 0 && v.length <= max;
const echo = (v, max) => (str(v) ? v.slice(0, max) : "");
const firstHit = (list, ...a) => (list.find(([hit]) => hit(...a)) || [null, null])[1];

// a ban's scope -> the address it takes from the player's row (null: none)
const SCOPE = Object.freeze({ player: () => null, playerIp: (row) => row.ip });
const BAN_NO = [
  [(m) => !named(m.pid, N.ADMIN_ID_MAX), "bad"],
  [(m) => !Object.hasOwn(SCOPE, m.scope), "bad"],
  [(m) => !N.BAN_DAYS.includes(m.days), "bad"],
  [(m, row) => !row, "noPlayer"],
  // final fix wave I1: no address, or one that is not a player's own (private,
  // loopback, link-local: a proxy's or a tunnel's) -> no IP ban
  [(m, row) => SCOPE[m.scope](row) !== null && !isPublicAddr(SCOPE[m.scope](row)), "noIp"],
];
const BAN_REFUSED = /^ban: /;   // BanBook.add's refusal (any other error is not the admin's)
const VISITS_NO = [
  [(m) => !docSafe(m.pid), true],
  [(m) => m.before != null && !str(m.before), true],
];

const banOut = ({ id, pid, ip, until, at, lifted }) => ({ id, pid, ip, until, at, lifted: lifted ?? null });
const visitOut = ({ start, end, ms, ip, country, city, nick, kind }) => ({ start, end, ms, ip, country, city, nick, kind });

class AdminPlayersDesk {
  constructor({ directory, tracker, bans, visits, clients, clock, nums = N, log = console.log }) {
    this.directory = directory;   // PlayerDirectory: rows(), get(pid)
    this.tracker = tracker;       // VisitTracker: live()
    this.bans = bans;             // BanBook: add, lift, list, activeFor
    this.visits = visits;         // visit record: page(pid, before, n)
    this.clients = clients;       // () -> the relay's sockets (kick)
    this.clock = clock;           // { now }
    this.nums = nums;             // ADMIN_PLAYERS_MAX, VISITS_PAGE, STATS_DAYS, NICK_MAX
    this.log = log;
  }

  table() {
    return {
      adminPlayers: (ws, m) => this.send(ws, this.playersOut(m.q)),
      adminVisits: (ws, m) => this.visitsPage(ws, m),
      adminBan: (ws, m) => this.ban(ws, m),
      adminUnban: (ws, m) => this.unban(ws, m),
    };
  }

  send(ws, o) { if (ws.readyState === OPEN) ws.send(JSON.stringify(o)); }

  // the whole table: stats over every player, rows filtered by q and capped
  playersOut(q) {
    const live = this.tracker.live();
    const all = mergedRows(this.directory.rows(), live);
    const cut = capped(matching(all, echo(q, this.nums.NICK_MAX * 2)), this.nums.ADMIN_PLAYERS_MAX);
    return {
      t: "adminPlayers",
      stats: statsOf({ rows: all, live, now: this.clock.now(), days: this.nums.STATS_DAYS }),
      rows: cut.rows.map((r) => ({ ...r, ban: this.banIdOf(r) })),
      bans: this.bans.list().map(banOut),
      more: cut.more,
      geoNote: true,
    };
  }

  banIdOf(row) {
    const ban = this.bans.activeFor({ pid: row.pid, ip: row.ip || null });
    return ban ? ban.id : null;
  }

  // one player's row as the table shows it (the directory's, or live only), or null
  rowOf(pid) {
    const row = this.directory.get(pid);
    return mergedRows(row ? [row] : [], this.tracker.live().filter((v) => v.pid === pid))[0] || null;
  }

  async visitsPage(ws, m) {
    const pid = echo(m.pid, N.ADMIN_ID_MAX);
    const empty = { t: "adminVisits", pid, items: [], next: null };
    if (firstHit(VISITS_NO, m)) { this.send(ws, empty); return; }
    let page;
    try { page = await this.visits.page(m.pid, m.before ?? null, this.nums.VISITS_PAGE); }
    catch (e) { this.log("admin: a visits page read failed (" + (e.code || e.name) + ")"); this.send(ws, empty); return; }
    this.send(ws, { t: "adminVisits", pid, items: page.items.map(visitOut), next: page.next });
  }

  ban(ws, m) {
    const row = named(m.pid, N.ADMIN_ID_MAX) ? this.rowOf(m.pid) : null;
    const why = firstHit(BAN_NO, m, row);
    if (why) { this.send(ws, { t: "adminBan", ok: false, why }); return; }
    let ban;
    try { ban = this.bans.add({ pid: m.pid, ip: SCOPE[m.scope](row), days: m.days }); }
    catch (e) { if (!BAN_REFUSED.test(e.message)) throw e; this.send(ws, { t: "adminBan", ok: false, why: "bad" }); return; }
    const kicked = kick({ clients: this.clients(), ban });
    this.send(ws, { t: "adminBan", ok: true, ban: banOut(ban), kicked });
    this.send(ws, this.playersOut(""));
  }

  unban(ws, m) {
    const id = echo(m.id, N.ADMIN_ID_MAX);
    const ok = named(m.id, N.ADMIN_ID_MAX) && this.bans.lift(m.id) !== null;
    this.send(ws, { t: "adminUnban", ok, id });
    this.send(ws, this.playersOut(""));
  }
}

module.exports = { AdminPlayersDesk };
