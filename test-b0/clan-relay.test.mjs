// clan-relay.test.mjs — clans part 1 (design-clans.md, „Кланът в релето“):
// the clans inside the relay. ClanIds (CID -> pseudonym, never the other way
// out), the record adapters (memory, file, Firestore), ClanKeeper (one record
// in memory, written behind) and ClanSide (the socket messages, the real
// wallet, the transit fee cut, the delivered packages). Real wallets and the
// real event bus; fake sockets and a fake clock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { pseudoOf, ClanIds } = require("../server/clans/clan-ids.cjs");
const { memoryClanRecord, fileClanRecord, firestoreClanRecord, pickClanRecord } = require("../server/clans/clan-record.cjs");
const { ClanKeeper } = require("../server/clans/clan-keeper.cjs");
const { ClanSide } = require("../server/clans/clan-side.cjs");
const { ClanMates } = require("../server/clans/clan-mates.cjs");
const { RelayEvents } = require("../server/events.cjs");
const { createWallets } = require("../relay-wallet.cjs");
const CFG = require("../src/config/clans.json");

// ---- ClanIds ----

test("pseudoOf: the same CID gives the same pseudonym; it never holds the CID", () => {
  const p = pseudoOf("cid-ana-secret");
  assert.equal(p, pseudoOf("cid-ana-secret"));
  assert.notEqual(p, pseudoOf("cid-bob-secret"));
  assert.match(p, /^p[0-9a-f]{16}$/);
  assert.ok(!p.includes("ana"));
});

test("ClanIds: note gives the pseudonym and remembers its CID; dump and load keep it", () => {
  const ids = new ClanIds();
  const p = ids.note("cid-ana");
  assert.equal(p, pseudoOf("cid-ana"));
  assert.equal(ids.cidOf(p), "cid-ana");
  assert.equal(ids.cidOf("nobody"), null);
  const again = new ClanIds(ids.dump());
  assert.equal(again.cidOf(p), "cid-ana");
});

test("ClanIds: a '__proto__' pseudonym is just unknown", () => {
  assert.equal(new ClanIds().cidOf("__proto__"), null);
});

// ---- records ----

const REC = { state: { clans: { c1: { id: "c1" } } }, ids: { p1: "cid-1" }, delivered: { p1: 2 } };

test("memoryClanRecord: null at first, then what was written (a copy)", async () => {
  const r = memoryClanRecord();
  assert.equal(await r.read(), null);
  await r.write(REC);
  const got = await r.read();
  assert.deepEqual(got, REC);
  got.ids.p1 = "changed";
  assert.equal((await r.read()).ids.p1, "cid-1");
});

test("fileClanRecord: missing file reads null; write then read; a corrupt file rejects", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clans-"));
  const file = path.join(dir, "data.json.clans.json");
  const r = fileClanRecord({ path: file, fs });
  assert.equal(await r.read(), null);
  await r.write(REC);
  assert.deepEqual(await r.read(), REC);
  assert.deepEqual(fs.readdirSync(dir), ["data.json.clans.json"], "no temp file left");
  fs.writeFileSync(file, "{not json");
  await assert.rejects(r.read());
});

function fakeDb(){
  const docs = new Map();
  return {
    docs,
    collection: (col) => ({ doc: (id) => ({
      get: async () => ({ exists: docs.has(col + "/" + id), data: () => structuredClone(docs.get(col + "/" + id)) }),
      set: async (v) => { docs.set(col + "/" + id, structuredClone(v)); },
    }) }),
  };
}

test("firestoreClanRecord: one doc clans/main with JSON text fields", async () => {
  const db = fakeDb();
  const r = firestoreClanRecord({ db });
  assert.equal(await r.read(), null);
  await r.write(REC);
  const doc = db.docs.get("clans/main");
  assert.equal(typeof doc.state, "string");
  assert.deepEqual(JSON.parse(doc.ids), REC.ids);
  assert.deepEqual(await r.read(), REC);
});

