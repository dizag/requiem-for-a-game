// clan-side.cjs — ClanSide: the clans inside the relay (design-clans.md,
// „Кланът в релето“). It runs the same clan desk as the sandbox page
// (src/clans/host/clan-desk.js) with the relay's parts plugged in:
//   - who: the socket's ticket (ws.cid), seen by the clans only as a
//     pseudonym (clan-ids.cjs); a CID never goes to a page;
//   - the wallet: the relay's real wallets (points, add);
//   - the fee cut: "transitPaid" -> the desk's clanFee from "relay";
//   - a login: "playerMoved" -> the desk's clanMove from "relay" (a guest keeps the clan);
//   - the deliveries: "delivered" -> +1 for that player, and +1 toward the
//     destination's owner (the clan trial) (ClanKeeper);
//   - the backpacks: KitBook through ClanKits (the clan's store; no kits:
//     no backpack holds anything).
// A socket hears the clans only after its own clanHello (ws.clanOn); the
// game's sockets of the same player hear nothing. table: one handler per
// message type, for the relay's message table (clanFee is not in it).
"use strict";
const { createClanDesk } = require("../../src/clans/host/clan-desk.js");
const { RIGHTS } = require("../../src/clans/logic/rights.js");
const { clanOf } = require("../../src/clans/logic/state.js");
const { ClanKits } = require("./clan-kits.cjs");

const NO = (key) => ({ t: "clanNo", key, args: {} });
// the types a player may send: every row a role other than "relay" may send
const PLAYER_TYPES = Object.keys(RIGHTS).filter((t) => RIGHTS[t].some((r) => r !== "relay"));
const nickOf = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

class ClanSide {
  constructor({ events, wallets, keeper, cfg, clock, clients, newId, log, kits = null }) {
    this.kits = kits;           // KitBook, or null (the store then sees empty backpacks)
    this.events = events;
    this.wallets = wallets;     // relay-wallet.cjs createWallets (points, add)
    this.keeper = keeper;       // ClanKeeper
    this.cfg = cfg;             // src/config/clans.json
    this.clock = clock;
    this.clients = clients;     // () -> the relay's open sockets
    this.newId = newId;
    this.log = log;
    this.desk = null;
    this.last = Promise.resolve();
    this.frames = new Map();    // cid -> its clan's frame colour (clans part 2: the map)
    this.teams = new Map();     // cid -> its full clan's id (clans part 2: ClanMates)
    this.table = { clanHello: (ws, m) => this.onHello(ws, m) };
    for (const t of ["clanFind", ...PLAYER_TYPES]) this.table[t] = (ws, m) => this.onAction(ws, m);
  }

  async start() {
    await this.keeper.load();
    if (this.keeper.broken) { this.log("[кланове] записът не се чете — клановете са затворени"); return; }
    const ids = this.keeper.ids, port = this.keeper.statePort();
    this.noteSaved(await port.load());
    this.desk = createClanDesk({
      store: { load: port.load, save: async (s) => { await port.save(s); this.noteSaved(s); } }, cfg: this.cfg, now: () => this.clock.now(), newId: this.newId,
      send: (to, msg) => this.sendTo(ids.cidOf(to), msg),
      wallet: {
        balance: (p) => this.wallets.points(ids.cidOf(p) || ""),
        move: (p, delta, why) => this.move(ids.cidOf(p), delta, why),
      },
      stats: { delivered: (p) => this.keeper.delivered(p),
               deliveredTo: (p, owners) => this.keeper.deliveredTo(p, owners) },
      ...(this.kits ? { kits: new ClanKits({ kits: this.kits, ids }) } : {}),
    });
    this.events.on("transitPaid", (e) => this.onFee(e));
    this.events.on("delivered", (e) => this.onDelivered(e));
    this.events.on("playerMoved", (e) => this.onMoved(e));
  }

