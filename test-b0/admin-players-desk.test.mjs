// admin-players-desk.test.mjs — players-admin Task 10: the admin page's
// Players messages (adminPlayers, adminVisits, adminBan, adminUnban) on an
// admin socket, with fake sockets, an injected clock, the real BanBook and
// the memory visit record; then the real players side (tracker -> directory
// -> ban -> BanGate) for the ip format; and the router's admin gate (Review
// Focus 5).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";

const require = createRequire(import.meta.url);
const N = require("../src/config/relay-numbers.cjs");
const { AdminPlayersDesk } = require("../server/admin/admin-players-desk.cjs");
const { BanBook } = require("../server/players/ban-book.cjs");
const { BanGate } = require("../server/players/ban-gate.cjs");
const { memoryBanRecord } = require("../server/players/ban-record.cjs");
const { memoryVisitRecord } = require("../server/players/visit-record.cjs");
const { AdminFeed } = require("../server/admin/admin-feed.cjs");
const { AdminIdentity } = require("../server/admin/admin-identity.cjs");
const { FakeAuth } = require("../server/auth/fake-auth.cjs");
const { MessageRouter } = require("../server/protocol/message-router.cjs");
const { buildPlayersSide } = require("../server/compose/players-side.cjs");
const { RelayEvents } = require("../server/events.cjs");
const { dailyBudget } = require("../server/store/daily-budget.cjs");
const { FakeGeo } = require("../server/geo/fake-geo.cjs");

const NOW = Date.UTC(2026, 11, 21, 15, 0, 0);
const DAY = 86400000;

const sock = (extra = {}) => {
  const s = { room: null, idx: -1, readyState: 1, sent: [], closed: 0, ...extra };
  s.send = (m) => s.sent.push(JSON.parse(m));
  s.close = () => { s.closed++; s.readyState = 3; };
  return s;
};
const dirRow = (pid, o = {}) => ({ pid, nick: "", kind: "guest", first: 1, last: 1, ip: "", country: "",
                                   city: "", totalMs: 0, visits: 0, ...o });
const fakeDirectory = (rows) => ({
  rows: () => rows.map((r) => ({ ...r })),
  get: (pid) => { const r = rows.find((x) => x.pid === pid); return r ? { ...r } : null; },
});

function deskOf({ rows = [], live = [], clients = [], nums, visits = memoryVisitRecord() } = {}) {
  const clock = { t: NOW, now: () => clock.t };
  let n = 0;
  const bans = new BanBook({ record: memoryBanRecord(), queue: { add() {} }, clock, ids: () => "ban" + ++n });
  const desk = new AdminPlayersDesk({ directory: fakeDirectory(rows), tracker: { live: () => live }, bans, visits,
                                      clients: () => clients, clock, ...(nums ? { nums } : {}) });
  return { desk, table: desk.table(), bans, clock, visits };
}
const last = (ws) => ws.sent[ws.sent.length - 1];

test("table(): exactly the four Players messages", () => {
  assert.deepEqual(Object.keys(deskOf().table).sort(), ["adminBan", "adminPlayers", "adminUnban", "adminVisits"]);
});

test("adminPlayers: shape, live first then last desc, ban id, stats and geoNote", () => {
  const rows = [dirRow("old", { nick: "Old", last: NOW - 3 * DAY, ip: "1.1.1.1", country: "BG", city: "Sofia",
                                totalMs: 5, visits: 2, first: 10 }),
                dirRow("new", { last: NOW - 1000 }),
                dirRow("liv", { last: NOW - 5 * DAY, ip: "2.2.2.2" })];
  const live = [{ pid: "liv", nick: "L", kind: "guest", ip: "3.3.3.3", country: "DE", city: "Berlin", start: NOW - 50 },
                { pid: "fresh", nick: "F", kind: "account", ip: "4.4.4.4", country: "", city: "", start: NOW - 10 }];
  const { table, bans } = deskOf({ rows, live });
  const ban = bans.add({ pid: "old", ip: null, days: 1 });
  const ws = sock({ admin: true });
  table.adminPlayers(ws, { t: "adminPlayers" });
  const out = last(ws);
  assert.equal(out.t, "adminPlayers");
  assert.equal(out.geoNote, true);
  assert.equal(out.more, false);
  // live first (by last desc among them: a live player with no row yet has last 0), then last desc
  assert.deepEqual(out.rows.map((r) => r.pid), ["liv", "fresh", "new", "old"]);
  assert.deepEqual(out.rows[3], { pid: "old", nick: "Old", kind: "guest", first: 10, last: NOW - 3 * DAY,
                                  ip: "1.1.1.1", country: "BG", city: "Sofia", totalMs: 5, visits: 2,
                                  live: false, ban: ban.id });
  // a live player: the current address and place; a live player with no row yet is listed
  assert.equal(out.rows[0].ip, "3.3.3.3");
  assert.equal(out.rows[0].country, "DE");
  assert.equal(out.rows[0].live, true);
  assert.deepEqual(out.rows[1], { pid: "fresh", nick: "F", kind: "account", first: NOW - 10, last: 0, ip: "4.4.4.4",
                                  country: "", city: "", totalMs: 0, visits: 0, live: true, ban: null });
  assert.deepEqual(out.stats, { now: 2, today: 3, week: 4, countries: [["?", 2], ["BG", 1], ["DE", 1]] });
  assert.deepEqual(out.bans, [{ id: ban.id, pid: "old", ip: null, until: NOW + DAY, at: NOW, lifted: null }]);
});

