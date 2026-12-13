// numbers-relay.test.mjs — Numbers Task 3: the relay uses the same file.
//  1. net-server.js takes its own numbers (ATTACK_COOL, LAG_CUT, RESUME_MS)
//     from src/config/numbers.js DEFAULTS: no literal default left in it.
//  2. A create whose worldOpts.numbers is bad (unknown key, string, float,
//     out of range, not an object) is answered refused.worldOpts.
//  3. A room created with worldOpts {numbers:{GHOST_PACE:500}}: two clients play
//     200 ticks with the same wireHash every tick, and a third client that
//     joins late (catch-up bundle) reaches the same wireHash.
// The relay is a separate process (node net-server.js, PAC_PORT=8871, no
// PAC_* number overrides); only that child is killed at the end.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRelayNet } from "../src/adapters/net-relay/relay-net.js";
import { replayBundle } from "../src/adapters/net-relay/catchup.js";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { WebSocket } = require("ws");
const Core = await import("./fixtures/core.mjs");
const { DEFAULTS } = await import("../src/config/numbers.js");

const PORT = 8871;
const URL = "ws://127.0.0.1:" + PORT + "/room";
const RULES_HEX = (Core.sessionHash(Core.loadPlugins(Core.STD_PLUGINS)) >>> 0)
  .toString(16).padStart(8, "0");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let relay = null;
const socks = [];
const nets = [];
before(async () => {
  // only the port and the lobby window (so two seats start together at
  // tick 0); every PAC_* number override is removed
  const env = { ...process.env, PAC_DEBUG_OPEN: "1", PAC_PORT: String(PORT), PAC_LOBBY: "30000" };
  for (const k of ["PAC_ATTACK_COOL", "PAC_RESUME_MS", "PAC_LAG_CUT", "PAC_AWAY_MS", "PAC_XC_HOLD"]) delete env[k];
  relay = spawn(process.execPath, ["net-server.js"], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
  await new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error("relay did not start")), 8000);
    relay.stdout.on("data", (b) => {
      if (String(b).includes("HOST SERVER")) { clearTimeout(to); res(); }
    });
    relay.on("exit", (c) => { clearTimeout(to); rej(new Error("relay exited " + c)); });
  });
});
after(async () => {
  for (const c of socks) { try { c.ws.terminate(); } catch (e) {} }
  for (const n of nets) { try { await n.close(); } catch (e) {} }
  if (relay) { relay.removeAllListeners("exit"); relay.kill("SIGKILL"); }
});

// the relay's own room view (GET /debug?room=CODE): null until the room exists
async function roomView(code) {
  const r = await fetch("http://127.0.0.1:" + PORT + "/debug?room=" + encodeURIComponent(code));
  const j = await r.json();
  return j["стаи"].length ? j["стаи"][0] : null;
}
// wait (polling the relay) until room `code` exists with `n` seated players
async function seated(code, n, ms) {
  const t0 = Date.now();
  for (;;) {
    const r = await roomView(code);
    if (r && r["играчи"].filter((p) => p["готов"]).length >= n) return r;
    if (Date.now() - t0 > ms) throw new Error("timeout: " + n + " seated in " + code);
    await sleep(10);
  }
}

async function until(pred, ms, what) {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error("timeout: " + what);
    await sleep(5);
  }
}

