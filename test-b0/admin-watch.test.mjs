// admin-watch.test.mjs — admin page Task 7: the rooms list and watching one
// room live.
//  1. pickRoom(state, row): a non-watchable row (or the room already
//     watched) -> none; a watchable row -> watch on its map.
//  2. watchStep(state, event): the controller's transitions (pick / gone /
//     stop) as a dispatch table; a closed watch -> {view:"list",
//     note:"admin.roomGone"}, a refusal -> admin.refused.<key>.
//  3. relay-net with the admin option against a real relay: {t:"admin",
//     token} first (players-admin Task 2: the owner's verified Google token;
//     the child relay gets a FakeAuth through test-b0/fixtures/
//     fake-auth-relay.cjs and PAC_ADMIN_EMAIL=owner@example.test), a join with watch:true and no id (no start, no home); the
//     watch bundle, {t:"names"} -> onNames; the admin takes no seat; the room
//     wiped (its last player leaves) -> the net reports closed -> roomGone.
//  4. A page with other rules -> refused.rules (admin.refused.rules says
//     reload the page); a wrong token -> the watch is refused, no hang.
//  5. buildAdminSide in-process with a FakeAuth: only the owner's verified
//     token logs in; no owner e-mail -> off.
// Relays on ports 8820..8823, each its own child process, killed at the end.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pickRoom, watchStep, WATCH0, roomRow } from "../src/app/admin/model.js";
import { createRelayNet } from "../src/adapters/net-relay/relay-net.js";
import en from "../src/lang/en.js";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { WebSocket } = require("ws");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TOKEN = "tok-owner";             // fake-auth-relay.cjs: the owner's token
const OWNER = "owner@example.test";
const ADMIN_ENV = { PAC_ADMIN_EMAIL: OWNER };
const PRELOAD = path.join(ROOT, "test-b0", "fixtures", "fake-auth-relay.cjs");
const Core = await import("./fixtures/core.mjs");
const STD_IDS = Core.STD_PLUGINS.map((p) => p.id);
const RULES_HEX = (Core.sessionHash(Core.loadPlugins(Core.STD_PLUGINS)) >>> 0)
  .toString(16).padStart(8, "0");

/* ---------- 1. pickRoom ---------- */

const row = (o) => ({ code: "AB", map: "weave", kind: "room", mode: undefined, players: 1, N: 2,
                      state: "running", watchable: true, ...(o || {}) });

test("pickRoom: a watchable row -> watch on its map", () => {
  assert.deepEqual(pickRoom(WATCH0, row()), { action: "watch", map: "weave" });
  assert.deepEqual(pickRoom(WATCH0, row({ map: "" })), { action: "watch", map: "" });
  assert.deepEqual(pickRoom({ view: "watch", code: "ZZ", map: "", note: "" }, row({ state: "asleep" })),
                   { action: "watch", map: "weave" });
});

test("pickRoom: a non-watchable row -> none, whatever its why", () => {
  for (const why of ["oldPage", "testRules", "notStarted"])
    assert.deepEqual(pickRoom(WATCH0, row({ watchable: false, why })), { action: "none", map: "weave" });
});

test("pickRoom: the room already watched -> none", () => {
  assert.equal(pickRoom({ view: "watch", code: "AB", map: "weave", note: "" }, row()).action, "none");
});

/* ---------- 2. watchStep ---------- */

test("watchStep: pick a watchable row -> watch that code on its map; a non-watchable one changes nothing", () => {
  const s = watchStep(WATCH0, { k: "pick", row: row() });
  assert.deepEqual(s, { view: "watch", code: "AB", map: "weave", note: "" });
  assert.equal(watchStep(WATCH0, { k: "pick", row: row({ watchable: false, why: "notStarted" }) }), WATCH0);
});