test("adminPlayers q: a case-insensitive part of nick, pid, ip, country or city; cut to NICK_MAX*2", () => {
  const rows = [dirRow("g-abc", { nick: "Zorro" }), dirRow("g-def", { ip: "10.0.0.7" }),
                dirRow("g-ghi", { country: "BG", city: "Plovdiv" }), dirRow("g-jkl")];
  const { table } = deskOf({ rows });
  const pids = (q) => { const ws = sock({ admin: true }); table.adminPlayers(ws, { t: "adminPlayers", q }); return last(ws).rows.map((r) => r.pid).sort(); };
  assert.deepEqual(pids("zOR"), ["g-abc"]);
  assert.deepEqual(pids("DEF"), ["g-def"]);
  assert.deepEqual(pids("0.0.7"), ["g-def"]);
  assert.deepEqual(pids("bg"), ["g-ghi"]);
  assert.deepEqual(pids("plov"), ["g-ghi"]);
  assert.deepEqual(pids(""), ["g-abc", "g-def", "g-ghi", "g-jkl"]);
  assert.deepEqual(pids(42), ["g-abc", "g-def", "g-ghi", "g-jkl"], "a q that is not a string is no filter");
  // q is cut to NICK_MAX*2: a longer q whose cut part is in a field still finds it
  const cut = N.NICK_MAX * 2;
  const { table: t2 } = deskOf({ rows: [dirRow("a".repeat(cut)), dirRow("b")] });
  const ws = sock({ admin: true });
  t2.adminPlayers(ws, { t: "adminPlayers", q: "A".repeat(cut) + "Z" });
  assert.deepEqual(last(ws).rows.map((r) => r.pid), ["a".repeat(cut)]);
});

test("adminPlayers: the cap cuts the newest ADMIN_PLAYERS_MAX and says more", () => {
  const rows = Array.from({ length: 5 }, (_, i) => dirRow("p" + i, { last: NOW - i }));
  const { table } = deskOf({ rows, nums: { ...N, ADMIN_PLAYERS_MAX: 3 } });
  const ws = sock({ admin: true });
  table.adminPlayers(ws, { t: "adminPlayers" });
  assert.deepEqual(last(ws).rows.map((r) => r.pid), ["p0", "p1", "p2"]);
  assert.equal(last(ws).more, true);
  table.adminPlayers(ws, { t: "adminPlayers", q: "p4" });
  assert.equal(last(ws).more, false);
});

test("adminVisits: pages of VISITS_PAGE, newest first, then next null; read on demand", async () => {
  const visits = memoryVisitRecord();
  const v = (start, tab = "t1") => ({ pid: "g-p", kind: "guest", nick: "P", ip: "9.9.9.9", country: "BG", city: "S",
                                      start, end: start + 10, ms: 10, tab });
  for (let i = 1; i <= 5; i++) await visits.append(v(1000 * i));
  await visits.append({ ...v(9000), pid: "g-other" });
  const { table } = deskOf({ visits, nums: { ...N, VISITS_PAGE: 3 } });
  const ws = sock({ admin: true });
  await table.adminVisits(ws, { t: "adminVisits", pid: "g-p" });
  const p1 = last(ws);
  assert.equal(p1.t, "adminVisits");
  assert.equal(p1.pid, "g-p");
  assert.deepEqual(p1.items.map((x) => x.start), [5000, 4000, 3000]);
  assert.deepEqual(p1.items[0], { start: 5000, end: 5010, ms: 10, ip: "9.9.9.9", country: "BG", city: "S", nick: "P", kind: "guest" });
  assert.equal(typeof p1.next, "string");
  await table.adminVisits(ws, { t: "adminVisits", pid: "g-p", before: p1.next });
  const p2 = last(ws);
  assert.deepEqual(p2.items.map((x) => x.start), [2000, 1000]);
  assert.equal(p2.next, null);
  // a visit that lands later is seen by the next ask (no cache)
  await visits.append(v(7000));
  await table.adminVisits(ws, { t: "adminVisits", pid: "g-p" });
  assert.equal(last(ws).items[0].start, 7000);
});