test("pickClanRecord: Firestore with a db, a file with a data path, else memory", async () => {
  assert.equal(pickClanRecord({ db: fakeDb(), dataPath: "/x/data.json", fs }).kind, "firestore");
  const f = pickClanRecord({ db: null, dataPath: "/x/data.json", fs });
  assert.equal(f.kind, "file");
  assert.equal(f.path, "/x/data.json.clans.json");
  assert.equal(pickClanRecord({ db: null, dataPath: "", fs }).kind, "memory");
});

// ---- ClanKeeper ----

function fakeClock(){
  let t = 1000;
  const timers = [];
  return {
    now: () => t,
    setTimeout: (f, ms) => { const h = { f, at: t + ms }; timers.push(h); return h; },
    clearTimeout: (h) => { const i = timers.indexOf(h); if (i >= 0) timers.splice(i, 1); },
    advance(ms){
      t += ms;
      for (const h of timers.filter((x) => x.at <= t)){ timers.splice(timers.indexOf(h), 1); h.f(); }
    },
    pending: () => timers.length,
  };
}

test("ClanKeeper: loads the record; a change is written once after saveMs", async () => {
  const record = memoryClanRecord();
  await record.write(REC);
  const clock = fakeClock();
  const k = new ClanKeeper({ record, clock, saveMs: 500, onErr: () => {} });
  await k.load();
  assert.deepEqual(await k.statePort().load(), REC.state);
  assert.equal(k.ids.cidOf("p1"), "cid-1");
  assert.equal(k.delivered("p1"), 2);
  k.addDelivered("p1");
  await k.statePort().save({ clans: {} });
  assert.equal(clock.pending(), 1, "one timer for both changes");
  assert.deepEqual((await record.read()).delivered, { p1: 2 }, "not yet written");
  clock.advance(500);
  await k.flushed();
  assert.deepEqual(await record.read(), { state: { clans: {} }, ids: { p1: "cid-1" }, delivered: { p1: 3 }, toward: {} });
});

test("ClanKeeper: an empty record starts with no state; stop() writes what is left", async () => {
  const record = memoryClanRecord();
  const k = new ClanKeeper({ record, clock: fakeClock(), saveMs: 500, onErr: () => {} });
  await k.load();
  assert.equal(await k.statePort().load(), null);
  k.ids.note("cid-9");
  k.dirty();
  await k.stop();
  assert.deepEqual((await record.read()).ids, { [pseudoOf("cid-9")]: "cid-9" });
});

// ---- ClanSide ----

function sock(cid){
  return { cid, readyState: 1, sent: [], send(s){ this.sent.push(JSON.parse(s)); } };
}
const lastOf = (ws, t) => ws.sent.filter((m) => m.t === t).at(-1);

async function setup({ record = memoryClanRecord(), points = {}, kits = null } = {}){
  const events = new RelayEvents();
  const wallets = createWallets({ addPoints: async () => {} }, () => () => {});
  wallets.load(points);
  const clock = fakeClock();
  const keeper = new ClanKeeper({ record, clock, saveMs: 500, onErr: () => {} });
  const socks = [];
  let n = 0;
  const side = new ClanSide({ events, wallets, keeper, cfg: CFG, clock, clients: () => socks,
                              newId: () => "c" + (++n), log: () => {}, kits });
  await side.start();
  const join = (cid) => { const ws = sock(cid); socks.push(ws); return ws; };
  const say = async (ws, m) => { side.table[m.t](ws, m); await side.settled(); };
  return { events, wallets, keeper, side, socks, join, say, clock, record };
}

test("ClanSide: the table has clanHello, clanFind and every player action — never clanFee", async () => {
  const { side } = await setup();
  for (const t of ["clanHello", "clanFind", "clanCreate", "clanApply", "clanApplyOk", "clanSay", "clanWithdraw"]){
    assert.equal(typeof side.table[t], "function", t);
  }
  assert.equal(side.table.clanFee, undefined);
});

test("ClanSide: clanHello sends clanYou (the pseudonym), clanMe, clanLog, clanList; no CID anywhere", async () => {
  const { join, say } = await setup();
  const ana = join("cid-ana-secret");
  await say(ana, { t: "clanHello", nick: "  ANA  " });
  assert.deepEqual(ana.sent[0], { t: "clanYou", id: pseudoOf("cid-ana-secret") });
  assert.ok(lastOf(ana, "clanMe"));
  assert.ok(lastOf(ana, "clanLog"));
  assert.ok(lastOf(ana, "clanList"));
  assert.ok(!JSON.stringify(ana.sent).includes("cid-ana-secret"));
});