test("watchStep: gone -> the list with admin.roomGone, or admin.refused.<key> for a refusal", () => {
  const w = { view: "watch", code: "AB", map: "", note: "" };
  assert.deepEqual(watchStep(w, { k: "gone", status: { dead: true, refused: "" } }),
                   { view: "list", code: "", map: "", note: "admin.roomGone" });
  for (const key of ["rules", "admin", "noMap", "archive"])
    assert.equal(watchStep(w, { k: "gone", status: { dead: true, refused: "refused." + key } }).note,
                 "admin.refused." + key);
  assert.equal(watchStep(w, { k: "gone", status: { dead: true, refused: "admin.why.bad" } }).note,
               "admin.refused.login");
  assert.equal(watchStep(w, { k: "gone", status: { dead: true, refused: "refused.other" } }).note,
               "admin.refused.other");
  assert.deepEqual(watchStep(w, { k: "stop" }), WATCH0);
  assert.equal(watchStep(w, { k: "nonsense" }), w);
});

test("every note watchStep gives is an en key; admin.refused.rules says reload the page", () => {
  for (const k of ["admin.roomGone", "admin.refused.rules", "admin.refused.admin", "admin.refused.noMap",
                   "admin.refused.archive", "admin.refused.login", "admin.refused.other"])
    assert.ok(Object.hasOwn(en, k), k);
  assert.match(en["admin.refused.rules"], /reload the page/i);
  for (const why of ["oldPage", "testRules", "notStarted"]) assert.ok(Object.hasOwn(en, "admin.why." + why), why);
});

test("watchStep: fail -> the list with the given note", () => {
  const w = { view: "watch", code: "AB", map: "x", note: "" };
  assert.deepEqual(watchStep(w, { k: "fail", note: "admin.watch.noMap" }),
                   { view: "list", code: "", map: "", note: "admin.watch.noMap" });
});

test("watchStep: a fail's params ride with the note (owner 2026-12-06: the text showed a bare {map})", () => {
  const w = { view: "watch", code: "AB", map: "x", note: "" };
  assert.deepEqual(watchStep(w, { k: "fail", note: "admin.watch.noMap", params: { map: "odd-map" } }),
                   { view: "list", code: "", map: "", note: "admin.watch.noMap", params: { map: "odd-map" } });
});

test("pickRoom: no row is no watch (the guard comes first)", () => {
  assert.deepEqual(pickRoom(WATCH0, null), { action: "none", map: "" });
  assert.deepEqual(pickRoom({ view: "watch", code: "AB", map: "", note: "" }, undefined), { action: "none", map: "" });
});

test("roomRow: the game mode (classic / conquest) is its own cell", () => {
  assert.equal(roomRow(row({ mode: "conquest" }), WATCH0).mode, en["admin.rooms.mode.conquest"]);
  assert.equal(roomRow(row({ mode: undefined }), WATCH0).mode, en["admin.rooms.mode.classic"]);
  const html = fs.readFileSync(path.join(ROOT, "admin.html"), "utf8");
  assert.match(html, /data-f="mode"/);
  assert.match(html, /data-t="admin.rooms.modeHead"/);
});

test("roomRow: an asleep room says so instead of 0 players; a non-watchable one says why", () => {
  const a = roomRow(row({ state: "asleep", players: 0, kind: "owned", owner: "ann" }), WATCH0);
  assert.equal(a.players, en["admin.rooms.playersAsleep"]);
  assert.equal(a.state, en["admin.rooms.state.asleep"]);
  assert.match(a.kind, /ann/);
  const n = roomRow(row({ watchable: false, why: "testRules", state: "running" }), WATCH0);
  assert.equal(n.watchable, false);
  assert.equal(n.note, en["admin.why.testRules"]);
  assert.equal(n.players, "1 of 2");
  const w = roomRow(row({ map: "" }), { view: "watch", code: "AB", map: "", note: "" });
  assert.equal(w.watching, true);
  assert.equal(w.map, en["admin.rooms.mapDefault"]);
});