test("net-server.js takes its numbers from src/config/numbers.js (no literal default left)", () => {
  const src = fs.readFileSync(path.join(ROOT, "net-server.js"), "utf8");
  assert.match(src, /require\("\.\/src\/config\/numbers\.js"\)/, "net-server.js requires the numbers file");
  assert.doesNotMatch(src, /\b30000\b/, "no literal ATTACK_COOL 30000");
  assert.doesNotMatch(src, /\b15000\b/, "no literal RESUME_MS 15000");
  /* owner 2026-12-13: the five admin-editable numbers go through
     relay-settings.cjs (saved > env > DEFAULTS); each still has its env var
     and its DEFAULTS row, and net-server.js hands it DEFAULTS */
  /* owner 2026-12-13: the admin numbers are read in server/compose/admin-numbers.cjs (net-server.js stays
     under 300 lines); net-server.js takes its RN from there */
  assert.match(src, /require\("\.\/server\/compose\/admin-numbers\.cjs"\)\.adminNumbers\(\{ env: process\.env/);
  const adm = fs.readFileSync(path.join(ROOT, "server/compose/admin-numbers.cjs"), "utf8");
  assert.match(adm, /relayNumbersOf\(\{ env, saved, defaults: DEFAULTS \}\)/);
  for (const name of ["ATTACK_COOL_MS", "RESUME_MS", "LAG_CUT", "AWAY_MS", "XC_HOLD_MS"])
    assert.match(src, new RegExp("^const " + name + " = RN\\.", "m"), name + " comes from relayNumbersOf");
  const { TUNE } = createRequire(import.meta.url)("../server/config/relay-settings.cjs");
  assert.deepEqual(Object.fromEntries(Object.entries(TUNE).map(([f, e]) => [f, [e.row, e.env]])), {
    attackCoolMs: ["ATTACK_COOL", "PAC_ATTACK_COOL"], resumeMs: ["RESUME_MS", "PAC_RESUME_MS"],
    awayMs: ["RESUME_MS", "PAC_AWAY_MS"], lagCut: ["LAG_CUT", "PAC_LAG_CUT"], xcHoldMs: ["XC_HOLD", "PAC_XC_HOLD"] });
  // the table still has the relay's three numbers
  assert.equal(DEFAULTS.ATTACK_COOL, 0, "the wait is off by default (owner 2026-11-29)");
  assert.equal(DEFAULTS.LAG_CUT, 1000);
  assert.equal(DEFAULTS.RESUME_MS, 15000);
  assert.equal(DEFAULTS.XC_HOLD, 60000);
});

// seat states Task 2: the client's way back waits backFirst, doubling up to
// backMax (relay.backFirst 0.6 s, relay.backMax 5 s in config.json)
test("relay.backFirst and relay.backMax default to 600 and 5000 ms", () => {
  assert.equal(DEFAULTS.BACK_FIRST, 600);
  assert.equal(DEFAULTS.BACK_MAX, 5000);
});

function raw() {
  return new Promise((res, rej) => {
    const c = { msgs: [], ws: new WebSocket(URL) };
    socks.push(c);
    c.ws.on("error", rej);
    c.ws.on("message", (b) => { try { c.msgs.push(JSON.parse(b.toString())); } catch (e) {} });
    c.send = (m) => c.ws.send(JSON.stringify(m));
    c.ws.on("open", () => res(c));
  });
}
async function firstC(c, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const m = c.msgs.find((x) => x.t === "C" || x.t === "welcome" || x.t === "W");
    if (m) return m;
    await sleep(15);
  }
  return null;
}

// review M9: a create on a map the relay has no file for names the map
// (refused.noMap {map}), also when it carries worldOpts
test("a create on a missing map is refused.noMap with the map's name", async () => {
  const c = await raw();
  c.send({ t: "create", room: "NOMAP@2", id: "eeeeeeee-0000-4000-8000-000000000001",
           proto: 1, rules: RULES_HEX, map: "no-such-map",
           worldOpts: { numbers: { GHOST_PACE: 500 } } });
  const m = await firstC(c, 3000);
  assert.ok(m, "an answer");
  assert.equal(m.refused, true);
  assert.equal(m.key, "refused.noMap");
  assert.deepEqual(m.args, { map: "no-such-map" });
});

test("a create with a bad worldOpts.numbers is refused.worldOpts", async () => {
  const bad = [{ FOO: 1 }, { GHOST_PACE: "604" }, { GHOST_PACE: 604.5 }, { NEED_PCT: -1 }, []];
  let i = 0;
  for (const numbers of bad) {
    // each one must also be a bad world for the core itself
    assert.throws(() => Core.createWorld({ seed: 1, nHeroes: 1, numbers }), /^Error: numbers: /);
    const c = await raw();
    c.send({ t: "create", room: "BADNUM" + (i++) + "@2", id: "cccccccc-0000-4000-8000-00000000000" + i,
             proto: 1, rules: RULES_HEX, worldOpts: { numbers } });
    const m = await firstC(c, 3000);
    assert.ok(m, "an answer to " + JSON.stringify(numbers));
    assert.equal(m.t, "C", "refused, not welcomed: " + JSON.stringify(numbers));
    assert.equal(m.refused, true);
    assert.equal(m.key, "refused.worldOpts", JSON.stringify(numbers));
  }
  // a good override is not refused
  const good = await raw();
  good.send({ t: "create", room: "GOODNUM@2", id: "dddddddd-0000-4000-8000-000000000001",
            proto: 1, rules: RULES_HEX, worldOpts: { numbers: { GHOST_PACE: 500 } } });
  // accepted = the relay opened the room and seated the creator
  const room = await seated("GOODNUM@2", 1, 5000);
  assert.equal(room.N, 2);
  assert.equal(good.msgs.some((m) => m.t === "C" && m.refused), false, "GHOST_PACE 500 is not refused");
});

// a client: the adapter plus its own world, stepped with what it delivers
function player(id) {
  const net = createRelayNet({ url: URL, id, rulesHex: RULES_HEX, WebSocket, wireMax: 100000 });
  nets.push(net);
  // p.err: the first error inside the tick callback (it runs in a timer, so
  // a throw there would not reach the test); every wait checks it (ok())
  const p = { net, w: null, hs: new Map(), stream: [], paused: false, err: null };
  net.onTick((tick, codes, cmds, stage, needHash) => {
    if (p.err) return undefined;
    try {
      assert.ok(p.w, "a world before the first tick");
      p.stream.push([tick, codes.slice(), cmds.slice(), stage.slice()]);
      // as the app's loop does it (src/app/loop.js onTick)
      for (const [s, k] of stage) p.w.applySys(s, { k });
      for (const [seat, c] of cmds) p.w.applyCmd(seat, c);
      p.w.stepTick(codes);
      const h = p.w.wireHash() >>> 0;
      p.hs.set(tick, h);
      return needHash ? h : undefined;
    } catch (e) { p.err = e; return undefined; }
  });
  return p;
}
// throws the first tick-callback error of any of ps
function ok(...ps) { for (const p of ps) if (p.err) throw p.err; return true; }
// as the app builds it (src/app/loop.js open/fromBundle): the welcome or
// the bundle carries the room's worldOpts; a fresh seat starts the world,
// a bundle's world is started by its replay
function worldOf(op) {
  const m = op.bundle || op;
  const w = Core.createWorld({ ...(m.worldOpts || {}), seed: m.seed, nHeroes: m.N });
  if (!op.bundle && !op.snap) w.start();
  return w;
}
function pumpAll(ps) {
  const iv = setInterval(() => { for (const p of ps) if (!p.paused && !p.err) p.net.pump(4); }, 4);
  return () => clearInterval(iv);
}

test("a room with worldOpts {numbers:{GHOST_PACE:500}}: two clients, 200 ticks, same wireHash; a late joiner reaches it", async () => {
  const WO = { numbers: { GHOST_PACE: 500 } };
  const a = player("a1a1a1a1-0000-4000-8000-000000000001");
  const b = player("b2b2b2b2-0000-4000-8000-000000000002");
  const pa = a.net.open("NUMS@3", { create: true, nick: "ann", worldOpts: WO });
  await seated("NUMS", 1, 5000);          // the room exists before b joins
  const pb = b.net.open("NUMS@3", { nick: "bob" });
  // both seated, then the human start (the lobby would wait for a third)
  await seated("NUMS", 2, 5000);
  a.net.startNow();
  const [ra, rb] = await Promise.all([pa, pb]);
  for (const r of [ra, rb]) {
    assert.deepEqual(r.worldOpts, WO, "the room's worldOpts reach every seat");
    assert.equal(r.bundle, undefined, "both seated before the start: no catch-up");
  }
  a.w = worldOf(ra); b.w = worldOf(rb);
  assert.equal(a.w.numbers.GHOST_PACE, 500, "the override is in the world");
  const stop = pumpAll([a, b]);
  let c = null, stop2 = null;
  try {
    await until(() => ok(a, b) && a.hs.size >= 200 && b.hs.size >= 200, 30000, "200 ticks");
    for (let t = 0; t < 200; t++)
      assert.equal(a.hs.get(t), b.hs.get(t), "same wireHash at tick " + t);
    // the override changes the game: a default world fed a's 200 ticks
    // ends on another hash
    const def = Core.createWorld({ seed: ra.seed, nHeroes: ra.N });
    def.start();
    for (const [, codes, cmds, stage] of a.stream.slice(0, 200)) {
      for (const [s, k] of stage) def.applySys(s, { k });
      for (const [s, c] of cmds) def.applyCmd(s, c);
      def.stepTick(codes);
    }
    assert.equal(a.w.state, "play", "the game runs");
    assert.notEqual(def.wireHash() >>> 0, a.hs.get(199), "GHOST_PACE 500 is a different game");

    // the late joiner: a and b hold, c takes seat 2 with the bundle
    a.paused = true; b.paused = true;
    await sleep(50);
    c = player("c3c3c3c3-0000-4000-8000-000000000003");
    const rc = await c.net.open("NUMS@3", {});
    assert.equal(rc.seat, 2);
    assert.ok(rc.bundle, "a late joiner gets the bundle");
    assert.deepEqual(rc.bundle.worldOpts, WO, "the override reaches the late joiner in the bundle");
    c.w = worldOf(rc);
    const rep = replayBundle(c.w, rc.bundle);
    assert.equal(rep.ok, true, rep.why);
    const C = rc.bundle.C;
    assert.equal(c.w.numbers.GHOST_PACE, 500);
    const hC = c.w.wireHash() >>> 0;
    a.paused = false; b.paused = false;
    stop2 = pumpAll([c]);
    await until(() => ok(a, b, c) && c.hs.size >= 60 && a.hs.size >= C + 60 && b.hs.size >= C + 60,
                20000, "60 ticks together");
    assert.equal(hC, a.hs.get(C - 1), "the caught-up world = the seats' world after tick C-1");
    for (let t = C; t < C + 60; t++) {
      assert.equal(c.hs.get(t), a.hs.get(t), "late joiner = a at tick " + t);
      assert.equal(c.hs.get(t), b.hs.get(t), "late joiner = b at tick " + t);
    }
    for (const p of [a, b, c]) {
      const st = p.net.status();
      assert.equal(st.dead, false, "no death: " + st.msg);
      assert.equal(st.desync, false);
    }
  } finally { stop(); if (stop2) stop2(); }
});