test("ClanSide: a bad nick is refused (clan.badNick); a socket with no cid is ignored", async () => {
  const { join, say } = await setup();
  const ana = join("cid-ana");
  await say(ana, { t: "clanHello", nick: "   " });
  assert.deepEqual(ana.sent, [{ t: "clanNo", key: "clan.badNick", args: {} }]);
  await say(ana, { t: "clanHello", nick: 7 });
  assert.equal(ana.sent.length, 2);
  const nobody = join(undefined);
  await say(nobody, { t: "clanHello", nick: "X" });
  assert.deepEqual(nobody.sent, []);
});

test("ClanSide: the nick is cut to clan.nickMax", async () => {
  const { join, say } = await setup();
  const ana = join("cid-ana");
  await say(ana, { t: "clanHello", nick: "A".repeat(80) });
  await say(ana, { t: "clanCreate", name: "Night Owls", tag: "OWL" });
  const me = lastOf(ana, "clanMe");
  assert.equal(me.nicks[pseudoOf("cid-ana")], "A".repeat(CFG.clan.nickMax));
});

test("ClanSide: a clan action before clanHello is ignored; the game sockets hear nothing", async () => {
  const { join, say } = await setup();
  const ana = join("cid-ana");
  await say(ana, { t: "clanCreate", name: "Night Owls", tag: "OWL" });
  assert.deepEqual(ana.sent, []);
  const game = join("cid-ana");   // the same player's game socket: no clanHello
  await say(ana, { t: "clanHello", nick: "ANA" });
  assert.deepEqual(game.sent, []);
});

// ana leads OWL (fee terms optional); bob asks to join; ana approves
async function owlWithBob(s, terms){
  const ana = s.join("cid-ana"), bob = s.join("cid-bob");
  await s.say(ana, { t: "clanHello", nick: "ANA" });
  await s.say(bob, { t: "clanHello", nick: "BOB" });
  await s.say(ana, { t: "clanCreate", name: "Night Owls", tag: "OWL" });
  const clan = lastOf(ana, "clanMe").clan;
  if (terms) await s.say(ana, { t: "clanEdit", ...terms });
  await s.say(bob, { t: "clanApply", clan: clan.id });
  await s.say(ana, { t: "clanApplyOk", who: pseudoOf("cid-bob") });
  return { ana, bob, clan };
}

test("ClanSide: the entry fee and a deposit move real wallet points into the vault", async () => {
  const s = await setup({ points: { "cid-ana": 1000, "cid-bob": 1000 } });
  const { ana, bob } = await owlWithBob(s, { fee: 200 });
  assert.equal(s.wallets.points("cid-bob"), 800);
  assert.equal(lastOf(bob, "clanMe").clan.vault.points, 200);
  await s.say(ana, { t: "clanDeposit", n: 50 });
  assert.equal(s.wallets.points("cid-ana"), 950);
  assert.equal(lastOf(ana, "clanMe").clan.vault.points, 250);
});

test("ClanSide: transitPaid — the owner's clan takes clan.feeCutPct of the fee from the owner", async () => {
  const s = await setup({ points: { "cid-ana": 1000, "cid-bob": 1000 } });
  const { bob } = await owlWithBob(s);
  s.events.emit("transitPaid", { cid: "cid-traveller", owner: "cid-bob", fee: 100 });
  await s.side.settled();
  const cut = Math.floor(100 * CFG.clan.feeCutPct / 100);
  assert.equal(s.wallets.points("cid-bob"), 1000 - cut);
  assert.equal(lastOf(bob, "clanMe").clan.vault.points, cut);
  assert.equal(s.wallets.points("cid-traveller"), 0, "the traveller is not touched");
});

test("ClanSide: transitPaid for an owner in no clan moves nothing", async () => {
  const s = await setup({ points: { "cid-zed": 500 } });
  s.events.emit("transitPaid", { cid: "cid-t", owner: "cid-zed", fee: 100 });
  await s.side.settled();
  assert.equal(s.wallets.points("cid-zed"), 500);
});

