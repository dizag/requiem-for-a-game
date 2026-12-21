// admin-relay.test.mjs — Admin page Task 1: admin login on the relay.
//  1. relay-admin.cjs: passOk (constant-time compare, off when the real
//     password is empty) and basicPass (the password of a Basic header).
//  2. {t:"admin", token} on a relay with PAC_ADMIN_EMAIL (players-admin
//     Task 2: the owner's verified Google token; the child relay gets a
//     FakeAuth through test-b0/fixtures/fake-auth-relay.cjs): the owner's
//     token -> {ok:true, relay: the relay's own numbers}; a wrong one ->
//     why:"bad", then why:"wait" for 2 s; 5 wrong -> the socket is closed.
//  3. No PAC_ADMIN_EMAIL -> why:"off".
//  4. An admin socket never has a CID, even when its admin message carried id.
//  6. Task 2: /debug and /drop need Basic auth with the admin password unless
//     PAC_DEBUG_OPEN=1; /rooms stays open.
//  7. Task 3: a logged-in admin socket hears {t:"adminRooms", rooms} right
//     after login and every second: kind, state, watchable / why, no CID.
// Each relay is its own child process on its own port (8790..8796,
// 8891..8893, 8800..8801); only
// those children are killed at the end.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { WebSocket } = require("ws");
const { DEFAULTS } = await import("../src/config/numbers.js");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PASS = "s3cret";                 // /export, /debug and /drop keep the password
const TOKEN = "tok-owner";             // fake-auth-relay.cjs: the owner's token
const PRELOAD = path.join(ROOT, "test-b0", "fixtures", "fake-auth-relay.cjs");
const Core = await import("./fixtures/core.mjs");
const { SIEGE_SEATS } = await import("../src/plugins/siege/index.js");   // world-map R4
const RULES_HEX = (Core.sessionHash(Core.loadPlugins(Core.STD_PLUGINS)) >>> 0)
  .toString(16).padStart(8, "0");

const relays = [];
after(() => { for (const r of relays) r.stop(); });

// a relay child on `port` with the number overrides removed, plus `env`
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
    const c = { msgs: [], closed: false, ws: new WebSocket("ws://127.0.0.1:" + port + "/room") };
    c.ws.on("error", rej);
    c.ws.on("message", (b) => { try { c.msgs.push(JSON.parse(b.toString())); } catch (e) {} });
    c.ws.on("close", () => { c.closed = true; });
    c.send = (m) => c.ws.send(JSON.stringify(m));
    c.ws.on("open", () => res(c));
  });
}
async function waitFor(c, pred, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < (ms || 3000)) {
    const m = c.msgs.find(pred);
    if (m) return m;
    await sleep(15);
  }
  return null;
}
// sends {t:"admin", ...m} and returns the next admin answer
async function admin(c, m) {
  const n = c.msgs.length;
  c.send({ t: "admin", ...m });
  const a = await waitFor(c, (x) => x.t === "admin" && c.msgs.indexOf(x) >= n);
  assert.ok(a, "no admin answer");
  return a;
}

/* ---------- 1. pure helpers ---------- */
test("passOk: constant-time compare, false when off or not a string", () => {
  const { passOk } = require("../relay-admin.cjs");
  assert.equal(passOk("x", ""), false);
  assert.equal(passOk("", ""), false);
  assert.equal(passOk("abc", "abc"), true);
  assert.equal(passOk("abd", "abc"), false);
  assert.equal(passOk("abcd", "abc"), false);
  assert.equal(passOk(1, "1"), false);
  assert.equal(passOk(undefined, "abc"), false);
});

test("basicPass: the password of a Basic header, user ignored", () => {
  const { basicPass } = require("../relay-admin.cjs");
  assert.equal(basicPass("Basic " + btoa("admin:s3")), "s3");
  assert.equal(basicPass("Basic " + btoa("x:a:b")), "a:b");
  assert.equal(basicPass("Basic " + btoa("nocolon")), null);
  assert.equal(basicPass("Bearer x"), null);
  assert.equal(basicPass(undefined), null);
});

test("relayNumbers maps the relay constants", () => {
  const { relayNumbers } = require("../relay-admin.cjs");
  assert.deepEqual(relayNumbers({ ATTACK_COOL_MS: 1, RESUME_MS: 2, AWAY_MS: 3, LAG_CUT: 4, XC_HOLD_MS: 5,
                                  ADMIN_LIST_MS: 6, ADMIN_PLAYERS_MS: 7 }),
                   { attackCoolMs: 1, resumeMs: 2, awayMs: 3, lagCut: 4, xcHoldMs: 5, listMs: 6, playersMs: 7 });
});