  /* clans part 2: every clan member's frame colour (cid -> frame); a change
     is told as "clanFrames" (the world map frames the member's squares) */
  noteFrames(s) {
    const next = new Map();
    for (const p of Object.keys((s && s.players) || {})) {
      const clan = clanOf(s, p), cid = this.keeper.ids.cidOf(p);
      if (clan && cid && clan.frame) next.set(cid, clan.frame);
    }
    const same = next.size === this.frames.size && [...next].every(([k, v]) => this.frames.get(k) === v);
    this.frames = next;
    if (!same) this.events.emit("clanFrames", next);
  }
  frameOf(cid) { return this.frames.get(cid) || null; }

  /* clans part 2: the members of every full clan (clan.fullMin or more),
     cid -> clan id; a change is told as "clanTeams" (ClanMates) */
  noteTeams(s) {
    const next = new Map();
    for (const c of Object.values((s && s.clans) || {})) {
      if (c.members.length < this.cfg.clan.fullMin) continue;
      for (const m of c.members) {
        const cid = this.keeper.ids.cidOf(m.id);
        if (cid) next.set(cid, c.id);
      }
    }
    const same = next.size === this.teams.size && [...next].every(([k, v]) => this.teams.get(k) === v);
    this.teams = next;
    if (!same) this.events.emit("clanTeams", next);
  }

  noteSaved(s) { this.noteFrames(s); this.noteTeams(s); }

  settled() { return this.last; }
  run(job) { this.last = job(); return this.last; }

  // the closed clans answer every player message with clan.down
  closed(ws) {
    if (this.desk) return false;
    this.reply(ws, NO("clan.down"));
    return true;
  }

  onHello(ws, m) {
    if (!ws.cid || this.closed(ws)) return;
    const nick = nickOf(m && m.nick, this.cfg.clan.nickMax);
    if (!nick) { this.reply(ws, NO("clan.badNick")); return; }
    const p = this.keeper.ids.note(ws.cid);
    ws.clanOn = true;
    this.reply(ws, { t: "clanYou", id: p });
    this.run(() => this.desk.hello(p, nick));
  }

  onAction(ws, m) {
    if (!ws.cid || !ws.clanOn || this.closed(ws)) return;
    this.run(() => this.desk.handle(this.keeper.ids.note(ws.cid), m));
  }

  onFee({ owner, fee }) {
    if (!this.desk || !owner || !(fee > 0)) return;
    const p = this.keeper.ids.note(owner);
    this.run(() => this.desk.handle("relay", { t: "clanFee", who: p, n: fee }));
  }

  onDelivered({ cid, owner }) {
    if (!this.desk || !cid) return;
    const p = this.keeper.ids.note(cid);
    this.keeper.addDelivered(p, owner ? this.keeper.ids.note(owner) : null);
    this.run(() => this.desk.handle(p, { t: "clanFind" }));   // the player's view, fresh
  }

  /* a guest logged in (PlayerMove, after the sockets took the account's id):
     the clans follow — the counts at once, the clan state through the desk
     (clanMove from "relay"); the account's open clan pages hear their new
     pseudonym first */
  onMoved({ from, to } = {}) {
    if (!this.desk || !from || !to || from === to) return;
    const pf = this.keeper.ids.note(from), pt = this.keeper.ids.note(to);
    this.keeper.moveCounts(pf, pt);
    this.sendTo(to, { t: "clanYou", id: pt });
    this.run(() => this.desk.handle("relay", { t: "clanMove", from: pf, to: pt }));
  }

  move(cid, delta, why) {
    if (!cid || !this.wallets.add(cid, delta, "clan:" + why)) this.log("[кланове] портфейлът не мръдна: " + why);
  }

  reply(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }

  // every clan socket of that player (the ones that said clanHello); a
  // clanList also carries their wallet points (the page has no other way)
  sendTo(cid, msg) {
    if (!cid) return;
    const out = JSON.stringify(msg.t === "clanList" ? { ...msg, points: this.wallets.points(cid) } : msg);
    for (const c of this.clients()) if (c.cid === cid && c.clanOn && c.readyState === 1) c.send(out);
  }
}

module.exports = { ClanSide, PLAYER_TYPES };