test("ClanSide: delivered counts per player, kept in the record, and opens a deliveries clan", async () => {
  const s = await setup();
  const ana = s.join("cid-ana"), bob = s.join("cid-bob");
  await s.say(ana, { t: "clanHello", nick: "ANA" });
  await s.say(bob, { t: "clanHello", nick: "BOB" });
  await s.say(ana, { t: "clanCreate", name: "Iron Pellets", tag: "IRON" });
  const clan = lastOf(ana, "clanMe").clan;
  await s.say(ana, { t: "clanEdit", deliveries: 2 });
  await s.say(bob, { t: "clanApply", clan: clan.id });
  assert.equal(lastOf(bob, "clanNo").key, "clan.fewDeliveries");
  s.events.emit("delivered", { cid: "cid-bob", id: "m1" });
  s.events.emit("delivered", { cid: "cid-bob", id: "m2" });
  await s.side.settled();
  assert.equal(lastOf(bob, "clanList").delivered, 2, "bob's view is refreshed");
  assert.equal(s.keeper.delivered(pseudoOf("cid-bob")), 2);
  await s.say(bob, { t: "clanApply", clan: clan.id });
  assert.ok(lastOf(ana, "clanMe").clan.applies.some((a) => a.id === pseudoOf("cid-bob")));
  await s.keeper.stop();
  assert.equal((await s.record.read()).delivered[pseudoOf("cid-bob")], 2);
});

test("ClanSide: the clan trial — packages delivered to a member's maze, kept in the record", async () => {
  const s = await setup();
  const ana = s.join("cid-ana"), bob = s.join("cid-bob");
  await s.say(ana, { t: "clanHello", nick: "ANA" });
  await s.say(bob, { t: "clanHello", nick: "BOB" });
  await s.say(ana, { t: "clanCreate", name: "Iron Pellets", tag: "IRON" });
  const clan = lastOf(ana, "clanMe").clan;
  await s.say(ana, { t: "clanEdit", trial: 2 });
  s.events.emit("delivered", { cid: "cid-bob", id: "m1", owner: "cid-zed" });
  s.events.emit("delivered", { cid: "cid-bob", id: "m2", owner: "cid-ana" });
  s.events.emit("delivered", { cid: "cid-bob", id: "m3", owner: null });
  await s.side.settled();
  assert.equal(lastOf(bob, "clanList").clans.find((c) => c.id === clan.id).trial, 1);
  await s.say(bob, { t: "clanApply", clan: clan.id });
  assert.equal(lastOf(bob, "clanNo").key, "clan.fewTrial");
  s.events.emit("delivered", { cid: "cid-bob", id: "m4", owner: "cid-ana" });
  await s.side.settled();
  await s.say(bob, { t: "clanApply", clan: clan.id });
  assert.equal(lastOf(ana, "clanMe").askers[pseudoOf("cid-bob")].trial, 2);
  await s.keeper.stop();
  const rec = await s.record.read();
  assert.equal(rec.toward[pseudoOf("cid-bob")][pseudoOf("cid-ana")], 2);
  assert.ok(!JSON.stringify(rec.toward).includes("cid-"), "no CID in the trial counts");
});

test("ClanSide: the clans come back after a restart from the record", async () => {
  const record = memoryClanRecord();
  const s1 = await setup({ record });
  const ana = s1.join("cid-ana");
  await s1.say(ana, { t: "clanHello", nick: "ANA" });
  await s1.say(ana, { t: "clanCreate", name: "Night Owls", tag: "OWL" });
  await s1.keeper.stop();
  const s2 = await setup({ record });
  const again = s2.join("cid-ana");
  await s2.say(again, { t: "clanHello", nick: "ANA" });
  assert.equal(lastOf(again, "clanMe").clan.tag, "OWL");
});

test("ClanSide: a record that cannot be read — every clan message gets clan.down, nothing is written", async () => {
  const record = { kind: "memory", read: async () => { throw new Error("corrupt"); },
                   write: async () => { throw new Error("must not write"); } };
  const s = await setup({ record });
  const ana = s.join("cid-ana");
  await s.say(ana, { t: "clanHello", nick: "ANA" });
  assert.deepEqual(ana.sent, [{ t: "clanNo", key: "clan.down", args: {} }]);
  s.events.emit("delivered", { cid: "cid-ana", id: "m1" });
  await s.side.settled();
  await s.keeper.stop();
});