test("adminVisits: a bad pid or before gives an empty page", async () => {
  const visits = memoryVisitRecord();
  await visits.append({ pid: "g-p", kind: "guest", nick: "", ip: "", country: "", city: "", start: 1, end: 2, ms: 1, tab: "t" });
  const { table } = deskOf({ visits });
  for (const m of [{ pid: 5 }, { pid: "" }, { pid: "a~b" }, { pid: "x".repeat(200) }, { pid: "g-p", before: 3 }]) {
    const ws = sock({ admin: true });
    await table.adminVisits(ws, { t: "adminVisits", ...m });
    assert.deepEqual(last(ws), { t: "adminVisits", pid: typeof m.pid === "string" ? m.pid.slice(0, N.ADMIN_ID_MAX) : "", items: [], next: null }, JSON.stringify(m));
  }
});

test("adminVisits: a failing store answers an empty page and logs no ip or pid", async () => {
  const lines = [];
  const clock = { now: () => NOW };
  const bans = new BanBook({ record: memoryBanRecord(), queue: { add() {} }, clock, ids: () => "b" });
  const desk = new AdminPlayersDesk({ directory: fakeDirectory([]), tracker: { live: () => [] }, bans, clients: () => [],
                                      clock, log: (s) => lines.push(s),
                                      visits: { page: () => Promise.reject(new Error("down 1.2.3.4")) } });
  const ws = sock({ admin: true });
  await desk.table().adminVisits(ws, { t: "adminVisits", pid: "g-secret" });
  assert.deepEqual(last(ws), { t: "adminVisits", pid: "g-secret", items: [], next: null });
  assert.equal(lines.length, 1);
  assert.doesNotMatch(lines[0], /1\.2\.3\.4|g-secret/);
});

test("adminBan player: the pid's sockets are kicked and counted, admins never; then a fresh adminPlayers", () => {
  const a = sock({ cid: "g-bad", addr: "5.5.5.5" }), b = sock({ cid: "g-bad", addr: "6.6.6.6" });
  const other = sock({ cid: "g-ok", addr: "5.5.5.5" }), adm = sock({ admin: true, cid: "", addr: "5.5.5.5" });
  const { table, bans } = deskOf({ rows: [dirRow("g-bad", { ip: "5.5.5.5" })], clients: [a, b, other, adm] });
  table.adminBan(adm, { t: "adminBan", pid: "g-bad", scope: "player", days: 7 });
  const [reply, list] = adm.sent;
  assert.equal(reply.t, "adminBan");
  assert.equal(reply.ok, true);
  assert.equal(reply.kicked, 2);
  assert.deepEqual(reply.ban, { id: "ban1", pid: "g-bad", ip: null, until: NOW + 7 * DAY, at: NOW, lifted: null });
  assert.equal(a.closed + b.closed, 2);
  assert.equal(other.closed, 0);
  assert.equal(adm.closed, 0);
  assert.deepEqual(a.sent, [{ t: "ident", k: "banned" }]);
  assert.equal(list.t, "adminPlayers");
  assert.equal(list.rows[0].ban, "ban1");
  assert.equal(bans.list().length, 1);
});

test("adminBan playerIp: the row's last ip is banned too; its other sockets go", () => {
  const same = sock({ cid: "g-x", addr: "5.5.5.5" }), adm = sock({ admin: true });
  const { table } = deskOf({ rows: [dirRow("g-bad", { ip: "5.5.5.5" })], clients: [same, adm] });
  table.adminBan(adm, { t: "adminBan", pid: "g-bad", scope: "playerIp", days: 0 });
  assert.deepEqual(adm.sent[0].ban, { id: "ban1", pid: "g-bad", ip: "5.5.5.5", until: null, at: NOW, lifted: null });
  assert.equal(adm.sent[0].kicked, 1);
  assert.equal(same.closed, 1);
});