/* ---------- 2. relay with a password ---------- */
test("right password -> ok with the relay's default numbers", async () => {
  const r = startRelay(8790, { PAC_ADMIN_PASS: PASS, PAC_ADMIN_EMAIL: "owner@example.test" });
  await r.ready;
  const c = await client(8790);
  const a = await admin(c, { token: TOKEN });
  assert.equal(a.ok, true);
  assert.equal(a.relay.attackCoolMs, DEFAULTS.ATTACK_COOL);
  assert.equal(a.relay.resumeMs, DEFAULTS.RESUME_MS);
  assert.equal(a.relay.lagCut, DEFAULTS.LAG_CUT);
  assert.equal(a.relay.xcHoldMs, DEFAULTS.XC_HOLD);
  assert.equal(a.relay.awayMs, DEFAULTS.RESUME_MS);   // AWAY_MS defaults to RESUME_MS
  // the admin list's push interval (net-server.js ADMIN_LIST_MS), for the rooms legend
  assert.ok(Number.isInteger(a.relay.listMs) && a.relay.listMs > 0, "listMs " + a.relay.listMs);
  // players-admin T11: the Players tab's refresh period (ADMIN_PLAYERS_MS)
  assert.equal(a.relay.playersMs, 15000);
  c.ws.terminate(); r.stop();
});

test("env override shows in the numbers (PAC_ATTACK_COOL=1234)", async () => {
  const r = startRelay(8791, { PAC_ADMIN_PASS: PASS, PAC_ADMIN_EMAIL: "owner@example.test", PAC_ATTACK_COOL: "1234" });
  await r.ready;
  const c = await client(8791);
  const a = await admin(c, { token: TOKEN });
  assert.equal(a.ok, true);
  assert.equal(a.relay.attackCoolMs, 1234);
  c.ws.terminate(); r.stop();
});

test("wrong -> bad; right at once -> wait; right after 2.1 s -> ok", async () => {
  const r = startRelay(8792, { PAC_ADMIN_PASS: PASS, PAC_ADMIN_EMAIL: "owner@example.test" });
  await r.ready;
  const c = await client(8792);
  assert.deepEqual(await admin(c, { token: "nope" }), { t: "admin", ok: false, why: "bad" });
  assert.deepEqual(await admin(c, { token: TOKEN }), { t: "admin", ok: false, why: "wait" });
  await sleep(2100);
  assert.equal((await admin(c, { token: TOKEN })).ok, true);
  c.ws.terminate(); r.stop();
});

test("5 wrong attempts -> the socket is closed after the 5th", async () => {
  const r = startRelay(8793, { PAC_ADMIN_PASS: PASS, PAC_ADMIN_EMAIL: "owner@example.test" });
  await r.ready;
  const c = await client(8793);
  for (let i = 1; i <= 4; i++) {
    assert.equal((await admin(c, { token: "nope" + i })).why, "bad");
    await sleep(2100);
    assert.equal(c.closed, false, "closed after " + i);
  }
  assert.equal((await admin(c, { token: "nope5" })).why, "bad");
  const t0 = Date.now();
  while (!c.closed && Date.now() - t0 < 3000) await sleep(15);
  assert.equal(c.closed, true, "not closed after the 5th wrong");
  r.stop();
});

/* ---------- 4. an admin socket never has a CID ---------- */
test("admin message with id:CID1 -> the socket has no CID (home refused.noId)", async () => {
  const r = startRelay(8794, { PAC_ADMIN_PASS: PASS, PAC_ADMIN_EMAIL: "owner@example.test" });
  await r.ready;
  const c = await client(8794);
  assert.equal((await admin(c, { token: TOKEN, id: "CID1" })).ok, true);
  c.send({ t: "home" });
  const a = await waitFor(c, (m) => m.t === "refused" || m.t === "home");
  assert.deepEqual(a, { t: "refused", key: "refused.noId" });
  // a later message with id does not give the admin socket a CID either
  c.send({ t: "home", id: "CID1" });
  await sleep(200);
  assert.equal(c.msgs.filter((m) => m.t === "home").length, 0, "admin socket got home for CID1");
  assert.equal(c.msgs.filter((m) => m.t === "refused" && m.key === "refused.noId").length, 2);
  c.ws.terminate(); r.stop();
});

/* ---------- 5. a socket in a room is busy ---------- */
test("a seated player's admin login -> busy; seat and CID stay", async () => {
  const PORT = 8796;
  const r = startRelay(PORT, { PAC_ADMIN_PASS: PASS, PAC_ADMIN_EMAIL: "owner@example.test", PAC_DEBUG_OPEN: "1" });
  await r.ready;
  const c = await client(PORT);
  c.send({ id: "CIDP", t: "create", room: "ADMB", N: 2, proto: 1, rules: RULES_HEX });
  const seats = async () => {
    const d = await (await fetch("http://127.0.0.1:" + PORT + "/debug?room=ADMB&n=0")).json();
    return d.стаи[0] ? d.стаи[0].играчи.length : 0;
  };
  const t0 = Date.now();
  while (await seats() !== 1 && Date.now() - t0 < 3000) await sleep(30);
  assert.equal(await seats(), 1, "the player is not seated");
  assert.deepEqual(await admin(c, { token: TOKEN }), { t: "admin", ok: false, why: "busy" });
  assert.equal(await seats(), 1, "the seat is gone");
  c.send({ t: "home" });
  const h = await waitFor(c, (m) => m.t === "home" || (m.t === "refused" && m.key === "refused.noId"));
  assert.equal(h && h.t, "home", "the CID was cleared");
  c.ws.terminate(); r.stop();
});