test("ClanSide: a message for an offline player is not sent, but the wallet still moves", async () => {
  const s = await setup({ points: { "cid-ana": 1000, "cid-bob": 1000 } });
  const { ana } = await owlWithBob(s);
  s.socks.splice(s.socks.findIndex((w) => w.cid === "cid-bob"), 1);   // bob closed the page
  s.events.emit("transitPaid", { cid: "cid-t", owner: "cid-bob", fee: 100 });
  await s.side.settled();
  assert.equal(s.wallets.points("cid-bob"), 1000 - Math.floor(100 * CFG.clan.feeCutPct / 100));
  assert.equal(lastOf(ana, "clanEvent").key, "clan.feeCut");
});

// ---- the clans page beside the game: a "side" ident ----
const { IdTickets } = require("../server/identity/id-tickets.cjs");
const { IdentityGate } = require("../server/identity/identity-gate.cjs");
const { MessageRouter } = require("../server/protocol/message-router.cjs");
const { AccountSessions } = require("../server/identity/account-sessions.cjs");

function sideRig() {
  const tickets = new IdTickets({ key: "k", clock: { now: () => 1000 }, accountTtlMs: 1000, idBytes: 16 });
  const kicked = [];
  const sessions = new AccountSessions({ send: () => {}, closeCode: 4001, onEvicted: (ws) => kicked.push(ws) });
  const gate = new IdentityGate({ tickets, rawIds: false, idMax: 40, sessions });
  const sockOf = () => { const sent = []; return { sent, ws: { send: (s) => sent.push(JSON.parse(s)), close() {} } }; };
  return { tickets, sessions, gate, kicked, sockOf };
}

test("side ident: a valid ticket names the socket but never pushes the game tab out", () => {
  const { tickets, gate, kicked, sockOf } = sideRig();
  const g = tickets.issueGuest();
  const game = sockOf(), side = sockOf();
  gate.onIdent(game.ws, { t: "ident", id: g.id, key: g.key, tab: "tab-game" });
  gate.onIdent(side.ws, { t: "ident", id: g.id, key: g.key, tab: "tab-clans", side: true });
  assert.equal(side.ws.cid, g.id);
  assert.equal(side.ws.side, true);
  assert.deepEqual(side.sent, [{ t: "ident", k: "ok", id: g.id }]);
  assert.deepEqual(kicked, []);
});

test("side ident: no ticket or a bad one makes no new guest — the answer is bad", () => {
  const { gate, sockOf } = sideRig();
  const s = sockOf();
  gate.onIdent(s.ws, { t: "ident", id: "g-made-up", key: "0.nope", tab: "tab-clans", side: true });
  assert.equal(s.ws.cid, undefined);
  assert.deepEqual(s.sent, [{ t: "ident", k: "bad" }]);
});

test("side socket: only clan messages pass the router", () => {
  const got = [];
  const table = { clanFind: () => got.push("clanFind"), join: () => got.push("join"), wallet: () => got.push("wallet") };
  const router = new MessageRouter({ admin: { onAdmin() {}, handles: () => false, handle() {} }, idMax: 40,
                                     before: { home: () => got.push("home") }, guard: () => false, table });
  const ws = { cid: "g-x", side: true };
  for (const t of ["join", "home", "wallet", "clanFind"]) router.onMessage(ws, Buffer.from(JSON.stringify({ t })));
  assert.deepEqual(got, ["clanFind"]);
});

test("ClanSide: every clanList carries the player's own wallet points (the page has no wallet message)", async () => {
  const { join, say } = await setup({ points: { "cid-ana": 340 } });
  const ana = join("cid-ana");
  await say(ana, { t: "clanHello", nick: "ANA" });
  assert.equal(lastOf(ana, "clanList").points, 340);
  await say(ana, { t: "clanCreate", name: "Owls", tag: "OWL" });
  await say(ana, { t: "clanDeposit", n: 40 });
  await say(ana, { t: "clanFind" });
  assert.equal(lastOf(ana, "clanList").points, 300);
});