test("adminBan refusals: bad fields, days outside BAN_DAYS, no player, no ip; nothing is added or resent", () => {
  const { table, bans } = deskOf({ rows: [dirRow("g-noip"), dirRow("g-ip", { ip: "1.1.1.1" }),
                                          dirRow("g-lan", { ip: "172.18.0.1" }), dirRow("g-lo", { ip: "127.0.0.1" }),
                                          dirRow("g-ll", { ip: "169.254.3.4" }), dirRow("g-v6lo", { ip: "::1" })] });
  const cases = [
    [{ pid: "g-ip", scope: "player", days: 3 }, "bad"],
    [{ pid: "g-ip", scope: "player", days: "1" }, "bad"],
    [{ pid: "g-ip", scope: "all", days: 1 }, "bad"],
    [{ pid: "g-ip", scope: "toString", days: 1 }, "bad"],
    [{ pid: 7, scope: "player", days: 1 }, "bad"],
    [{ pid: "", scope: "player", days: 1 }, "bad"],
    [{ pid: "g-none", scope: "player", days: 1 }, "noPlayer"],
    [{ pid: "g-noip", scope: "playerIp", days: 1 }, "noIp"],
    // final fix wave I1: a private, loopback or link-local address is no player's own
    [{ pid: "g-lan", scope: "playerIp", days: 1 }, "noIp"],
    [{ pid: "g-lo", scope: "playerIp", days: 1 }, "noIp"],
    [{ pid: "g-ll", scope: "playerIp", days: 1 }, "noIp"],
    [{ pid: "g-v6lo", scope: "playerIp", days: 1 }, "noIp"],
  ];
  for (const [m, why] of cases) {
    const ws = sock({ admin: true });
    table.adminBan(ws, { t: "adminBan", ...m });
    assert.deepEqual(ws.sent, [{ t: "adminBan", ok: false, why }], JSON.stringify(m));
  }
  assert.equal(bans.list().length, 0);
});

test("adminBan: a BanBook that throws \"ban: …\" answers bad", () => {
  const clock = { now: () => NOW };
  const throwing = new AdminPlayersDesk({ directory: fakeDirectory([dirRow("g-a", { ip: "1.1.1.1" })]),
                                          tracker: { live: () => [] }, visits: memoryVisitRecord(), clients: () => [], clock,
                                          bans: { add: () => { throw new Error("ban: nope"); }, list: () => [], activeFor: () => null } });
  const ws = sock({ admin: true });
  throwing.table().adminBan(ws, { t: "adminBan", pid: "g-a", scope: "player", days: 1 });
  assert.deepEqual(ws.sent, [{ t: "adminBan", ok: false, why: "bad" }]);
});

test("adminUnban: the ban is lifted and stays in bans; an unknown id is ok:false", () => {
  const { table, bans, clock } = deskOf({ rows: [dirRow("g-a")] });
  const ban = bans.add({ pid: "g-a", ip: null, days: 1 });
  clock.t += 5;
  const ws = sock({ admin: true });
  table.adminUnban(ws, { t: "adminUnban", id: ban.id });
  assert.deepEqual(ws.sent[0], { t: "adminUnban", ok: true, id: ban.id });
  const list = ws.sent[1];
  assert.equal(list.t, "adminPlayers");
  assert.deepEqual(list.bans, [{ ...ban, lifted: NOW + 5 }]);
  assert.equal(list.rows[0].ban, null);
  for (const id of ["nope", 5, ""]) {
    const w2 = sock({ admin: true });
    table.adminUnban(w2, { t: "adminUnban", id });
    assert.deepEqual(w2.sent[0], { t: "adminUnban", ok: false, id: typeof id === "string" ? id : "" });
    assert.equal(w2.sent[1].t, "adminPlayers");
  }
});

test("a closed admin socket hears nothing", async () => {
  const { table } = deskOf({ rows: [dirRow("g-a")] });
  const ws = sock({ admin: true, readyState: 3 });
  table.adminPlayers(ws, { t: "adminPlayers" });
  await table.adminVisits(ws, { t: "adminVisits", pid: "g-a" });
  assert.deepEqual(ws.sent, []);
});