/* ---------- 3. relay without an owner e-mail ---------- */
test("no PAC_ADMIN_EMAIL -> off", async () => {
  const r = startRelay(8795, {});
  await r.ready;
  const c = await client(8795);
  assert.deepEqual(await admin(c, { token: "" }), { t: "admin", ok: false, why: "off" });
  assert.deepEqual(await admin(c, { token: TOKEN }), { t: "admin", ok: false, why: "off" });
  c.ws.terminate(); r.stop();
});

/* ---------- 6. /debug and /drop are locked (Task 2) ---------- */
const basic = (user, pass) => ({ Authorization: "Basic " + btoa(user + ":" + pass) });
const get = (port, p, headers) => fetch("http://127.0.0.1:" + port + p, { headers: headers || {} });

test("debugOpen(env) is true only for PAC_DEBUG_OPEN === \"1\"", () => {
  const { debugOpen } = require("../relay-admin.cjs");
  assert.equal(debugOpen({ PAC_DEBUG_OPEN: "1" }), true);
  assert.equal(debugOpen({ PAC_DEBUG_OPEN: "0" }), false);
  assert.equal(debugOpen({ PAC_DEBUG_OPEN: "true" }), false);
  assert.equal(debugOpen({}), false);
});

test("PAC_ADMIN_PASS set, no PAC_DEBUG_OPEN: /debug and /drop need the password", async () => {
  const PORT = 8891;
  const r = startRelay(PORT, { PAC_ADMIN_PASS: PASS, PAC_ADMIN_EMAIL: "owner@example.test" });
  await r.ready;
  for (const p of ["/debug", "/drop?room=NOPE&to=1&n=8"]) {
    const a = await get(PORT, p);
    assert.equal(a.status, 401, p + " without a header");
    assert.equal(a.headers.get("www-authenticate"), 'Basic realm="pac-admin"', p);
    await a.text();
    const b = await get(PORT, p, basic("x", "wrong"));
    assert.equal(b.status, 401, p + " with a wrong password");
    assert.equal(b.headers.get("www-authenticate"), 'Basic realm="pac-admin"', p);
    await b.text();
  }
  const ok = await get(PORT, "/debug", basic("x", PASS));
  assert.equal(ok.status, 200);
  assert.ok(Array.isArray((await ok.json()).стаи), "/debug JSON");
  // /drop behind the gate: past auth it answers as before (404 for no room)
  const d = await get(PORT, "/drop?room=NOPE&to=1&n=8", basic("x", PASS));
  assert.equal(d.status, 404);
  await d.text();
  const rm = await get(PORT, "/rooms");
  assert.equal(rm.status, 200);
  assert.ok(Array.isArray(await rm.json()));
  r.stop();
});

test("no PAC_ADMIN_PASS, no PAC_DEBUG_OPEN: /debug and /drop are shut for everyone", async () => {
  const PORT = 8892;
  const r = startRelay(PORT, {});
  await r.ready;
  for (const h of [undefined, basic("x", ""), basic("x", "anything")]) {
    for (const p of ["/debug", "/drop?room=NOPE&to=1&n=8"]) {
      const a = await get(PORT, p, h);
      assert.equal(a.status, 401, p + " " + JSON.stringify(h));
      await a.text();
    }
  }
  const rm = await get(PORT, "/rooms");
  assert.equal(rm.status, 200);
  await rm.text();
  r.stop();
});

test("PAC_DEBUG_OPEN=1: /debug and /drop open without a header", async () => {
  const PORT = 8893;
  const r = startRelay(PORT, { PAC_DEBUG_OPEN: "1" });
  await r.ready;
  const a = await get(PORT, "/debug");
  assert.equal(a.status, 200);
  assert.ok(Array.isArray((await a.json()).стаи));
  const d = await get(PORT, "/drop?room=NOPE&to=1&n=8");
  assert.equal(d.status, 404);
  await d.text();
  const rm = await get(PORT, "/rooms");
  assert.equal(rm.status, 200);
  await rm.text();
  r.stop();
});

/* ---------- 7. the admin room list (Task 3) ---------- */
const { adminRow } = require("../relay-admin.cjs");
const STDH = "abcd1234";
const H = (o) => ({ std: STDH, live: () => 1, ownedLabel: () => null, ...(o || {}) });
const R = (o) => ({ code: "X1", map: "classic", mode: "classic", N: 2, started: true,
                    rules: STDH, players: [], ...(o || {}) });