/* ---------- 3–4. relay-net with the admin option on a real relay ---------- */

const relays = [];
after(() => { for (const r of relays) r.stop(); });

// test-b0/admin-relay.test.mjs's startRelay: a child relay on `port`
function startRelay(port, env) {
  const e = { ...process.env, PAC_PORT: String(port) };
  for (const k of ["PAC_ADMIN_PASS", "PAC_ADMIN_EMAIL", "PAC_FIREBASE_PROJECT", "PAC_DEBUG_OPEN", "PAC_ATTACK_COOL", "PAC_RESUME_MS", "PAC_LAG_CUT",
                   "PAC_AWAY_MS", "PAC_XC_HOLD"]) delete e[k];
  const proc = spawn(process.execPath, ["--require", PRELOAD, "net-server.js"], {
    cwd: ROOT, env: { ...e, ...(env || {}) }, stdio: ["ignore", "pipe", "pipe"] });
  const r = { proc, stop() { proc.removeAllListeners("exit"); proc.kill("SIGKILL"); } };
  relays.push(r);
  r.ready = new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error("relay did not start")), 8000);
    proc.stdout.on("data", (b) => {
      if (String(b).includes("HOST SERVER")) { clearTimeout(to); res(); }
    });
    proc.on("exit", (c) => { clearTimeout(to); rej(new Error("relay exited " + c)); });
  });
  return r;
}
function client(port) {
  return new Promise((res, rej) => {
    const c = { msgs: [], ws: new WebSocket("ws://127.0.0.1:" + port + "/room") };
    c.ws.on("error", rej);
    c.ws.on("message", (b) => { try { c.msgs.push(JSON.parse(b.toString())); } catch (e) {} });
    c.send = (m) => c.ws.send(JSON.stringify(m));
    c.ws.on("open", () => res(c));
  });
}
async function until(pred, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < (ms || 3000)) { if (pred()) return true; await sleep(15); }
  return false;
}
// a running 2-seat classic room with one player `nick`, its I frames to tick 29
async function soloRoom(port, code, nick) {
  const p = await client(port);
  p.send({ id: "CID-" + code, t: "create", room: code, N: 2, nick, seed: 5, proto: 1, rules: RULES_HEX });
  await sleep(100);
  p.send({ t: "start", now: 1 });
  assert.ok(await until(() => p.msgs.some((m) => m.t === "welcome")), "no welcome");
  for (let t = 0; t < 30; t += 10) p.send({ t: "I", tick: t, codes: new Array(10).fill(0) });
  await sleep(150);
  return p;
}
// the ws WebSocket, recording every frame the adapter sends. Until
// players-admin Task 3 moves relay-socket.js to {t:"admin", token}, the
// adapter's {t:"admin", pass} goes on the wire as {t:"admin", token}: the
// relay (Task 2) reads only the token.
const sent = [];
const asToken = (m) => (m.t === "admin" && Object.hasOwn(m, "pass") ? { t: "admin", token: m.pass } : m);
class RecWS extends WebSocket {
  send(s) { const m = asToken(JSON.parse(s)); sent.push(m); super.send(JSON.stringify(m)); }
}
const adminNet = (port, o) => createRelayNet({ url: "ws://127.0.0.1:" + port + "/room", id: "",
  admin: TOKEN, rulesHex: RULES_HEX, plugins: STD_IDS, WebSocket: RecWS, ...(o || {}) });