// ---- the real players side: tracker -> directory row ip -> playerIp ban -> BanGate ----
test("players side: a playerIp ban takes the row's ws.addr and BanGate.refusesAddr refuses that addr", async () => {
  const clock = { t: NOW, now: () => clock.t, setTimeout: () => 0, clearTimeout: () => {} };
  const events = new RelayEvents();
  const players = buildPlayersSide({ db: null, documentId: null, dataPath: "", fs, clock,
                                     budget: dailyBudget({ clock, log: () => {} }), events, log: () => {},
                                     geo: FakeGeo({}), ids: () => "ban-1" });
  await players.start();
  const addr = "203.0.113.9";   // as clientKey(req) gives it: the socket's ws.addr
  const p = sock({ cid: "g-pl", tab: "t1", kind: "guest", addr });
  events.emit("identified", p);
  events.emit("socketClosed", p);   // (tracker.leave "close": the grace timer is a no-op here)
  players.tracker.stop();           // the visit ends: the directory row takes its ip
  assert.equal(players.directory.get("g-pl").ip, addr);
  const adm = sock({ admin: true });
  const later = sock({ cid: "g-pl", tab: "t2", kind: "guest", addr });
  const desk = new AdminPlayersDesk({ directory: players.directory, tracker: players.tracker, bans: players.bans,
                                      visits: players.visits, clients: () => [later, adm], clock });
  desk.table().adminBan(adm, { t: "adminBan", pid: "g-pl", scope: "playerIp", days: 1 });
  assert.equal(adm.sent[0].ok, true);
  assert.equal(adm.sent[0].ban.ip, addr);
  assert.equal(adm.sent[0].kicked, 1);
  assert.equal(new BanGate({ bans: players.bans }).refusesAddr(addr), true);
  assert.equal(players.gate.refusesAddr(addr), true);
  assert.equal(players.gate.refusesAddr("203.0.113.10"), false);
  await players.stop();
});

// ---- Review Focus 5: the router's admin gate ----
test("router: a non-admin socket's Players messages are dropped; the admin's are answered", async () => {
  const { desk, bans } = deskOf({ rows: [dirRow("g-a", { ip: "1.1.1.1" })] });
  const clock = { now: () => NOW, setInterval: () => 1, clearInterval: () => {},
                  setTimeout: () => 0, clearTimeout: () => {} };   // final fix wave T2: the login's check timer
  const feed = new AdminFeed({
    auth: new FakeAuth({ tok: { uid: "u", verified: true, email: "owner@example.test", emailVerified: true } }),
    identity: new AdminIdentity({ email: "owner@example.test" }), waitMs: 0, tries: 5, listMs: 1000,
    relayNums: {}, std: "x", registry: { values: () => [], get: () => null }, records: { ownedRec: () => null },
    queries: {}, roomWake: {}, refuseC: () => {}, clients: () => [], clock, more: desk.table() });
  const router = new MessageRouter({ admin: feed, idMax: 32, before: {}, guard: () => false, table: {} });
  const msg = (o) => Buffer.from(JSON.stringify(o));
  const player = sock(), adm = sock();
  router.onMessage(adm, msg({ t: "admin", token: "tok" }));
  await new Promise((r) => setImmediate(r));
  assert.equal(adm.admin, true);
  adm.sent.length = 0;
  for (const m of [{ t: "adminPlayers" }, { t: "adminVisits", pid: "g-a" },
                   { t: "adminBan", pid: "g-a", scope: "player", days: 1 }, { t: "adminUnban", id: "x" }])
    router.onMessage(player, msg(m));
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(player.sent, [], "a player hears nothing");
  assert.equal(bans.list().length, 0, "and bans no one");
  router.onMessage(adm, msg({ t: "adminPlayers" }));
  assert.equal(adm.sent[0].t, "adminPlayers");
  assert.equal(adm.sent[0].rows[0].ip, "1.1.1.1");
});

// ---- the composition: buildAdminSide puts the desk in the feed's `more` when it has the players side ----
test("buildAdminSide: with players the feed handles the four Players messages; without, none", () => {
  const { buildAdminSide } = require("../server/compose/admin-side.cjs");
  const { RoomRegistry } = require("../server/rooms/room-registry.cjs");
  const L = require("../server/config/relay-limits.cjs");
  const clock = { now: () => NOW, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {} };
  const side = (players) => buildAdminSide({ auth: null, adminEmail: "", players, L, relayNums: {}, std: "x",
    registry: new RoomRegistry({ endedMs: 0, clock }), records: { ownedRec: () => null }, homes: {},
    knowledge: { onPushAll: () => {} }, queries: {}, roomWake: {}, refuseC: () => {}, clients: () => [], clock,
    events: { on: () => {} }, store: {}, exit: () => {}, world: { forms: [] } });
  const { bans } = deskOf();
  const players = { directory: fakeDirectory([]), tracker: { live: () => [] }, bans, visits: memoryVisitRecord() };
  const types = ["adminPlayers", "adminVisits", "adminBan", "adminUnban"];
  assert.deepEqual(types.map((t) => side(players).handles(t)), [true, true, true, true]);
  assert.deepEqual(types.map((t) => side(undefined).handles(t)), [false, false, false, false]);
});
