// admin-feed.cjs — AdminFeed: the relay's admin socket. The login
// ({t:"admin", token}: onAdmin), the room list ({t:"adminRooms"}: adminSend,
// right after login and every listMs: start/stop), the watch of a room
// (adminWatch), the seat labels of the admin watchers ({t:"names"}:
// sendNames) and the room messages of an admin socket (handles/handle).
/* SOLID split Task 12. Built after RoomWake (watchAsleep, watchRunning).
   Seats (lower, built before it) asks for the seat labels through the
   "sendNames" event on RelayEvents; the composition root hands it to
   this.sendNames. players-admin Task 2: the login is the owner's verified
   Google token — the auth port (`auth`, AuthPort.verify) checks it, the
   AdminIdentity (`identity`) says whether the result is the owner. The
   token, the e-mail and the name are never logged. */
"use strict";
const Admin = require("../../relay-admin.cjs");
const N = require("../../src/config/relay-numbers.cjs");

/* Admin page Task 4: an admin socket's room messages. join goes to
   adminWatch (a second join while watching is dropped, as for any socket
   in a room); create and resume are answered refused.admin; start, leave,
   X, XC, O and snap are dropped — an admin is never a seat and never acts
   in a room. Anything else goes on as before (home is refused.noId; a
   watcher's I/F/H/p/N are dropped there). The lookup is Object.hasOwn as
   before (its key coercion included). */
const ADMIN_MSG = Object.freeze({
  join: (feed, ws, m) => { if (!ws.room) feed.adminWatch(ws, m); },
  create: (feed, ws) => feed.refuseC(ws, "refused.admin"),
  resume: (feed, ws) => feed.refuseC(ws, "refused.admin"),
  start: () => {}, leave: () => {}, X: () => {}, XC: () => {}, O: () => {}, snap: () => {},
  // owner 2026-12-13: the relay's stop buttons (AdminPower); only a logged-in
  // admin socket reaches this table (MessageRouter step 3)
  adminRestart: (feed, ws) => feed.restart(ws),
  adminWipe: (feed, ws, m) => feed.wipe(ws, m),
  // owner 2026-12-13: save the relay numbers (then restart); add free squares
  adminNums: (feed, ws, m) => feed.saveNums(ws, m),
  adminAdd: (feed, ws, m) => feed.addSquares(ws, m),
  adminGame: (feed, ws, m) => feed.saveGame(ws, m),
});

// the login's token: a non-empty string of at most ADMIN_TOKEN_MAX characters
const tokenOk = (t) => typeof t === "string" && t !== "" && t.length <= N.ADMIN_TOKEN_MAX;

// a verify that throws (an expired, revoked or broken token) is no login
const verifyOf = async (auth, token) => {
  try { return await auth.verify(token); } catch { return null; }
};

// final fix wave T2: a check that did not answer within verifyMs
const TIMED_OUT = Symbol("timedOut");

// no power: the stop buttons answer "off" (a relay built without AdminPower)
const NO_POWER = Object.freeze({ restart: () => false, wipe: () => Promise.resolve(null) });

// no tune / no grow: the numbers are read-only, no squares are added
const NO_TUNE = Object.freeze({ info: () => ({ on: false, bounds: {}, saved: {} }), save: () => "off" });
const NO_GROW = Object.freeze({ info: () => ({ forms: [], max: 0 }), add: () => ({ why: "off" }) });
const NO_GAME = Object.freeze({ info: () => ({ on: false, editable: [], saved: {} }), save: () => "off" });

// no map: the admin map message is not sent (out() -> null)
const NO_MAP = Object.freeze({ out: () => null });

// no guard: only the per-socket wait and close (the wiring before final fix I3)
const NO_GUARD = Object.freeze({ blocked: () => false, fail: () => {}, ok: () => {} });

class AdminFeed {
  constructor({ auth, identity, waitMs, tries, listMs, relayNums, std, registry, records, queries, roomWake,
                refuseC, clients, clock, guard = NO_GUARD, map = NO_MAP, power = NO_POWER,
                tune = NO_TUNE, grow = NO_GROW, game = NO_GAME, more = {}, verifyMs = N.ADMIN_VERIFY_MS }) {
    this.auth = auth;               // AuthPort (verify); none = the login is off
    this.identity = identity;       // AdminIdentity (on, isAdmin): the owner's e-mail
    this.more = more;               // more admin messages: { type: (ws, m) => void }
    this.waitMs = waitMs;           // ADMIN_WAIT_MS: the wait after a wrong token
    this.tries = tries;             // ADMIN_TRIES: the wrong one that closes the socket
    this.listMs = listMs;           // ADMIN_LIST_MS: the room list period
    this.verifyMs = verifyMs;       // ADMIN_VERIFY_MS: the longest token check (then "wait")
    this.relayNums = relayNums;     // the constants Admin.relayNumbers shows
    this.registry = registry;       // RoomRegistry (get, values)
    this.queries = queries;         // SeatQueries (seatLive)
    this.roomWake = roomWake;       // RoomWake (watchAsleep, watchRunning)
    this.refuseC = refuseC;         // (ws, key, args) -> {t:"C", refused}
    this.clients = clients;         // () -> the relay's sockets
    this.clock = clock;             // { now, setInterval, clearInterval, ... }
    this.guard = guard;             // final fix I3: AdminGuard (per client address, all clients)
    this.map = map;                 // admin world map: AdminMap (out: the {t:"adminMap"} JSON)
    this.power = power;             // AdminPower (restart, wipe)
    this.tune = tune;               // RelayTune (the relay numbers' edit)
    this.grow = grow;               // AdminGrow (free squares by hand)
    this.game = game;               // GameTune (the game numbers of new mazes)
    this.iv = 0;
    // what Admin.adminRow takes: the standard rules hex, live seats, the owned label
    this.h = { std,
               live: (r) => r.players.filter((q) => q && q.readyState === 1).length,
               ownedLabel: (r) => (r.sieged && records.ownedRec(r) ? records.ownedRec(r).label : null) };
  }

