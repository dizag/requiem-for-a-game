// world-relay.test.mjs — world-map Task 6: the relay's home is a square of
// the world grid (relay-world.cjs); records and known squares go through the
// storage controller (relay-store.cjs) and outlive a restart (PAC_DATA).
// Every test runs its own relay on its own port (8941–8949), killed by PID.
//  1. home twice -> the same square; the next CID -> spiral idx 1, other form;
//  2. the own conquest create on the square code (map set) is accepted; a
//     foreign CID's create on it is refused (the starter-open entry is Task 7);
//  3. a conquered square and a plain home survive a SIGKILL + restart;
//  4. R13: a grey square (no record) frees RESUME_MS after its room emptied,
//     while its player is online in another room, and leaves the known list;
//  5. an offline owner's square waits for its room to empty;
//  6. HOME_MAX eviction never drops the record of a square (pure helper);
//  7. no PAC_DATA: no file anywhere; R10: an unreadable file stops the relay.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SERVER = path.join(ROOT, "net-server.js");
const { WebSocket } = require("ws");
const { openStore } = require("../relay-store.cjs");
const WORLD = require("../src/config/world.json");
const { spiralAt } = require("../relay-world.cjs");
const Core = await import("./fixtures/core.mjs");
const { SIEGE_SEATS } = await import("../src/plugins/siege/index.js");   // world-map R4
const RULES_HEX = (Core.sessionHash(Core.loadPlugins(Core.STD_PLUGINS)) >>> 0)
  .toString(16).padStart(8, "0");
const JOIN = { proto: 1, rules: RULES_HEX };
const CQ = { mode: "conquest" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = (tag) => fs.mkdtempSync(path.join(os.tmpdir(), "pac-world-" + tag + "-"));

const procs = [], socks = [];
after(() => {
  for (const c of socks) { try { c.ws.terminate(); } catch (e) {} }
  for (const p of procs) { p.removeAllListeners("exit"); p.kill("SIGKILL"); }
});

// a relay on `port`; resolves {p, out} when it listens
function startRelay(port, env, cwd) {
  const p = spawn(process.execPath, [SERVER], {
    cwd: cwd || ROOT,
    env: { ...process.env, PAC_DEBUG_OPEN: "1", PAC_PORT: String(port), ...env },
    stdio: ["ignore", "pipe", "pipe"] });
  procs.push(p);
  const box = { p, out: "" };
  p.stdout.on("data", (b) => { box.out += String(b); });
  p.stderr.on("data", (b) => { box.out += String(b); });
  return new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error("relay did not start: " + box.out)), 8000);
    p.stdout.on("data", () => {
      if (box.out.includes("HOST SERVER")) { clearTimeout(to); res(box); }
    });
    p.on("exit", (c) => { clearTimeout(to); rej(new Error("relay exited " + c + ": " + box.out)); });
  });
}
const kill = (box) => new Promise((res) => {
  box.p.removeAllListeners("exit");
  box.p.once("exit", () => res());
  box.p.kill("SIGKILL");
});