test("adminRow: kind, state, watchable / why; no CID", () => {
  assert.deepEqual(adminRow(R(), H()),
    { code: "X1", map: "classic", kind: "room", mode: "classic", players: 1, N: 2,
      state: "running", watchable: true });
  assert.deepEqual(adminRow(R({ started: false }), H()).why, "notStarted");
  assert.equal(adminRow(R({ started: false }), H()).state, "waiting");
  assert.equal(adminRow(R({ started: false }), H()).watchable, false);
  assert.equal(adminRow(R({ rules: undefined }), H()).why, "oldPage");
  assert.equal(adminRow(R({ rules: "00000001" }), H()).why, "testRules");
  const asleep = adminRow(R({ sleeping: true }), H({ live: () => 0 }));
  assert.equal(asleep.state, "asleep");
  assert.equal(asleep.watchable, true);
  assert.equal(asleep.players, 0);
  assert.equal(adminRow(R({ kind: "conquest", owner: "CIDZ" }), H()).kind, "maze");
  const own = adminRow(R({ kind: "conquest", sieged: true, owner: "CIDZ", creator: "CIDZ" }),
                       H({ ownedLabel: () => "zed" }));
  assert.equal(own.kind, "owned");
  assert.equal(own.owner, "zed");
  assert.ok(!JSON.stringify(own).includes("CIDZ"));
  assert.ok(!("why" in adminRow(R(), H())));
  // Task 4 (review of Task 3): no map -> "" (never undefined)
  assert.equal(adminRow(R({ map: undefined }), H()).map, "");
  assert.equal(adminRow(R({ map: "" }), H()).map, "");
});

// the latest adminRooms message after index n, or null
const roomsAfter = (c, n) => {
  const all = c.msgs.slice(n).filter((m) => m.t === "adminRooms");
  return all.length ? all[all.length - 1] : null;
};
// waits until the admin socket hears a row for code that passes pred
async function rowFor(c, code, pred, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < (ms || 4000)) {
    const m = roomsAfter(c, 0);
    const row = m && m.rooms.find((x) => x.code === code);
    if (row && (!pred || pred(row))) return row;
    await sleep(30);
  }
  const m = roomsAfter(c, 0);
  return m ? m.rooms.find((x) => x.code === code) || null : null;
}

test("admin list: right after login; classic room waiting -> running; no CID", async () => {
  const PORT = 8800;
  const r = startRelay(PORT, { PAC_ADMIN_PASS: PASS, PAC_ADMIN_EMAIL: "owner@example.test" });
  await r.ready;
  const a = await client(PORT);
  assert.equal((await admin(a, { token: TOKEN })).ok, true);
  const first = await waitFor(a, (m) => m.t === "adminRooms", 300);
  assert.ok(first, "no list right after login");
  assert.deepEqual(first.rooms, []);
  const p = await client(PORT);
  p.send({ id: "CID-ADMLIST-P", t: "create", room: "ADL1", N: 2, proto: 1, rules: RULES_HEX });
  let row = await rowFor(a, "ADL1");
  assert.ok(row, "the room is not listed");
  assert.equal(row.kind, "room");
  assert.equal(row.state, "waiting");
  assert.equal(row.watchable, false);
  assert.equal(row.why, "notStarted");
  assert.equal(row.players, 1);
  assert.equal(row.N, 2);
  p.send({ t: "start" });
  row = await rowFor(a, "ADL1", (x) => x.state === "running");
  assert.equal(row.state, "running");
  assert.equal(row.watchable, true);
  assert.ok(!("why" in row));
  const all = JSON.stringify(a.msgs.filter((m) => m.t === "adminRooms"));
  assert.ok(!all.includes("CID-ADMLIST-P"), "a row carries the player's CID");
  // a non-admin socket never hears the list
  assert.equal(p.msgs.filter((m) => m.t === "adminRooms").length, 0);
  // the list keeps coming every ADMIN_LIST_MS (1 s)
  const n = a.msgs.length;
  await sleep(1300);
  assert.ok(roomsAfter(a, n), "no list within 1.3 s");
  a.ws.terminate(); p.ws.terminate(); r.stop();
});