test("clan frames: start, found, join and disband each send clanFrames (cid -> frame), only on a change", async () => {
  const heard = [];
  const s = await setup();
  s.events.on("clanFrames", (m) => heard.push(Object.fromEntries(m)));
  const ana = s.join("cid-ana");
  await s.say(ana, { t: "clanHello", nick: "ANA" });
  assert.equal(heard.length, 0, "a hello changes no frame");
  await s.say(ana, { t: "clanCreate", name: "Night Owls", tag: "OWL" });
  const frame = lastOf(ana, "clanMe").clan.frame;
  assert.deepEqual(heard.at(-1), { "cid-ana": frame });
  assert.equal(s.side.frameOf("cid-ana"), frame);
  assert.equal(s.side.frameOf("cid-nobody"), null);
  await s.say(ana, { t: "clanSay", text: "hi" });
  assert.equal(heard.length, 1, "chat changes no frame");
  await s.say(ana, { t: "clanDisband" });
  assert.deepEqual(heard.at(-1), {});
  assert.equal(s.side.frameOf("cid-ana"), null);
});

test("clan frames: a restart sends the saved frames once at start", async () => {
  const record = memoryClanRecord();
  const a = await setup({ record });
  const ana = a.join("cid-ana");
  await a.say(ana, { t: "clanHello", nick: "ANA" });
  await a.say(ana, { t: "clanCreate", name: "Night Owls", tag: "OWL" });
  await a.keeper.stop();
  const events = new RelayEvents(), heard = [];
  events.on("clanFrames", (m) => heard.push(Object.fromEntries(m)));
  const keeper = new ClanKeeper({ record, clock: fakeClock(), saveMs: 500, onErr: () => {} });
  const side = new ClanSide({ events, wallets: a.wallets, keeper, cfg: CFG, clock: fakeClock(), clients: () => [],
                              newId: () => "x", log: () => {} });
  await side.start();
  assert.equal(heard.length, 1);
  assert.ok(heard[0]["cid-ana"]);
});

// clans part 2 (owner 2026-12-10): clanmates of a full clan (clan.fullMin)
test("clan teams: clanTeams names only the members of a full clan, only on a change", async () => {
  const heard = [];
  const s = await setup({ points: { "cid-ana": 1000, "cid-bob": 1000 } });
  s.events.on("clanTeams", (m) => heard.push(Object.fromEntries(m)));
  const mates = new ClanMates({ events: s.events });
  const ana = s.join("cid-ana"), bob = s.join("cid-bob");
  await s.say(ana, { t: "clanHello", nick: "ANA" });
  await s.say(bob, { t: "clanHello", nick: "BOB" });
  await s.say(ana, { t: "clanCreate", name: "Night Owls", tag: "OWL" });
  assert.equal(CFG.clan.fullMin, 2);
  assert.equal(heard.length, 0, "a clan of one is not full");
  const clan = lastOf(ana, "clanMe").clan;
  await s.say(bob, { t: "clanApply", clan: clan.id });
  await s.say(ana, { t: "clanApplyOk", who: pseudoOf("cid-bob") });
  assert.equal(heard.length, 1);
  assert.deepEqual(Object.keys(heard[0]).sort(), ["cid-ana", "cid-bob"]);
  assert.equal(mates.mates("cid-ana", "cid-bob"), true);
  assert.equal(mates.mates("cid-bob", "cid-ana"), true);
  assert.equal(mates.mates("cid-ana", "cid-ana"), false, "nobody is their own mate");
  assert.equal(mates.mates("cid-ana", "cid-zed"), false);
  await s.say(ana, { t: "clanSay", text: "hi" });
  assert.equal(heard.length, 1, "chat changes no team");
  await s.say(ana, { t: "clanDisband" });
  assert.deepEqual(heard.at(-1), {});
  assert.equal(mates.mates("cid-ana", "cid-bob"), false);
});

test("ClanMates: empty and odd input is never a mate", () => {
  const events = new RelayEvents();
  const mates = new ClanMates({ events });
  assert.equal(mates.mates("a", "b"), false);
  events.emit("clanTeams", new Map([["a", "c1"], ["b", "c1"], ["c", "c2"]]));
  assert.equal(mates.mates("a", "b"), true);
  assert.equal(mates.mates("a", "c"), false);
  assert.equal(mates.mates("", ""), false);
  assert.equal(mates.mates(null, "a"), false);
});