function client(id, port) {
  return new Promise((res, rej) => {
    const c = { msgs: [], ws: new WebSocket("ws://127.0.0.1:" + port + "/room") };
    socks.push(c);
    c.ws.on("error", rej);
    c.ws.on("message", (b) => { try { c.msgs.push(JSON.parse(b.toString())); } catch (e) {} });
    c.send = (m) => c.ws.send(JSON.stringify(id ? { id, ...m } : m));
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
const waitT = (c, t, ms) => waitFor(c, (m) => m.t === t, ms);
const closeC = (c) => new Promise((res) => {
  if (c.ws.readyState !== 1) { res(); return; }
  c.ws.once("close", res); c.ws.close();
});
async function homeOf(cid, port) {
  const h = await client(cid, port);
  h.send({ t: "home" });
  const m = await waitT(h, "home");
  await closeC(h);
  return m;
}
const debugRoom = async (code, port) => {
  const d = await (await fetch("http://127.0.0.1:" + port + "/debug?room=" + code + "&n=0")).json();
  return d.стаи[0];
};
// the CID opens its starter (conquest create on its square code, its form)
async function openStarter(cid, home, port) {
  const o = await client(cid, port);
  o.send({ t: "create", room: home.code, conquest: true, map: home.map, ...JOIN, worldOpts: CQ });
  return o;
}
// the CID wins its starter: the outcome the siege tests use
async function conquer(cid, port) {
  const home = await homeOf(cid, port);
  const o = await openStarter(cid, home, port);
  assert.ok(await waitT(o, "welcome"), "no welcome for the starter");
  o.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });
  await sleep(60);
  o.send({ t: "O", tick: 5, r: { k: "conquered" }, h: 7 });
  assert.ok(await waitT(o, "owned"), "the win was not accepted");
  return { home, o };
}
const knownOf = async (file, pid) => {
  const s = openStore({ path: file, flushMs: 60000 });
  return s.getKnown(pid);    // never closed: a reader must not write the file
};

test("home twice same square; the next CID gets spiral idx 1, the other form", async () => {
  const PORT = 8941;
  await startRelay(PORT, {});
  const [s1, s2] = await Promise.all([client("w-a", PORT), client("w-a", PORT)]);
  s1.send({ t: "home" }); s2.send({ t: "home" });
  const [h1, h2] = await Promise.all([waitT(s1, "home"), waitT(s2, "home")]);
  assert.ok(h1 && h2, "no home");
  const pick = (h) => ({ x: h.x, y: h.y, code: h.code, seed: h.seed, map: h.map });
  assert.deepEqual(pick(h1), pick(h2), "two sockets of one CID got two squares");
  assert.deepEqual([h1.x, h1.y], [0, 0]);
  assert.equal(h1.map, WORLD.forms[0].map);
  assert.ok(/^MAZE-[0-9A-F]{8}$/.test(h1.code));
  assert.equal(Number.isInteger(h1.seed), true);
  const hb = await homeOf("w-b", PORT);
  assert.deepEqual([hb.x, hb.y], spiralAt(1), "b is not at spiral idx 1");
  assert.equal(hb.map, WORLD.newForms[1 % WORLD.newForms.length], "b's square: the next new form");
  assert.notEqual(hb.code, h1.code);
  // asked again later: still the same square
  assert.deepEqual(pick(await homeOf("w-a", PORT)), pick(h1));
});

test("own conquest create on the square code is accepted, a foreign one refused", async () => {
  const PORT = 8942;
  await startRelay(PORT, {});
  const ha = await homeOf("cr-a", PORT);
  await homeOf("cr-b", PORT);
  const o = await openStarter("cr-a", ha, PORT);
  const w = await waitT(o, "welcome");
  assert.ok(w, "the own create on the square code was refused");
  // world-map R4 (rulings.md): a starter room has SIEGE_SEATS seats from creation
  assert.equal(w.N, SIEGE_SEATS);
  assert.equal(w.seed >>> 0, ha.seed >>> 0, "the starter room is not seeded by the square");
  await closeC(o);
  await sleep(100);
  const f = await client("cr-b", PORT);
  f.send({ t: "create", room: ha.code, conquest: true, map: ha.map, ...JOIN, worldOpts: CQ });
  // spec (world-map): „Днешният отказ `refused.private` за стартов лабиринт на квадрат отпада“
  const ref = await waitFor(f, (m) => m.t === "refused" || m.t === "C" || m.t === "welcome");
  assert.ok(ref, "no answer to the foreign create");
  assert.notEqual(ref.key, "refused.private");
});

test("a conquered square and a plain home survive a restart", async () => {
  const dir = tmp("restart"), file = path.join(dir, "world.json");
  const env = { PAC_DATA: file, PAC_WORLD_FLUSH_MS: "300" };
  const r1 = await startRelay(8943, env);
  const { home: ha, o } = await conquer("rs-a", 8943);
  await closeC(o);
  const hb = await homeOf("rs-b", 8943);
  await sleep(300 + 500);
  await kill(r1);
  assert.ok(fs.existsSync(file), "no data file after the flush");
  await startRelay(8944, env);
  const a2 = await homeOf("rs-a", 8944);
  assert.equal(a2.owned, true, "the conquered square is not owned after the restart");
  assert.equal(a2.code, ha.code);
  assert.deepEqual([a2.x, a2.y, a2.seed, a2.map], [ha.x, ha.y, ha.seed, ha.map]);
  const b2 = await homeOf("rs-b", 8944);
  assert.deepEqual([b2.x, b2.y, b2.code, b2.seed], [hb.x, hb.y, hb.code, hb.seed],
                   "b lost its square in the restart");
  assert.equal(b2.owned, undefined);
  // the owned maze sleeps on its record: the owner opens it again
  const re = await openStarter("rs-a", a2, 8944);
  const w = await waitT(re, "welcome");
  assert.ok(w, "the owned maze did not open after the restart");
  assert.equal(w.owned, true);
});

test("R13: a grey square frees RESUME_MS after its room emptied, its player online elsewhere", async () => {
  const dir = tmp("grey"), file = path.join(dir, "world.json");
  const PORT = 8945;
  await startRelay(PORT, { PAC_DATA: file, PAC_WORLD_FLUSH_MS: "300", PAC_RESUME_MS: "300" });
  const ha = await homeOf("gr-a", PORT);
  const hb = await homeOf("gr-b", PORT);
  // a opens its starter, then leaves it for b's classic room
  const o = await openStarter("gr-a", ha, PORT);
  assert.ok(await waitT(o, "welcome"));
  const b = await client("gr-b", PORT);
  b.send({ t: "create", room: "GREYB", N: 2, ...JOIN });
  await sleep(100);
  o.send({ t: "leave" });
  const a2 = await client("gr-a", PORT);
  a2.send({ t: "join", room: "GREYB", ...JOIN });
  assert.ok(await waitT(a2, "welcome"), "a did not get into b's room");
  assert.ok(await waitT(b, "welcome"), "b's classic room did not start");
  await sleep(300 + 300 + 200);
  assert.equal(a2.ws.readyState, 1, "a is not online in b's room");
  // a new CID gets a's old cell, under a new code
  const hc = await homeOf("gr-c", PORT);
  assert.deepEqual([hc.x, hc.y], [ha.x, ha.y], "the grey square was not freed");
  assert.notEqual(hc.code, ha.code, "the freed square kept its code");
  // a's known list lost it (the map shows it as fog)
  await sleep(300 + 300);
  const known = await knownOf(file, "gr-a");
  assert.equal(known.includes(ha.x + "," + ha.y), false, "a still knows its freed square");
  assert.ok((await knownOf(file, "gr-b")).includes(hb.x + "," + hb.y), "b's own square is not known");
  // a's next home is another square
  const a3 = await homeOf("gr-a", PORT);
  assert.notDeepEqual([a3.x, a3.y], [ha.x, ha.y]);
  assert.notDeepEqual([a3.x, a3.y], [hb.x, hb.y]);
});

test("an offline owner's square waits for its room to empty", async () => {
  const PORT = 8946;
  await startRelay(PORT, { PAC_RESUME_MS: "300" });
  const { home: ha, o } = await conquer("vq-a", PORT);
  o.send({ t: "leave" });
  await sleep(250);
  assert.ok((await debugRoom(ha.code, PORT)).sleeping, "the owned maze does not sleep");
  const b = await client("vq-b", PORT);
  b.send({ t: "join", room: ha.code, ...JOIN });
  assert.ok(await waitFor(b, (m) => m.t === "C" && !m.refused), "b did not get into a's maze");
  // a has no socket now; b sits in its maze
  await sleep(600);
  const c1 = await homeOf("vq-c1", PORT);
  assert.notDeepEqual([c1.x, c1.y], [ha.x, ha.y], "a's square was vacated under b");
  b.send({ t: "leave" });
  await sleep(600 + 200);
  const c2 = await homeOf("vq-c2", PORT);
  assert.deepEqual([c2.x, c2.y], [ha.x, ha.y], "a's square was not vacated after its room emptied");
  assert.notEqual(c2.code, ha.code);
  assert.equal(c2.owned, undefined, "the vacated square kept a's record");
  assert.equal(await debugRoom(ha.code, PORT), undefined, "a's sleeping maze outlived its square");
});

test("HOME_MAX eviction never drops the record of a square", async () => {
  const { trimRecords } = require("../net-server.js");
  const recs = new Map();
  recs.set("MAZE-SQ0", { code: "MAZE-SQ0", x: 0, y: 0 });
  for (let i = 0; i < 6; i++) recs.set("OLD" + i, { code: "OLD" + i });
  recs.set("MAZE-SQ1", { code: "MAZE-SQ1", x: 0, y: 1 });
  const gone = trimRecords(recs, 3);
  // down to the cap, oldest first, the squares skipped
  assert.deepEqual(gone.map((r) => r.code), ["OLD0", "OLD1", "OLD2", "OLD3", "OLD4"]);
  assert.deepEqual([...recs.keys()], ["MAZE-SQ0", "OLD5", "MAZE-SQ1"]);
  recs.delete("OLD5");
  // only squares left: over the cap, nothing goes
  for (let i = 2; i < 6; i++) recs.set("MAZE-SQ" + i, { code: "MAZE-SQ" + i, x: i, y: 0 });
  assert.deepEqual(trimRecords(recs, 3), []);
  assert.equal(recs.size, 6);
});

test("no PAC_DATA: no file in the cwd or the temp dir", async () => {
  const cwd = tmp("cwd"), tdir = tmp("tdir");
  const env = { TMPDIR: tdir, TMP: tdir, TEMP: tdir, PAC_WORLD_FLUSH_MS: "100" };
  delete process.env.PAC_DATA;
  await startRelay(8947, env, cwd);
  const { o } = await conquer("nd-a", 8947);
  await closeC(o);
  await homeOf("nd-b", 8947);
  await sleep(400);
  assert.deepEqual(fs.readdirSync(cwd), [], "the relay wrote into its cwd");
  assert.deepEqual(fs.readdirSync(tdir), [], "the relay wrote into the temp dir");
});

test("R10: an unreadable data file stops the relay, named, and is left as it was", async () => {
  const dir = tmp("bad"), file = path.join(dir, "world.json");
  fs.writeFileSync(file, "{ not json");
  const p = spawn(process.execPath, [SERVER], {
    cwd: ROOT, env: { ...process.env, PAC_PORT: "8948", PAC_DATA: file },
    stdio: ["ignore", "pipe", "pipe"] });
  procs.push(p);
  let out = "";
  p.stdout.on("data", (b) => { out += String(b); });
  p.stderr.on("data", (b) => { out += String(b); });
  const code = await new Promise((res) => {
    const to = setTimeout(() => p.kill("SIGKILL"), 5000);   // a relay that listens is a fail
    p.on("exit", (c) => { clearTimeout(to); res(c); });
  });
  assert.notEqual(code, 0, "the relay ran on a broken file");
  assert.ok(out.includes(file), "the message does not name the file: " + out);
  assert.equal(out.includes("HOST SERVER"), false, "the relay listened");
  assert.equal(fs.readFileSync(file, "utf8"), "{ not json", "the broken file was changed");
  assert.deepEqual(fs.readdirSync(dir), ["world.json"]);
});