test("admin list: private conquest maze (kind maze, not in /rooms); oldPage; testRules", async () => {
  const PORT = 8801;
  const r = startRelay(PORT, { PAC_ADMIN_PASS: PASS, PAC_ADMIN_EMAIL: "owner@example.test" });
  await r.ready;
  const a = await client(PORT);
  assert.equal((await admin(a, { token: TOKEN })).ok, true);
  const m = await client(PORT);
  m.send({ id: "CID-ADMLIST-M", t: "create", room: "ADLM", conquest: true, proto: 1,
           rules: RULES_HEX, worldOpts: { mode: "conquest" } });
  const o = await client(PORT);
  o.send({ t: "create", room: "ADLO", N: 2 });
  const ids = Core.STD_PLUGINS.filter((q) => q.id !== "ghost-ambush").map((q) => q.id);
  const thx = (Core.sessionHash(Core.loadPlugins(Core.STD_PLUGINS.filter((q) => q.id !== "ghost-ambush"))) >>> 0)
    .toString(16).padStart(8, "0");
  const t = await client(PORT);
  t.send({ t: "create", room: "ADLT", N: 2, proto: 1, rules: thx, plugins: ids });
  const mz = await rowFor(a, "ADLM");
  assert.ok(mz, "the maze is not listed");
  assert.equal(mz.kind, "maze");
  assert.equal(mz.N, 1);
  const lobby = await (await fetch("http://127.0.0.1:" + PORT + "/rooms")).json();
  assert.ok(!lobby.some((x) => x.code === "ADLM"), "the maze is in /rooms");
  const old = await rowFor(a, "ADLO");
  assert.ok(old, "the old-page room is not listed");
  assert.equal(old.why, "oldPage");
  assert.equal(old.watchable, false);
  const tr = await rowFor(a, "ADLT");
  assert.ok(tr, "the test-rules room is not listed");
  assert.equal(tr.why, "testRules");
  assert.ok(!JSON.stringify(a.msgs).includes("CID-ADMLIST-M"), "a row carries the CID");
  for (const c of [a, m, o, t]) c.ws.terminate();
  r.stop();
});

/* ---------- 8. admin watch and seat names (Task 4) ---------- */
// Ports 8810..8819. An admin socket watches through the watcher path
// (join with watch:true); it is never a seat and nothing it does reaches
// the players.
async function adminSock(port) {
  const a = await client(port);
  assert.equal((await admin(a, { token: TOKEN })).ok, true);
  return a;
}
const lastNames = (c) => {
  const all = c.msgs.filter((m) => m.t === "names");
  return all.length ? all[all.length - 1].names : null;
};
async function namesBe(c, want, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < (ms || 3000)) {
    if (JSON.stringify(lastNames(c)) === JSON.stringify(want)) return true;
    await sleep(20);
  }
  return false;
}
const watchJoin = (c, code, extra) =>
  c.send({ t: "join", room: code, watch: true, proto: 1, rules: RULES_HEX, ...(extra || {}) });
const firstC = (c, n) => waitFor(c, (m) => m.t === "C" && c.msgs.indexOf(m) >= (n || 0));
const debugRoomAt = async (port, code) => {
  const d = await (await fetch("http://127.0.0.1:" + port + "/debug?room=" + code + "&n=200")).json();
  return d.стаи[0];
};
// a running 2-seat classic room with one player (nick, seed); its I frames
// for ticks [0, upTo]
async function soloRoom(port, code, cid, nick, seed) {
  const p = await client(port);
  p.send({ id: cid, t: "create", room: code, N: 2, nick, seed, proto: 1, rules: RULES_HEX });
  await sleep(100);
  p.send({ t: "start", now: 1 });
  assert.ok(await waitFor(p, (m) => m.t === "welcome"), "no welcome");
  return p;
}
const feed = (p, from, to) => {
  for (let t = from; t <= to; t += 10)
    p.send({ t: "I", tick: t, codes: new Array(Math.min(10, to - t + 1)).fill(0) });
};

test("admin watches a running classic room: bundle, then names; /rooms players unchanged", async () => {
  const PORT = 8810;
  const r = startRelay(PORT, { PAC_ADMIN_PASS: PASS, PAC_ADMIN_EMAIL: "owner@example.test" });
  await r.ready;
  const p = await soloRoom(PORT, "AW1", "CID-AW1-P", "ann", 77);
  feed(p, 0, 29);
  await sleep(200);
  const before = (await (await fetch("http://127.0.0.1:" + PORT + "/rooms")).json())
    .find((x) => x.code === "AW1");
  const a = await adminSock(PORT);
  const n = a.msgs.length;
  watchJoin(a, "AW1");
  const c = await firstC(a, n);
  assert.ok(c && !c.refused, "no bundle: " + JSON.stringify(c));
  assert.equal(c.seat, undefined, "the admin got a seat");
  assert.ok(await namesBe(a, ["ann", null]), "names: " + JSON.stringify(lastNames(a)));
  const ci = a.msgs.indexOf(c), ni = a.msgs.findIndex((m) => m.t === "names");
  assert.ok(ni > ci, "names before the bundle");
  const after = (await (await fetch("http://127.0.0.1:" + PORT + "/rooms")).json())
    .find((x) => x.code === "AW1");
  assert.equal(after.players, before.players);
  assert.equal(after.players, 1);
  // the stream reaches the admin like any watcher
  const k = a.msgs.length;
  feed(p, 30, 39);
  assert.ok(await waitFor(a, (m) => m.t === "I" && a.msgs.indexOf(m) >= k), "no I for the admin");
  // in a room: the admin list stops
  await sleep(1300);
  assert.equal(a.msgs.slice(k).filter((m) => m.t === "adminRooms").length, 0,
               "the admin in a room still hears adminRooms");
  a.ws.terminate(); p.ws.terminate(); r.stop();
});