test("relay-net admin: admin first, a watch join with no id, the bundle and names; no seat; wiped room -> roomGone", async () => {
  const PORT = 8820;
  const r = startRelay(PORT, { ...ADMIN_ENV, PAC_DEBUG_OPEN: "1" });
  await r.ready;
  const p = await soloRoom(PORT, "AWN1", "ann");
  sent.length = 0;
  const names = [];
  const net = adminNet(PORT, { onNames: (n) => names.push(n) });
  net.onResume(() => {});
  const op = await net.open("AWN1", { watch: true, nick: "" });
  assert.equal(op.seat, -1);
  assert.ok(op.bundle, "no watch bundle");
  assert.deepEqual(sent[0], { t: "admin", token: TOKEN });
  const join = sent.find((m) => m.t === "join");
  assert.ok(join, "no join: " + JSON.stringify(sent));
  assert.equal(join.watch, true);
  assert.equal(join.rules, RULES_HEX);
  assert.equal(Object.hasOwn(join, "id"), false, "the admin join carries an id");
  assert.deepEqual(sent.filter((m) => m.t !== "admin" && m.t !== "join"), [], "the admin sent more");
  assert.ok(await until(() => names.length > 0), "no names");
  assert.deepEqual(names[names.length - 1], ["ann", null]);
  const d = await (await fetch("http://127.0.0.1:" + PORT + "/debug?room=AWN1")).json();
  assert.equal(d.стаи[0].играчи.length, 1, "the admin took a seat");
  assert.equal(net.status().watch, true);
  // the stream reaches the admin's feed
  const rxI = () => net.status().wire.filter((e) => e.d === "rx" && e.t === "I" && e.tk >= 30).length;
  for (let t = 30; t < 50; t += 10) p.send({ t: "I", tick: t, codes: new Array(10).fill(0) });
  assert.ok(await until(() => rxI() > 0), "no stream");
  // the room is wiped (its only player leaves): the relay closes the watch
  p.send({ t: "leave" });
  assert.ok(await until(() => net.status().dead, 4000), "the admin net did not close");
  const st = watchStep({ view: "watch", code: "AWN1", map: "", note: "" }, { k: "gone", status: net.status() });
  assert.equal(st.view, "list");
  assert.equal(st.note, "admin.roomGone");
  p.ws.terminate(); r.stop();
});

test("relay-net admin: a page with other rules is refused.rules; no seat", async () => {
  const PORT = 8821;
  const r = startRelay(PORT, { ...ADMIN_ENV, PAC_DEBUG_OPEN: "1" });
  await r.ready;
  const p = await soloRoom(PORT, "AWN2", "bob");
  const net = adminNet(PORT, { rulesHex: "0badc0de" });
  await assert.rejects(net.open("AWN2", { watch: true, nick: "" }));
  assert.equal(net.status().refused, "refused.rules");
  assert.equal(watchStep({ view: "watch", code: "AWN2", map: "", note: "" },
                         { k: "gone", status: net.status() }).note, "admin.refused.rules");
  const d = await (await fetch("http://127.0.0.1:" + PORT + "/debug?room=AWN2")).json();
  assert.equal(d.стаи[0].играчи.length, 1);
  p.ws.terminate(); r.stop();
});

test("relay-net admin: a wrong token is a refusal, not a hang", async () => {
  const PORT = 8822;
  const r = startRelay(PORT, ADMIN_ENV);
  await r.ready;
  const p = await soloRoom(PORT, "AWN3", "cy");
  const net = adminNet(PORT, { admin: "nope" });
  await assert.rejects(net.open("AWN3", { watch: true, nick: "" }));
  assert.equal(net.status().refused, "admin.why.bad");
  assert.equal(watchStep({ view: "watch", code: "AWN3", map: "", note: "" },
                         { k: "gone", status: net.status() }).note, "admin.refused.login");
  p.ws.terminate(); r.stop();
});

