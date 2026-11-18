// admin-relay.test.mjs — Admin page Task 1: admin login on the relay.
//  1. relay-admin.cjs: passOk (constant-time compare, off when the real
//     password is empty) and basicPass (the password of a Basic header).
//  2. {t:"admin", pass} on a relay with PAC_ADMIN_PASS: the right password
//     -> {ok:true, relay: the relay's own numbers}; a wrong one -> why:"bad",
//     then why:"wait" for 2 s; 5 wrong -> the socket is closed.
//  3. No PAC_ADMIN_PASS -> why:"off".
//  4. An admin socket never has a CID, even when its admin message carried id.
//  6. Task 2: /debug and /drop need Basic auth with the admin password unless
//     PAC_DEBUG_OPEN=1; /rooms stays open.
// Each relay is its own child process on its own port (8790..8796,
// 8891..8893); only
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
const PASS = "s3cret";
const Core = await import("./fixtures/core.mjs");
const RULES_HEX = (Core.sessionHash(Core.loadPlugins(Core.STD_PLUGINS)) >>> 0)
  .toString(16).padStart(8, "0");

const relays = [];
after(() => { for (const r of relays) r.stop(); });

// a relay child on `port` with the number overrides removed, plus `env`
function startRelay(port, env) {
  const e = { ...process.env, PAC_PORT: String(port) };
  for (const k of ["PAC_ADMIN_PASS", "PAC_DEBUG_OPEN", "PAC_ATTACK_COOL", "PAC_RESUME_MS", "PAC_LAG_CUT",
                   "PAC_AWAY_MS", "PAC_XC_HOLD"]) delete e[k];
  const proc = spawn(process.execPath, ["net-server.js"], {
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
  assert.deepEqual(relayNumbers({ ATTACK_COOL_MS: 1, RESUME_MS: 2, AWAY_MS: 3, LAG_CUT: 4, XC_HOLD_MS: 5 }),
                   { attackCoolMs: 1, resumeMs: 2, awayMs: 3, lagCut: 4, xcHoldMs: 5 });
});

/* ---------- 2. relay with a password ---------- */
test("right password -> ok with the relay's default numbers", async () => {
  const r = startRelay(8790, { PAC_ADMIN_PASS: PASS });
  await r.ready;
  const c = await client(8790);
  const a = await admin(c, { pass: PASS });
  assert.equal(a.ok, true);
  assert.equal(a.relay.attackCoolMs, DEFAULTS.ATTACK_COOL);
  assert.equal(a.relay.resumeMs, DEFAULTS.RESUME_MS);
  assert.equal(a.relay.lagCut, DEFAULTS.LAG_CUT);
  assert.equal(a.relay.xcHoldMs, DEFAULTS.XC_HOLD);
  assert.equal(a.relay.awayMs, DEFAULTS.RESUME_MS);   // AWAY_MS defaults to RESUME_MS
  c.ws.terminate(); r.stop();
});

test("env override shows in the numbers (PAC_ATTACK_COOL=1234)", async () => {
  const r = startRelay(8791, { PAC_ADMIN_PASS: PASS, PAC_ATTACK_COOL: "1234" });
  await r.ready;
  const c = await client(8791);
  const a = await admin(c, { pass: PASS });
  assert.equal(a.ok, true);
  assert.equal(a.relay.attackCoolMs, 1234);
  c.ws.terminate(); r.stop();
});

test("wrong -> bad; right at once -> wait; right after 2.1 s -> ok", async () => {
  const r = startRelay(8792, { PAC_ADMIN_PASS: PASS });
  await r.ready;
  const c = await client(8792);
  assert.deepEqual(await admin(c, { pass: "nope" }), { t: "admin", ok: false, why: "bad" });
  assert.deepEqual(await admin(c, { pass: PASS }), { t: "admin", ok: false, why: "wait" });
  await sleep(2100);
  assert.equal((await admin(c, { pass: PASS })).ok, true);
  c.ws.terminate(); r.stop();
});

test("5 wrong attempts -> the socket is closed after the 5th", async () => {
  const r = startRelay(8793, { PAC_ADMIN_PASS: PASS });
  await r.ready;
  const c = await client(8793);
  for (let i = 1; i <= 4; i++) {
    assert.equal((await admin(c, { pass: "nope" + i })).why, "bad");
    await sleep(2100);
    assert.equal(c.closed, false, "closed after " + i);
  }
  assert.equal((await admin(c, { pass: "nope5" })).why, "bad");
  const t0 = Date.now();
  while (!c.closed && Date.now() - t0 < 3000) await sleep(15);
  assert.equal(c.closed, true, "not closed after the 5th wrong");
  r.stop();
});

/* ---------- 4. an admin socket never has a CID ---------- */
test("admin message with id:CID1 -> the socket has no CID (home refused.noId)", async () => {
  const r = startRelay(8794, { PAC_ADMIN_PASS: PASS });
  await r.ready;
  const c = await client(8794);
  assert.equal((await admin(c, { pass: PASS, id: "CID1" })).ok, true);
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
  const r = startRelay(PORT, { PAC_ADMIN_PASS: PASS, PAC_DEBUG_OPEN: "1" });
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
  assert.deepEqual(await admin(c, { pass: PASS }), { t: "admin", ok: false, why: "busy" });
  assert.equal(await seats(), 1, "the seat is gone");
  c.send({ t: "home" });
  const h = await waitFor(c, (m) => m.t === "home" || (m.t === "refused" && m.key === "refused.noId"));
  assert.equal(h && h.t, "home", "the CID was cleared");
  c.ws.terminate(); r.stop();
});

/* ---------- 3. relay without a password ---------- */
test("no PAC_ADMIN_PASS -> off", async () => {
  const r = startRelay(8795, {});
  await r.ready;
  const c = await client(8795);
  assert.deepEqual(await admin(c, { pass: "" }), { t: "admin", ok: false, why: "off" });
  assert.deepEqual(await admin(c, { pass: PASS }), { t: "admin", ok: false, why: "off" });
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
  const r = startRelay(PORT, { PAC_ADMIN_PASS: PASS });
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