test("admin watches a private 1-seat conquest maze by its MAZE- code; a stranger is still refused", async () => {
  const PORT = 8811;
  const r = startRelay(PORT, { PAC_ADMIN_PASS: PASS, PAC_ADMIN_EMAIL: "owner@example.test" });
  await r.ready;
  const p = await client(PORT);
  p.send({ id: "CID-AW2-P", t: "home" });
  const home = await waitFor(p, (m) => m.t === "home");
  assert.ok(home && /^MAZE-/.test(home.code), "no MAZE- code");
  const code = home.code;
  p.send({ t: "create", room: code, conquest: true, proto: 1, rules: RULES_HEX,
           worldOpts: { mode: "conquest" } });
  assert.ok(await waitFor(p, (m) => m.t === "welcome"), "no welcome");
  feed(p, 0, 19);
  await sleep(200);
  const s = await client(PORT);
  s.send({ id: "CID-AW2-S", t: "join", room: code, watch: true, proto: 1, rules: RULES_HEX });
  const sr = await waitFor(s, (m) => m.t === "refused" || m.t === "C");
  // spec (world-map): „Днешният отказ `refused.private` за стартов лабиринт на квадрат отпада“
  assert.ok(sr && sr.key !== "refused.private", "a stranger was refused as private: " + JSON.stringify(sr));
  const a = await adminSock(PORT);
  watchJoin(a, code);
  const c = await firstC(a);
  assert.ok(c && !c.refused, "no bundle: " + JSON.stringify(c));
  // world-map R4 (rulings.md): a starter room has SIEGE_SEATS seats from creation
  assert.ok(await namesBe(a, ["", ...new Array(SIEGE_SEATS - 1).fill(null)]),
            "names: " + JSON.stringify(lastNames(a)));
  a.ws.terminate(); s.ws.terminate(); p.ws.terminate(); r.stop();
});

// a 2-seat room whose owner outcome and the steward's snap were accepted,
// then both left: it sleeps on the snap
async function asleepRoom(port, code) {
  const ids = ["CID-" + code + "-A", "CID-" + code + "-B"];
  const [a, b] = [await client(port), await client(port)];
  a.send({ id: ids[0], t: "create", room: code, N: 2, nick: "ann", proto: 1, rules: RULES_HEX });
  await sleep(100);
  b.send({ id: ids[1], t: "join", room: code, nick: "bob", proto: 1, rules: RULES_HEX });
  const wel = await waitFor(a, (m) => m.t === "welcome");
  assert.ok(wel && await waitFor(b, (m) => m.t === "welcome"), "no welcome");
  for (const c of [a, b]) c.send({ t: "I", tick: 0, codes: new Array(15).fill(0) });
  await sleep(50);
  const w = Core.createWorld({ ...(wel.worldOpts || {}), plugins: Core.STD_PLUGINS,
                               seed: wel.seed >>> 0, nHeroes: wel.N });
  w.start();
  for (let t = 0; t <= 5; t++) w.stepTick([0, 0]);
  const h = w.wireHash() >>> 0;
  for (const c of [a, b]) c.send({ t: "O", tick: 5, r: { k: "owner", seat: 1 }, h });
  assert.ok(await waitFor(b, (m) => m.t === "owned"), "the owner outcome was not accepted");
  a.send({ t: "snap", tick: 5, h, data: JSON.parse(w.serialize()) });
  await sleep(300);
  a.send({ t: "leave" }); b.send({ t: "leave" });
  await sleep(300);
  return [a, b];
}

test("admin watches an asleep room: the frozen snap; the room stays asleep", async () => {
  const PORT = 8812;
  const r = startRelay(PORT, { PAC_ADMIN_PASS: PASS, PAC_ADMIN_EMAIL: "owner@example.test", PAC_DEBUG_OPEN: "1" });
  await r.ready;
  await asleepRoom(PORT, "AW3");
  const d0 = await debugRoomAt(PORT, "AW3");
  assert.equal(d0.sleeping, true, "the room is not asleep");
  const logLen = d0.последниКадри.length;
  const a = await adminSock(PORT);
  watchJoin(a, "AW3");
  const c = await firstC(a);
  assert.ok(c && !c.refused, "no frozen snap: " + JSON.stringify(c));
  assert.ok(await waitFor(a, (m) => m.t === "steward" && m.seat === -1 && m.live === 0),
            "no empty steward line");
  assert.ok(await namesBe(a, [null, null]), "names: " + JSON.stringify(lastNames(a)));
  await sleep(300);
  const d1 = await debugRoomAt(PORT, "AW3");
  assert.equal(d1.sleeping, true, "the admin woke the room");
  assert.equal(d1.играчи.length, d0.играчи.length, "the admin took a seat");
  assert.equal(d1.играчи.filter((x) => x.готов).length, 0, "a live seat in the asleep room");
  assert.deepEqual(d1.последниКадри.slice(logLen).map((e) => e.t), [],
                   "the admin's watch logged room events");
  a.ws.terminate(); r.stop();
});

