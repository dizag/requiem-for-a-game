// admin-feed.test.mjs — SOLID split Task 12: AdminFeed (the admin login,
// the room list, the watch, the seat labels, an admin socket's room
// messages). Unit tests with fake sockets, clock and RoomWake; one
// in-process relay (port 0) for the router's "admin socket only" check.
// The password here is a throwaway test value, set before the relay loads.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { AdminFeed } = require("../server/admin/admin-feed.cjs");
const { RoomRegistry } = require("../server/rooms/room-registry.cjs");
const { SeatQueries } = require("../server/rooms/seat-queries.cjs");
const { WebSocket } = require("ws");
const PASS = "t12-throwaway";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const sock = (extra = {}) => {
  const s = { room: null, idx: -1, readyState: 1, sent: [], closed: 0, ...extra };
  s.send = (m) => s.sent.push(JSON.parse(m));
  s.close = () => { s.closed++; s.readyState = 3; };
  return s;
};
const make = ({ pass = PASS, clients = [], map } = {}) => {
  let t = 100000;
  const ivs = [];
  const clock = { now: () => t, set: (v) => { t = v; }, setTimeout: () => 0, clearTimeout: () => {},
                  setInterval: (fn, ms) => { ivs.push({ fn, ms, on: true }); return ivs.length; },
                  clearInterval: (i) => { if (ivs[i - 1]) ivs[i - 1].on = false; } };
  const registry = new RoomRegistry({ endedMs: 60000, clock });
  const refused = [];
  const watched = [];
  const feed = new AdminFeed({
    pass, waitMs: 2000, tries: 5, listMs: 1000,
    relayNums: { ATTACK_COOL_MS: 1, RESUME_MS: 2, AWAY_MS: 3, LAG_CUT: 4, XC_HOLD_MS: 5, ADMIN_LIST_MS: 1000 },
    std: "abcd1234", registry, records: { ownedRec: () => null }, queries: new SeatQueries(),
    roomWake: { watchAsleep: (r, ws) => { watched.push(["asleep", r.code]); return true; },
                watchRunning: (r, ws) => { watched.push(["running", r.code]); ws.room = r; return true; } },
    refuseC: (ws, key) => refused.push(key), clients: () => clients, clock, ...(map ? { map } : {}) });
  return { feed, registry, refused, watched, clock, ivs };
};
const room = (code, extra = {}) => ({ code, N: 2, players: [null, null], watch: [], rules: "abcd1234",
                                      kind: "room", started: true, ...extra });

test("a wrong password is refused and the socket stays non-admin", () => {
  const { feed, clock } = make();
  const ws = sock();
  feed.onAdmin(ws, { t: "admin", pass: "nope" });
  assert.deepEqual(ws.sent, [{ t: "admin", ok: false, why: "bad" }]);
  assert.ok(!ws.admin);
  feed.onAdmin(ws, { t: "admin", pass: PASS });          // within the wait
  assert.deepEqual(ws.sent[1], { t: "admin", ok: false, why: "wait" });
  assert.ok(!ws.admin);
  for (let i = 1; i < 5; i++) { clock.set(100000 + i * 3000); feed.onAdmin(ws, { t: "admin", pass: "x" }); }
  assert.equal(ws.closed, 1, "the 5th wrong one closes it");
  assert.ok(!ws.admin);
});

test("no password = the login is off; a socket in a room is busy", () => {
  const off = make({ pass: "" });
  const a = sock();
  off.feed.onAdmin(a, { t: "admin", pass: "" });
  assert.deepEqual(a.sent, [{ t: "admin", ok: false, why: "off" }]);
  const { feed } = make();
  const b = sock({ idx: 0 });
  feed.onAdmin(b, { t: "admin", pass: PASS });
  assert.deepEqual(b.sent, [{ t: "admin", ok: false, why: "busy" }]);
});

test("an admin socket gets the list right after login", () => {
  const { feed, registry } = make();
  registry.set("R1", room("R1", { players: [sock({ nick: "a" }), null] }));
  const ws = sock({ cid: "C1" });
  feed.onAdmin(ws, { t: "admin", pass: PASS, id: "C1" });
  assert.equal(ws.admin, true);
  assert.equal(ws.cid, "");
  assert.deepEqual(ws.sent[0], { t: "admin", ok: true, relay: { attackCoolMs: 1, resumeMs: 2, awayMs: 3,
                                                                lagCut: 4, xcHoldMs: 5, listMs: 1000 },
                                // owner 2026-12-13: no tune / no grow wired here: read-only, no forms
                                tune: { on: false, bounds: {}, saved: {} }, grow: { forms: [], max: 0 },
                                game: { on: false, editable: [], saved: {} } });
  assert.equal(ws.sent[1].t, "adminRooms");
  assert.deepEqual(ws.sent[1].rooms.map((r) => [r.code, r.players, r.state, r.watchable]),
                   [["R1", 1, "running", true]]);
});

test("the list timer sends to listening admin sockets only, and stops", () => {
  const listening = sock({ admin: true });
  const inRoom = sock({ admin: true, room: {} });
  const player = sock();
  const { feed, ivs } = make({ clients: [listening, inRoom, player] });
  feed.start();
  assert.equal(ivs.length, 1);
  assert.equal(ivs[0].ms, 1000);
  ivs[0].fn();
  assert.equal(listening.sent.length, 1);
  assert.equal(listening.sent[0].t, "adminRooms");
  assert.equal(inRoom.sent.length + player.sent.length, 0);
  feed.stop();
  assert.equal(ivs[0].on, false);
});