test("relay-net admin: a player who takes a seat later reaches the watcher in a fresh names", async () => {
  const PORT = 8825;
  const r = startRelay(PORT, { ...ADMIN_ENV, PAC_DEBUG_OPEN: "1" });
  await r.ready;
  const p = await soloRoom(PORT, "AWN5", "ann");
  const names = [];
  const net = adminNet(PORT, { onNames: (n) => names.push(n) });
  net.onResume(() => {});
  await net.open("AWN5", { watch: true, nick: "" });
  assert.ok(await until(() => names.length > 0), "no names at join");
  assert.deepEqual(names[names.length - 1], ["ann", null]);
  const seen = names.length;
  // a second player takes the free seat of the running (hot) room
  const q = await client(PORT);
  q.send({ id: "CID-AWN5-B", t: "join", room: "AWN5", nick: "bob", proto: 1, rules: RULES_HEX });
  assert.ok(await until(() => names.length > seen && names[names.length - 1][1] === "bob", 4000),
            "no fresh names with bob: " + JSON.stringify(names));
  assert.deepEqual(names[names.length - 1], ["ann", "bob"]);
  await net.close();
  p.ws.terminate(); q.ws.terminate(); r.stop();
});

test("relay-net without admin: the player's join is unchanged (id, start)", async () => {
  const PORT = 8823;
  const r = startRelay(PORT, {});
  await r.ready;
  sent.length = 0;
  const net = createRelayNet({ url: "ws://127.0.0.1:" + PORT + "/room", id: "CID-PLAIN", rulesHex: RULES_HEX,
                               plugins: STD_IDS, WebSocket: RecWS });
  net.onTick(() => undefined);
  net.startNow();
  const op = await net.open("AWN4", { create: true, nick: "dee" });
  assert.equal(op.seat, 0);
  assert.equal(sent[0].t, "create");
  assert.equal(sent[0].id, "CID-PLAIN");
  assert.ok(sent.some((m) => m.t === "start"));
  assert.equal(sent.some((m) => m.t === "admin"), false);
  await net.close();
  r.stop();
});

/* ---------- 5. buildAdminSide in-process: the owner's verified token ---------- */

const { buildAdminSide } = require("../server/compose/admin-side.cjs");
const { FakeAuth } = require("../server/auth/fake-auth.cjs");
const { RoomRegistry } = require("../server/rooms/room-registry.cjs");
const { SeatQueries } = require("../server/rooms/seat-queries.cjs");
const L = require("../server/config/relay-limits.cjs");
const sideOf = (adminEmail) => {
  const clock = { now: () => 100000, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0,
                  clearInterval: () => {} };
  return buildAdminSide({
    auth: new FakeAuth({
      "tok-owner": { uid: "u1", verified: true, email: OWNER, emailVerified: true },
      "tok-other": { uid: "u2", verified: true, email: "other@example.test", emailVerified: true },
    }),
    adminEmail, L, relayNums: {}, std: RULES_HEX, registry: new RoomRegistry({ endedMs: 0, clock }),
    records: { ownedRec: () => null }, homes: {}, knowledge: { onPushAll: () => {} }, queries: new SeatQueries(),
    roomWake: {}, refuseC: () => {}, clients: () => [], clock, events: { on: () => {} }, store: {},
    exit: () => {}, world: { forms: [] } });
};
const wsock = () => {
  const s = { room: null, idx: -1, readyState: 1, sent: [], close() { this.readyState = 3; } };
  s.send = (m) => s.sent.push(JSON.parse(m));
  return s;
};

test("buildAdminSide: only the owner's verified token logs in; no owner e-mail is off", async () => {
  const feed = sideOf(OWNER);
  const owner = wsock(), other = wsock(), off = wsock();
  await feed.onAdmin(owner, { t: "admin", token: "tok-owner" });
  assert.equal(owner.admin, true);
  assert.equal(owner.sent[0].ok, true);
  await feed.onAdmin(other, { t: "admin", token: "tok-other" });
  assert.deepEqual(other.sent, [{ t: "admin", ok: false, why: "bad" }]);
  assert.ok(!other.admin);
  await sideOf("").onAdmin(off, { t: "admin", token: "tok-owner" });
  assert.deepEqual(off.sent, [{ t: "admin", ok: false, why: "off" }]);
});