test("admin join without watch, admin create, admin to a waiting room -> refused.admin; no room made", async () => {
  const PORT = 8813;
  const r = startRelay(PORT, { PAC_ADMIN_PASS: PASS, PAC_ADMIN_EMAIL: "owner@example.test", PAC_DEBUG_OPEN: "1" });
  await r.ready;
  const p = await client(PORT);
  p.send({ id: "CID-AW4-P", t: "create", room: "AW4W", N: 2, proto: 1, rules: RULES_HEX });
  await sleep(150);
  const a = await adminSock(PORT);
  const tries = [
    { t: "join", room: "AW4N", proto: 1, rules: RULES_HEX },                 // no watch
    { t: "create", room: "AW4C", N: 2, proto: 1, rules: RULES_HEX },        // create
    { t: "create", room: "AW4D", N: 2, watch: true, proto: 1, rules: RULES_HEX },
    { t: "join", room: "AW4X", watch: true, proto: 1, rules: RULES_HEX },   // no room
    { t: "join", room: "AW4W", watch: true, proto: 1, rules: RULES_HEX },   // not started
    { t: "join", room: "AW4W", proto: 1, rules: RULES_HEX },                // a seat
  ];
  for (const m of tries) {
    const n = a.msgs.length;
    a.send(m);
    const c = await waitFor(a, (x) => (x.t === "C" || x.t === "refused" || x.t === "welcome") &&
                                      a.msgs.indexOf(x) >= n);
    assert.deepEqual(c, { t: "C", refused: true, key: "refused.admin" }, JSON.stringify(m));
  }
  const d = await (await fetch("http://127.0.0.1:" + PORT + "/debug?n=0")).json();
  assert.deepEqual(d.стаи.map((x) => x.стая), ["AW4W"]);
  assert.equal(d.стаи[0].играчи.length, 1);
  a.ws.terminate(); p.ws.terminate(); r.stop();
});

test("admin's start / resume / leave / X / XC do nothing to the room", async () => {
  const PORT = 8814;
  const r = startRelay(PORT, { PAC_ADMIN_PASS: PASS, PAC_ADMIN_EMAIL: "owner@example.test", PAC_DEBUG_OPEN: "1" });
  await r.ready;
  const p = await soloRoom(PORT, "AW5", "CID-AW5-P", "ann", 5);
  feed(p, 0, 19);
  await sleep(150);
  const a = await adminSock(PORT);
  watchJoin(a, "AW5");
  assert.ok((await firstC(a)) && await namesBe(a, ["ann", null]));
  const n = a.msgs.length, pn = p.msgs.length;
  const d0 = await debugRoomAt(PORT, "AW5");
  a.send({ t: "start", now: 1 });
  a.send({ t: "resume", room: "AW5", seat: 1, proto: 1, rules: RULES_HEX });
  a.send({ t: "X", tick: 25, c: { k: "exit" } });
  a.send({ t: "XC", c: { k: "exit" } });
  a.send({ t: "leave" });
  await sleep(300);
  const d1 = await debugRoomAt(PORT, "AW5");
  assert.equal(d1.играчи.length, 1);
  assert.deepEqual(d1.последниКадри.slice(d0.последниКадри.length), [], "the admin's messages logged");
  assert.deepEqual(p.msgs.slice(pn), [], "the player heard the admin");
  assert.equal(a.closed, false);
  assert.ok(a.msgs.slice(n).every((m) => m.t === "C" && m.refused && m.key === "refused.admin"),
            "admin answers: " + JSON.stringify(a.msgs.slice(n)));
  a.ws.terminate(); p.ws.terminate(); r.stop();
});

// the messages a lone player hears in one scripted run; with `watch` an
// admin joins as a watcher after tick 19 was sent
async function scriptedRun(port, watch) {
  const r = startRelay(port, { PAC_ADMIN_PASS: PASS, PAC_ADMIN_EMAIL: "owner@example.test" });
  await r.ready;
  const p = await soloRoom(port, "AWS", "CID-AWS-P", "ann", 4242);
  feed(p, 0, 19);
  await sleep(200);
  let a = null;
  if (watch) {
    a = await adminSock(port);
    watchJoin(a, "AWS");
    assert.ok(await firstC(a), "no bundle for the admin");
    assert.ok(await namesBe(a, ["ann", null]), "no names for the admin");
  } else await sleep(150);
  feed(p, 20, 59);
  await sleep(400);
  const got = p.msgs.slice();
  if (a) a.ws.terminate();
  p.ws.terminate(); r.stop();
  return got;
}

test("players see nothing: the same run with and without an admin watcher", async () => {
  const without = await scriptedRun(8815, false);
  const withA = await scriptedRun(8816, true);
  assert.ok(without.length > 0, "the player heard nothing at all");
  assert.deepEqual(withA, without);
});