  /* {t:"admin", token} -> the answer; an admin socket never has a CID. A
     list of refusals, the first that holds answers; then the auth port
     checks the token and AdminIdentity says whether it is the owner's. A
     socket already in a room (a player or a watcher) is "busy": it stays as
     it was, CID and seat — also when it took one while its token was
     checked. One check at a time per socket ("wait"). A socket closed
     while its token was checked is never made admin and hears nothing; a
     wrong token still counts against its address. Final fix wave T2: a
     check that has not answered in verifyMs frees the socket and answers
     "wait" (not counted as wrong); its late verdict is ignored. */
  async onAdmin(ws, m) {
    const now = this.clock.now();
    const no = [
      [() => !this.identity.on || !this.auth, "off"],
      [() => !!ws.room || ws.idx >= 0, "busy"],
      [() => ws.adminBusy === true, "wait"],
      [() => now - (ws.adminAt || 0) < this.waitMs, "wait"],
      [() => this.guard.blocked(ws.addr || ""), "wait"],
      [() => !tokenOk(m.token), "bad"],
    ].find(([hit]) => hit());
    if (no) { this.refuse(ws, no[1]); return; }
    ws.adminBusy = true;
    const r = await this.verifyWithin(m.token);
    ws.adminBusy = false;
    if (r === TIMED_OUT) { this.refuse(ws, "wait"); return; }
    // after the check, the first that holds answers: not the owner, the
    // socket gone, the socket took a seat or a watch meanwhile, the owner
    const end = [
      [() => !this.identity.isAdmin(r), () => this.refuse(ws, "bad")],
      [() => ws.readyState !== 1, () => {}],
      [() => !!ws.room || ws.idx >= 0, () => this.refuse(ws, "busy")],
      [() => true, () => this.admit(ws)],
    ].find(([hit]) => hit());
    end[1]();
  }

  // the auth port's verdict, or TIMED_OUT after verifyMs (its timer cleared either way)
  verifyWithin(token) {
    let timer = null;
    const late = new Promise((res) => { timer = this.clock.setTimeout(() => res(TIMED_OUT), this.verifyMs); });
    return Promise.race([verifyOf(this.auth, token), late]).finally(() => this.clock.clearTimeout(timer));
  }

  // the refusal {t:"admin", ok:false, why}; a "bad" one counts (the guard
  // per address, the wait and the close per socket)
  refuse(ws, why) {
    if (why === "bad") this.guard.fail(ws.addr || "");
    if (ws.readyState !== 1) return;
    ws.send(JSON.stringify({ t: "admin", ok: false, why }));
    if (why !== "bad") return;
    ws.adminAt = this.clock.now();
    ws.adminBad = (ws.adminBad || 0) + 1;
    if (ws.adminBad >= this.tries) ws.close();
  }

  // the owner: an admin socket, the numbers, then the list (Task 3)
  admit(ws) {
    ws.admin = true; ws.cid = ""; ws.adminBad = 0;
    this.guard.ok(ws.addr || "");
    ws.send(JSON.stringify({ t: "admin", ok: true, relay: Admin.relayNumbers(this.relayNums), tune: this.tune.info(),
                             grow: this.grow.info(), game: this.game.info() }));
    this.adminSend(ws);
  }

  /* Task 3: a logged-in admin socket outside a room hears {t:"adminRooms"}
     right after login and every listMs */
  adminListOut() {
    return JSON.stringify({ t: "adminRooms",
      rooms: Array.from(this.registry.values()).map((r) => Admin.adminRow(r, this.h)) });
  }
  adminListening(c) { return c.admin && !c.room && c.readyState === 1; }
  adminSend(c, out) {
    if (!this.adminListening(c)) return;
    c.send(out || this.adminListOut());
    this.mapSend([c]);
  }
  /* admin world map Task 1: the world map goes to listening admin sockets
     with the list (after login, every listMs) and when every players' map
     is pushed (MapKnowledge.onPushAll -> sendMapAll: an owner changed) */
  mapSend(to) {
    if (!to.length) return;
    const out = this.map.out();
    if (out) for (const c of to) c.send(out);
  }
  sendMapAll() { this.mapSend(this.listeners()); }
  listeners() { return Array.from(this.clients()).filter((c) => this.adminListening(c)); }