// admin world map Task 1: the map goes with the list (after login, the
// timer) and on sendMapAll, to listening admin sockets only
const MAP = { out: () => JSON.stringify({ t: "adminMap", squares: [] }) };
test("with a map: login sends it after the list; the timer and sendMapAll send it", () => {
  const listening = sock({ admin: true });
  const inRoom = sock({ admin: true, room: {} });
  const player = sock();
  const { feed, ivs } = make({ clients: [listening, inRoom, player], map: MAP });
  const ws = sock();
  feed.onAdmin(ws, { t: "admin", pass: PASS });
  assert.deepEqual(ws.sent.map((m) => m.t), ["admin", "adminRooms", "adminMap"]);
  feed.start();
  ivs[0].fn();
  assert.deepEqual(listening.sent.map((m) => m.t), ["adminRooms", "adminMap"]);
  feed.sendMapAll();
  assert.deepEqual(listening.sent.map((m) => m.t), ["adminRooms", "adminMap", "adminMap"]);
  assert.equal(inRoom.sent.length + player.sent.length, 0);
});

test("without a map: no map message, sendMapAll sends nothing", () => {
  const listening = sock({ admin: true });
  const { feed } = make({ clients: [listening] });
  feed.sendMapAll();
  assert.equal(listening.sent.length, 0);
});

test("an admin socket's room messages: the table", () => {
  const { feed, registry, refused, watched } = make();
  for (const t of ["join", "create", "resume", "start", "leave", "X", "XC", "O", "snap"])
    assert.ok(feed.handles(t), t);
  for (const t of ["home", "I", "admin", "toString"]) assert.ok(!feed.handles(t), t);
  const ws = sock({ admin: true });
  feed.handle(ws, { t: "create" });
  feed.handle(ws, { t: "resume" });
  feed.handle(ws, { t: "join", room: "nope", watch: true, rules: "abcd1234" });
  assert.deepEqual(refused, ["refused.admin", "refused.admin", "refused.admin"]);
  registry.set("R2", room("R2", { players: [sock({ nick: "zed" }), null], seatNick: [null, "old"] }));
  feed.handle(ws, { t: "join", room: "r2", watch: true, rules: "other" });
  assert.equal(refused.at(-1), "refused.rules");
  feed.handle(ws, { t: "join", room: "r2", watch: true, rules: "abcd1234" });
  assert.deepEqual(watched, [["running", "R2"]]);
  assert.deepEqual(ws.sent.at(-1), { t: "names", names: ["zed", null] });
  feed.handle(ws, { t: "join", room: "r2", watch: true, rules: "abcd1234" });   // already in a room
  assert.equal(watched.length, 1);
});

test("sendNames reaches the admin watchers only", () => {
  const { feed } = make();
  const adm = sock({ admin: true });
  const page = sock();
  const r = room("R3", { players: [sock({ nick: "p" }), null], watch: [adm, page] });
  feed.sendNames(r);
  assert.deepEqual(adm.sent, [{ t: "names", names: ["p", null] }]);
  assert.equal(page.sent.length, 0);
});

// ---- the router on a real relay: the admin table is for admin sockets ----
const saved = { pass: process.env.PAC_ADMIN_PASS, open: process.env.PAC_DEBUG_OPEN, data: process.env.PAC_DATA };
process.env.PAC_ADMIN_PASS = PASS;
delete process.env.PAC_DEBUG_OPEN;
delete process.env.PAC_DATA;
const { startServer } = require("../net-server.js");
const srv = await startServer(0);
const PORT = srv.address().port;
after(() => {
  srv.close();
  for (const [k, v] of [["PAC_ADMIN_PASS", saved.pass], ["PAC_DEBUG_OPEN", saved.open], ["PAC_DATA", saved.data]])
    if (v == null) delete process.env[k]; else process.env[k] = v;
});
const client = () => new Promise((res, rej) => {
  const c = { msgs: [], ws: new WebSocket("ws://127.0.0.1:" + PORT + "/room") };
  c.ws.on("error", rej);
  c.ws.on("message", (b) => { try { c.msgs.push(JSON.parse(b.toString())); } catch (e) {} });
  c.send = (m) => c.ws.send(JSON.stringify(m));
  c.ws.on("open", () => res(c));
});

test("an admin message type is ignored on a non-admin socket", async () => {
  const player = await client();
  const adm = await client();
  adm.send({ t: "admin", pass: PASS });
  await sleep(150);
  assert.ok(adm.msgs.some((m) => m.t === "admin" && m.ok === true));
  for (const c of [player, adm]) c.send({ t: "create", room: "T12X", id: "cid-t12" });
  await sleep(250);
  const refusedAdmin = (c) => c.msgs.some((m) => m.t === "C" && m.refused && m.key === "refused.admin");
  assert.ok(refusedAdmin(adm), "an admin socket's create is refused.admin");
  assert.ok(!refusedAdmin(player), "a player's create goes the player's way");
  player.ws.close(); adm.ws.close();
});