test("a second player joining changes the admin's names", async () => {
  const PORT = 8817;
  const r = startRelay(PORT, { PAC_ADMIN_PASS: PASS, PAC_ADMIN_EMAIL: "owner@example.test" });
  await r.ready;
  const p = await soloRoom(PORT, "AW6", "CID-AW6-P", "ann", 6);
  feed(p, 0, 19);
  await sleep(150);
  const w = await client(PORT);   // a normal (page) watcher
  w.send({ id: "CID-AW6-W", t: "join", room: "AW6", watch: true, proto: 1, rules: RULES_HEX });
  const wc = await waitFor(w, (m) => m.t === "C");
  assert.ok(wc && !wc.refused, "no bundle for the watcher: " + JSON.stringify(wc));
  const a = await adminSock(PORT);
  watchJoin(a, "AW6");
  assert.ok(await firstC(a));
  assert.ok(await namesBe(a, ["ann", null]), "names: " + JSON.stringify(lastNames(a)));
  const q = await client(PORT);
  q.send({ id: "CID-AW6-Q", t: "join", room: "AW6", nick: "bob", proto: 1, rules: RULES_HEX });
  const qc = await waitFor(q, (m) => m.t === "C");
  assert.ok(qc && !qc.refused && qc.seat === 1, "bob is not seated: " + JSON.stringify(qc));
  assert.ok(await namesBe(a, ["ann", "bob"]), "names: " + JSON.stringify(lastNames(a)));
  q.send({ t: "leave" });
  assert.ok(await namesBe(a, ["ann", null]), "names after leave: " + JSON.stringify(lastNames(a)));
  // names are for admin sockets only: never a player, never a page watcher
  for (const [who, c] of [["ann", p], ["bob", q], ["watcher", w]])
    assert.equal(c.msgs.filter((m) => m.t === "names").length, 0, who + " heard names");
  for (const c of [a, p, q, w]) c.ws.terminate();
  r.stop();
});

// two players exchange the same scripted inputs; with `watch` an admin
// joins as a watcher after tick 19; after tick 39 a third player joins the
// free seat (no inputs from it). -> the full message lists of the three
async function duoRun(port, watch) {
  const r = startRelay(port, { PAC_ADMIN_PASS: PASS, PAC_ADMIN_EMAIL: "owner@example.test" });
  await r.ready;
  const A = await client(port), B = await client(port);
  A.send({ id: "CID-AWD-A", t: "create", room: "AWD", N: 3, nick: "ann", seed: 9191, proto: 1, rules: RULES_HEX });
  await sleep(100);
  B.send({ id: "CID-AWD-B", t: "join", room: "AWD", nick: "bob", proto: 1, rules: RULES_HEX });
  await sleep(100);
  A.send({ t: "start", now: 1 });
  for (const c of [A, B]) assert.ok(await waitFor(c, (m) => m.t === "welcome"), "no welcome");
  const both = (from, to) => { feed(A, from, to); feed(B, from, to); };
  both(0, 19);
  await sleep(250);
  let adm = null;
  if (watch) {
    adm = await adminSock(port);
    watchJoin(adm, "AWD");
    assert.ok(await firstC(adm), "no bundle for the admin");
    assert.ok(await namesBe(adm, ["ann", "bob", null]), "names: " + JSON.stringify(lastNames(adm)));
  } else await sleep(150);
  both(20, 39);
  await sleep(250);
  const C = await client(port);
  C.send({ id: "CID-AWD-C", t: "join", room: "AWD", nick: "cat", proto: 1, rules: RULES_HEX });
  const cb = await waitFor(C, (m) => m.t === "C");
  assert.ok(cb && !cb.refused && cb.seat === 2, "cat is not seated: " + JSON.stringify(cb));
  if (adm) assert.ok(await namesBe(adm, ["ann", "bob", "cat"]), "names: " + JSON.stringify(lastNames(adm)));
  else await sleep(150);
  both(40, 59);
  await sleep(400);
  const got = { A: A.msgs.slice(), B: B.msgs.slice(), C: C.msgs.slice() };
  for (const c of [A, B, C, adm]) if (c) c.ws.terminate();
  r.stop();
  return got;
}

test("players see nothing: two players exchanging inputs, and a later joiner, with and without an admin", async () => {
  const without = await duoRun(8818, false);
  const withA = await duoRun(8819, true);
  for (const k of ["A", "B"])
    assert.ok(without[k].some((m) => m.t === "I"), k + " heard no inputs: the run exchanged nothing");
  assert.ok(without.C.some((m) => m.t === "C" && !m.refused), "the joiner got no bundle");
  assert.deepEqual(withA.A, without.A, "player A");
  assert.deepEqual(withA.B, without.B, "player B");
  assert.deepEqual(withA.C, without.C, "the joiner after the admin");
});