test("ClanSide: the store moves a piece between the real backpack and the clan", async () => {
  const packs = new Map([["cid-ana", { pack: [{ type: "dash", count: 1, left: 9, hp: null, on: false }], hp: 3, rescue: 0 }]]);
  const seated = new Set();
  const kits = {
    kitOf: (pid) => packs.get(pid) || null,
    save: (pid, kit) => packs.set(pid, kit),
    takeOne: (pid, type) => { const k = packs.get(pid); k.pack = k.pack.filter((s) => s.type !== type); return { type }; },
    seatOf: (pid) => (seated.has(pid) ? { r: {}, seat: 0 } : null),
  };
  const s = await setup({ kits });
  const ana = s.join("cid-ana");
  await s.say(ana, { t: "clanHello", nick: "ANA" });
  assert.deepEqual(lastOf(ana, "clanMe").kit, [{ type: "dash", count: 1 }]);
  await s.say(ana, { t: "clanCreate", name: "Requiem", tag: "RQM" });
  seated.add("cid-ana");
  await s.say(ana, { t: "clanStorePut", type: "dash" });
  assert.equal(lastOf(ana, "clanNo").key, "clan.storeBusy", "not from inside a maze");
  seated.delete("cid-ana");
  await s.say(ana, { t: "clanStorePut", type: "dash" });
  assert.deepEqual(packs.get("cid-ana").pack, []);
  const item = lastOf(ana, "clanMe").clan.store[0];
  assert.equal(item.type, "dash");
  assert.ok(!JSON.stringify(ana.sent).includes("cid-"), "no CID goes to the page");
  await s.say(ana, { t: "clanStoreTake", item: item.item });
  assert.deepEqual(packs.get("cid-ana").pack.map((x) => [x.type, x.count, x.left]), [["dash", 1, 9]]);
});

test("ClanKeeper: moveCounts sums the guest's deliveries into the account's, also as an owner", () => {
  const k = new ClanKeeper({ record: memoryClanRecord(), clock: fakeClock(), saveMs: 500, onErr: () => {} });
  k.addDelivered("pg", "po"); k.addDelivered("pa", "po"); k.addDelivered("pa", "po");
  k.addDelivered("px", "pg"); k.addDelivered("px", "pa");
  k.moveCounts("pg", "pa");
  assert.equal(k.delivered("pa"), 3);
  assert.equal(k.delivered("pg"), 0);
  assert.equal(k.deliveredTo("pa", ["po"]), 3);
  assert.equal(k.deliveredTo("px", ["pa"]), 2, "deliveries to the guest's mazes count as the account's");
  assert.equal(k.deliveredTo("px", ["pg"]), 0);
});

test("ClanSide: a guest who logs in keeps the clan under the account (playerMoved)", async () => {
  const s = await setup();
  const gst = s.join("g-guest");
  await s.say(gst, { t: "clanHello", nick: "GST" });
  await s.say(gst, { t: "clanCreate", name: "Requiem", tag: "RQM" });
  gst.cid = "u-acc";   // PlayerMove gives the socket the account's id, then tells
  s.events.emit("playerMoved", { from: "g-guest", to: "u-acc" });
  await s.side.settled();
  assert.equal(s.keeper.ids.cidOf(lastOf(gst, "clanYou").id), "u-acc", "the page hears its new name");
  assert.equal(lastOf(gst, "clanMe").clan.tag, "RQM");
  assert.ok(!JSON.stringify(gst.sent).includes("u-acc"), "no CID goes to the page");
  assert.equal(s.side.frameOf("u-acc"), lastOf(gst, "clanMe").clan.frame);
  assert.equal(s.side.frameOf("g-guest"), null);
});

test("ClanSide: playerMoved of a guest the clans never saw changes nothing", async () => {
  const s = await setup();
  s.events.emit("playerMoved", { from: "g-none", to: "u-acc" });
  await s.side.settled();
  assert.equal(s.keeper.state === null || !Object.keys(s.keeper.state.players).length, true);
});