  /* Admin page Task 4: an admin socket only watches — a join with
     watch:true to a room the admin list calls watchable (Admin.adminRow,
     the same rule), through the watcher path, then {t:"names"}. Nothing
     else a join/create could do runs for it. The private checks (foreign,
     the MAZE- code) are not on this path, so the admin sees private mazes
     too. */
  adminWatch(ws, m) {
    const code = String(m.room || "").slice(0, 16).toUpperCase();
    const r = this.registry.get(code);
    if (m.t !== "join" || m.watch !== true || !r || !Admin.adminRow(r, this.h).watchable) {
      this.refuseC(ws, "refused.admin");
      return;
    }
    // Task 7: the admin page computes the world too — a page with other
    // rules (an old, cached page) would drift silently; it is told instead
    if (m.rules !== r.rules) { this.refuseC(ws, "refused.rules"); return; }
    const ok = r.sleeping ? this.roomWake.watchAsleep(r, ws) : this.roomWake.watchRunning(r, ws);
    if (ok) ws.send(this.namesOut(r));
  }
  /* {t:"names", names}: one label per seat — the live seat socket's nick
     (else the seat's last label), null for a seat nobody plays. Only admin
     watchers hear it: players and page watchers never do. */
  namesOut(r) {
    const names = [];
    for (let i = 0; i < r.N; i++)
      names.push(this.queries.seatLive(r, i) ? (r.players[i].nick || (r.seatNick && r.seatNick[i]) || "") : null);
    return JSON.stringify({ t: "names", names: names });
  }
  sendNames(r) {
    const to = (r.watch || []).filter((wt) => wt.admin && wt.readyState === 1);
    if (!to.length) return;
    const out = this.namesOut(r);
    for (const wt of to) wt.send(out);
  }

  /* {t:"adminRestart"} -> {t:"adminDown", what:"restart"} (or why:"busy"
     while a stop is going), then the relay exits. {t:"adminWipe", sure:true}
     -> {t:"adminDown", what:"wipe", squares, records}; without sure:true, or
     when the store refuses, why says so and the relay stays up. */
  restart(ws) {
    const say = (o) => ws.send(JSON.stringify({ t: "adminDown", what: "restart", ...o }));
    say(this.power.restart() ? { ok: true } : { ok: false, why: "busy" });
  }
  wipe(ws, m) {
    const say = (o) => { if (ws.readyState === 1) ws.send(JSON.stringify({ t: "adminDown", what: "wipe", ...o })); };
    if (m.sure !== true) { say({ ok: false, why: "sure" }); return Promise.resolve(); }
    return this.power.wipe().then(
      (n) => say(n ? { ok: true, ...n } : { ok: false, why: "busy" }),
      () => say({ ok: false, why: "store" }));
  }

  /* owner 2026-12-13: {t:"adminNums", nums:{field: value|null}} -> saved,
     then {t:"adminDown", what:"nums", ok:true} and the restart; else
     {ok:false, why} and nothing changes */
  saveNums(ws, m) {
    const why = this.tune.save(m.nums);
    const say = (o) => ws.send(JSON.stringify({ t: "adminDown", what: "nums", ...o }));
    if (why) { say({ ok: false, why }); return; }
    say(this.power.restart() ? { ok: true } : { ok: false, why: "busy" });
  }
  /* {t:"adminAdd", n, form} -> {t:"adminAdded", ok, n} (or why); the world
     map goes to every listening admin */
  addSquares(ws, m) {
    const r = this.grow.add({ n: m.n, form: m.form });
    ws.send(JSON.stringify(r.squares ? { t: "adminAdded", ok: true, n: r.squares.length } : { t: "adminAdded", ok: false, why: r.why }));
    if (r.squares) this.sendMapAll();
  }

  /* {t:"adminGame", nums:{NAME: owner value|null}} -> saved for every new
     maze, no restart: {t:"adminGame", ok:true, saved} or {ok:false, why} */
  saveGame(ws, m) {
    const why = this.game.save(m.nums);
    ws.send(JSON.stringify(why ? { t: "adminGame", ok: false, why } : { t: "adminGame", ok: true, saved: this.game.info().saved }));
  }

  /* the admin messages: the fixed table (ADMIN_MSG, handler (feed, ws, m))
     and the `more` table (handler (ws, m)); own keys only */
  handles(t) { return Object.hasOwn(ADMIN_MSG, t) || Object.hasOwn(this.more, t); }
  handle(ws, m) {
    if (Object.hasOwn(ADMIN_MSG, m.t)) ADMIN_MSG[m.t](this, ws, m);
    else this.more[m.t](ws, m);
  }

  // one timer per relay over the admin sockets that have not joined a room
  start() {
    this.iv = this.clock.setInterval(() => {
      const listening = this.listeners();
      if (!listening.length) return;
      const out = this.adminListOut();
      for (const c of listening) c.send(out);
      this.mapSend(listening);
    }, this.listMs);
    if (this.iv.unref) this.iv.unref();
  }
  // the server closed: the list timer ends
  stop() { this.clock.clearInterval(this.iv); }
}

module.exports = { AdminFeed };
