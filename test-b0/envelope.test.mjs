// envelope.test.mjs — Task 7 (net §6.0, §6.8, §6.9): the world options, the
// plugin set and the protocol version are envelopes.
//  1. worldOpts is opaque: a field neither the core nor the relay knows
//     reaches createWorld unchanged — at the relay (its catch-up world), in
//     the welcome and the bundle, and in the page's catch-up (src catchup.js).
//     The test plugin test-b0/fixtures/opts-probe.mjs keeps w.opts.probe as
//     hashed layer state and refuses a snap whose probe is not its own.
//  2. proto: a present proto other than 1 is refused; no proto passes only
//     the classic wire (no rules, no plugins, no worldOpts).
//  3. plugins travel as ids; an unknown id is refused.rules; a room with an
//     extra plugin builds its catch-up with it.
//  4. worldOpts must be a plain object of <= 1024 bytes of JSON that the
//     core accepts, else refused.worldOpts.
// The relay is a separate process (node net-server.js, PAC_PORT=8833, with
// PAC_TEST_PLUGINS naming the probe); only that child is killed at the end.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { WebSocket } = require("ws");
const Core = await import("./fixtures/core.mjs");
const { buildBundle, splitBundle, replayBundle, cqAutoStart } =
  await import("../src/adapters/net-relay/catchup.js");
const PROBE = (await import("./fixtures/opts-probe.mjs")).default;

const PORT = 8833;
const URL = "ws://127.0.0.1:" + PORT + "/room";
const REG = { ...Core.REGISTRY, [PROBE.id]: PROBE };
const STD_IDS = Core.STD_PLUGINS.map((p) => p.id);
const PIDS = [...STD_IDS, PROBE.id];
const hexOf = (set) => (Core.sessionHash(Core.loadPlugins(set)) >>> 0).toString(16).padStart(8, "0");
const STD_HEX = hexOf(Core.STD_PLUGINS);
const PROBE_HEX = hexOf(Core.pluginsFor(PIDS, REG));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let relay = null;
const socks = [];
before(async () => {
  relay = spawn(process.execPath, ["net-server.js"], {
    cwd: ROOT,
    env: { ...process.env, PAC_DEBUG_OPEN: "1", PAC_PORT: String(PORT), PAC_TEST_PLUGINS: "test-b0/fixtures/opts-probe.mjs" },
    stdio: ["ignore", "pipe", "pipe"] });
  await new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error("relay did not start")), 8000);
    relay.stdout.on("data", (b) => {
      if (String(b).includes("HOST SERVER")) { clearTimeout(to); res(); }
    });
    relay.on("exit", (c) => { clearTimeout(to); rej(new Error("relay exited " + c)); });
  });
});
after(() => {
  for (const c of socks) { try { c.ws.terminate(); } catch (e) {} }
  if (relay) { relay.removeAllListeners("exit"); relay.kill("SIGKILL"); }
});

function client(id) {
  return new Promise((res, rej) => {
    const c = { msgs: [], ws: new WebSocket(URL) };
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
const refusedC = (c) => waitFor(c, (m) => m.t === "C" && m.refused !== undefined);
const debugRoom = async (code) => {
  const d = await (await fetch("http://127.0.0.1:" + PORT + "/debug?room=" + code + "&n=0")).json();
  return d.стаи[0];
};
async function refusalOf(cid, m) {
  const c = await client(cid);
  c.send(m);
  const r = await refusedC(c);
  assert.ok(r, "no refusal for " + JSON.stringify(m));
  return r.key;
}

// a two-seat room with the probe plugin, 60 ticks of input, then a watcher's
// bundle (the relay's catch-up world)
const WO = { probe: { tag: "zeta-7", n: [3, 1, 4] } };
async function probeRoom(code) {
  const a = await client("cid-" + code + "-a"), b = await client("cid-" + code + "-b");
  a.send({ t: "create", room: code, N: 2, proto: 1, rules: PROBE_HEX, plugins: PIDS, worldOpts: WO });
  await sleep(100);
  b.send({ t: "join", room: code, proto: 1, rules: PROBE_HEX });
  const wa = await waitT(a, "welcome"), wb = await waitT(b, "welcome");
  assert.ok(wa && wb, "no welcome: " + JSON.stringify(a.msgs.concat(b.msgs)));
  for (const c of [a, b]) c.send({ t: "I", tick: 0, codes: new Array(60).fill(0) });
  await sleep(150);
  const w = await client("cid-" + code + "-w");
  w.send({ t: "join", room: code, proto: 1, rules: PROBE_HEX, watch: true });
  const bun = await waitFor(w, (m) => m.t === "C" && (m.snap || m.refused));
  assert.ok(bun && bun.snap, "no watcher bundle: " + JSON.stringify(bun));
  return { wa, wb, bun };
}
const worldOf = (msg, extra) => Core.createWorld({ ...(msg.worldOpts || {}), ...(extra || {}),
  plugins: Core.pluginsFor(msg.plugins, REG), seed: msg.seed, nHeroes: msg.N });

test("unknown worldOpts field reaches createWorld unchanged", async () => {
  // the core alone: an unknown field is kept on w.opts, the probe layer reads it
  const w0 = Core.createWorld({ seed: 3, ...WO, plugins: Core.pluginsFor(PIDS, REG) });
  assert.deepEqual(w0.layerState.probe.v, WO.probe);
  // through the relay: welcome and bundle echo the envelope as sent
  const { wa, wb, bun } = await probeRoom("ENVA");
  assert.deepEqual(wa.worldOpts, WO); assert.deepEqual(wb.worldOpts, WO);
  assert.deepEqual(wa.plugins, PIDS); assert.deepEqual(bun.worldOpts, WO);
  assert.deepEqual((await debugRoom("ENVA")).rules, PROBE_HEX);
  // the relay's catch-up world got it: the probe is in the bundle's snap
  assert.deepEqual(JSON.parse(bun.snap).layers.probe, { v: WO.probe });
  // the page's catch-up: a world from the bundle's own envelope replays it
  const { bundle } = splitBundle(bun);
  const rw = worldOf(bun);
  const r = replayBundle(rw, bundle);
  assert.ok(r.ok, r.why);
  assert.deepEqual(rw.layerState.probe.v, WO.probe);
  // ...and a world without that option cannot (the field matters)
  const bad = replayBundle(worldOf({ ...bun, worldOpts: {} }), bundle);
  assert.equal(bad.ok, false);
  // src catchup.js buildBundle passes the room's worldOpts on unchanged
  const room = { seed: 77, N: 1, worldOpts: WO, plugins: PIDS,
                 arch: new Map([[0, new Map([[0, 0], [1, 0]])]]) };
  const b = buildBundle(room, Core, { pluginSet: Core.pluginsFor(PIDS, REG), window: 0 });
  assert.ok(b.ok, b.why);
  assert.deepEqual(b.msg.worldOpts, WO);
  assert.deepEqual(JSON.parse(b.msg.snap).layers.probe, { v: WO.probe });
});

test("wrong proto refused", async () => {
  assert.equal(await refusalOf("cid-p1", { t: "create", room: "PRA", N: 2, proto: 2, rules: STD_HEX }),
               "refused.proto");
  assert.equal(await refusalOf("cid-p2", { t: "join", room: "PRB", proto: 0, rules: STD_HEX }),
               "refused.proto");
  // a present wrong proto is refused even on the classic wire
  assert.equal(await refusalOf("cid-p3", { t: "create", room: "PRC", N: 2, proto: "1" }),
               "refused.proto");
  // no proto with a plugin set (rules, plugins or worldOpts): refused.proto
  assert.equal(await refusalOf("cid-p4", { t: "create", room: "PRD", N: 2, rules: STD_HEX }),
               "refused.proto");
  assert.equal(await refusalOf("cid-p5", { t: "create", room: "PRE", N: 2, worldOpts: {} }),
               "refused.proto");
  assert.equal(await refusalOf("cid-p6", { t: "create", room: "PRF", N: 2, plugins: STD_IDS }),
               "refused.proto");
  assert.equal(await debugRoom("PRA"), undefined, "a refused create made a room");
  // the classic wire without proto still sits down, and its welcome has no envelope
  const o = await client("cid-p7");
  o.send({ t: "create", room: "PRG", N: 1 });
  o.send({ t: "start" });
  const wel = await waitT(o, "welcome");
  assert.ok(wel, "the classic create got no welcome: " + JSON.stringify(o.msgs));
  assert.equal("worldOpts" in wel, false); assert.equal("plugins" in wel, false);
  assert.equal("rules" in (await debugRoom("PRG")), false);
  // proto 1 with the standard set passes
  const n = await client("cid-p8");
  n.send({ t: "create", room: "PRH", N: 1, proto: 1, rules: STD_HEX });
  n.send({ t: "start" });
  const wn = await waitT(n, "welcome");
  assert.ok(wn, "a proto 1 create got no welcome: " + JSON.stringify(n.msgs));
  assert.deepEqual(wn.plugins, STD_IDS); assert.deepEqual(wn.worldOpts, {});
});

test("unknown plugin id refused", async () => {
  assert.throws(() => Core.pluginsFor(["core-cmds", "nope"]), /unknown plugin: "nope"/);
  assert.throws(() => Core.createWorld({ seed: 1, plugins: ["nope"] }), /unknown plugin/);
  assert.throws(() => Core.pluginsFor("towers"), /array of ids/);
  // the relay: an id it does not know, whatever the rules
  assert.equal(await refusalOf("cid-u1", { t: "create", room: "UPA", N: 2, proto: 1,
    rules: STD_HEX, plugins: [...STD_IDS, "nope"] }), "refused.rules");
  assert.equal(await refusalOf("cid-u2", { t: "create", room: "UPB", N: 2, proto: 1,
    rules: STD_HEX, plugins: "towers" }), "refused.rules");
  // known ids whose hash is not the rules sent
  assert.equal(await refusalOf("cid-u3", { t: "create", room: "UPC", N: 2, proto: 1,
    rules: STD_HEX, plugins: PIDS }), "refused.rules");
  // a join into the probe room with the standard rules
  const a = await client("cid-u4");
  a.send({ t: "create", room: "UPD", N: 2, proto: 1, rules: PROBE_HEX, plugins: PIDS });
  await sleep(100);
  assert.equal(await refusalOf("cid-u5", { t: "join", room: "UPD", proto: 1, rules: STD_HEX }),
               "refused.rules");
  assert.equal(await debugRoom("UPA"), undefined, "a refused create made a room");
});

test("room with extra plugin builds catch-up with it", async () => {
  const { bun } = await probeRoom("ENVX");
  assert.deepEqual(bun.plugins, PIDS);
  assert.equal(bun.C, 60);
  const snap = JSON.parse(bun.snap);
  assert.ok(snap.layers.probe, "the relay's catch-up world has no probe layer");
  // the page builds it from the ids: with the probe it replays to the relay's hashes
  const { bundle } = splitBundle(bun);
  const rw = worldOf(bun);
  const r = replayBundle(rw, bundle);
  assert.ok(r.ok, r.why);
  assert.equal(rw.tick, 60);
  // replayBundle compared the relay's reference hashes (hs) on the way
  assert.ok(Array.isArray(bun.hs) && bun.hs.length > 0, "the bundle has no reference hashes");
  assert.deepEqual(rw.layerState.probe.v, WO.probe);
  // the standard set alone cannot restore that snap
  const std = Core.createWorld({ ...bun.worldOpts, seed: bun.seed, nHeroes: bun.N });
  assert.equal(replayBundle(std, bundle).ok, false);
});

test("worldOpts: a plain object of <= 1024 bytes the core accepts, else refused.worldOpts", async () => {
  const cr = (room, wo) => ({ t: "create", room, N: 2, proto: 1, rules: STD_HEX, worldOpts: wo });
  assert.equal(await refusalOf("cid-w1", cr("WOA", [1, 2])), "refused.worldOpts");
  assert.equal(await refusalOf("cid-w2", cr("WOB", "conquest")), "refused.worldOpts");
  assert.equal(await refusalOf("cid-w3", cr("WOC", null)), "refused.worldOpts");
  // 1025 bytes of JSON (a 2-byte UTF-8 letter counts twice)
  const big = { s: "я".repeat(505) + "x".repeat(7) };           // {"s":"…"} = 8 + 1010 + 7
  assert.equal(Buffer.byteLength(JSON.stringify(big)), 1025);
  assert.equal(await refusalOf("cid-w4", cr("WOD", big)), "refused.worldOpts");
  // the core refuses it (coolTicks must be a positive integer)
  assert.equal(await refusalOf("cid-w5", cr("WOE", { mode: "conquest", coolTicks: -3 })),
               "refused.worldOpts");
  // exactly 1024 bytes sits down; the welcome echoes it unchanged
  const fit = { s: "я".repeat(505) + "x".repeat(6) };
  assert.equal(Buffer.byteLength(JSON.stringify(fit)), 1024);
  const c = await client("cid-w6");
  c.send({ ...cr("WOF", fit), N: 1 });
  c.send({ t: "start" });
  const wel = await waitT(c, "welcome");
  assert.ok(wel, "a 1024-byte worldOpts got no welcome: " + JSON.stringify(c.msgs));
  assert.deepEqual(wel.worldOpts, fit);
});

// siege Task 12 fix round 1 (C1): the relay builds a world from worldOpts at
// every create; a huge ghosts count is refused fast, the relay keeps serving
test("worldOpts with a huge ghosts count is refused fast, relay stays live", async () => {
  const cr = (room, wo) => ({ t: "create", room, N: 2, proto: 1, rules: STD_HEX, worldOpts: wo });
  const t0 = Date.now();
  assert.equal(await refusalOf("cid-wg1", cr("WOG", { mode: "conquest", ghosts: 9007199254740991 })),
               "refused.worldOpts");
  assert.equal(await refusalOf("cid-wg2", cr("WOH", { ghosts: 1e8 })), "refused.worldOpts");
  assert.ok(Date.now() - t0 < 2000, "huge ghosts took " + (Date.now() - t0) + "ms");
  // the relay still serves a normal create afterwards
  const c = await client("cid-wg3");
  c.send({ ...cr("WOI", { mode: "conquest", ghosts: 1 }), N: 1 });
  c.send({ t: "start" });
  assert.ok(await waitT(c, "welcome"), "no welcome after the huge-ghosts refusals");
});

// Task 7 fix I1: a "__proto__" key (own data key after JSON.parse) would let
// an Object.assign merge and a spread merge build different worlds. The relay
// refuses such keys at create (shape only), and every merge is a spread.
test("worldOpts with a __proto__ / constructor / prototype key is refused (raw wire JSON)", async () => {
  const raw = (room, wo) => '{"t":"create","room":"' + room + '","N":2,"proto":1,"rules":"' +
    STD_HEX + '","worldOpts":' + wo + '}';
  const cases = [
    ["PPA", '{"__proto__":{"mode":"conquest"}}'],
    ["PPB", '{"a":{"b":[{"__proto__":{"x":1}}]}}'],
    ["PPC", '{"constructor":{"prototype":{"mode":"conquest"}}}'],
    ["PPD", '{"deep":{"prototype":1}}'],
  ];
  // the trap itself: the two merge styles disagree on the first case
  const wo = JSON.parse(cases[0][1]);
  assert.equal(Object.assign({}, wo).mode, "conquest");
  assert.equal(({ ...wo }).mode, undefined);
  for (const [room, w] of cases) {
    const c = await client(null);
    c.ws.send(raw(room, w).replace('{"t"', '{"id":"cid-' + room + '","t"'));
    const r = await refusedC(c);
    assert.ok(r, "no refusal for " + w);
    assert.equal(r.key, "refused.worldOpts", w);
    assert.equal(await debugRoom(room), undefined, "a refused create made a room");
  }
  // the same keys as plain values (not keys) are fine
  const ok = await client("cid-PPE");
  ok.ws.send(raw("PPE", '{"note":"__proto__ constructor prototype"}').replace('{"t"', '{"id":"cid-PPE","t"'));
  ok.send({ t: "start" });
  assert.ok(await waitFor(ok, (m) => m.t === "welcome" || (m.t === "C" && m.refused), 3000)
    .then((m) => m && m.t === "welcome"), "a value naming __proto__ was refused");
});

test("one merge style: relay catch-up and the page build the same world (wireHash) from the same worldOpts", async () => {
  const W2 = { mode: "conquest", coolTicks: 40, probe: { tag: "same", list: [1, [2, 3]] } };
  const code = "ENVH";
  const a = await client("cid-h-a"), b = await client("cid-h-b");
  a.send({ t: "create", room: code, N: 2, proto: 1, rules: PROBE_HEX, plugins: PIDS, worldOpts: W2 });
  await sleep(100);
  b.send({ t: "join", room: code, proto: 1, rules: PROBE_HEX });
  assert.ok(await waitT(a, "welcome")); assert.ok(await waitT(b, "welcome"));
  for (const c of [a, b]) c.send({ t: "I", tick: 0, codes: new Array(60).fill(0) });
  await sleep(150);
  const w = await client("cid-h-w");
  w.send({ t: "join", room: code, proto: 1, rules: PROBE_HEX, watch: true });
  const bun = await waitFor(w, (m) => m.t === "C" && (m.snap || m.refused));
  assert.ok(bun && bun.snap, "no watcher bundle: " + JSON.stringify(bun));
  assert.equal(bun.T0, 0);
  // the page's construction (loop.js roomRules + main.js makeWorld: spreads)
  const pageRules = { ...(bun.worldOpts || {}), ...(bun.plugins ? { plugins: Core.pluginsFor(bun.plugins, REG) } : {}) };
  const page = Core.createWorldLive({ ...pageRules, seed: bun.seed >>> 0, nHeroes: bun.N });
  assert.equal(page.mode, "conquest"); assert.equal(page.cq.coolTicks, 40);
  // the relay's catch-up world at T0 = 0, as it serialized it
  const relay0 = Core.createWorldLive({ ...pageRules, seed: bun.seed >>> 0, nHeroes: bun.N });
  relay0.restore(bun.snap);
  // the relay's snap is taken after the conquest auto-start (state play)
  const page0 = Core.createWorldLive({ ...pageRules, seed: bun.seed >>> 0, nHeroes: bun.N });
  cqAutoStart(page0);
  assert.equal(relay0.serialize(), page0.serialize(), "relay T0 world != page world");
  assert.equal(relay0.wireHash(), page0.wireHash(), "relay T0 wireHash != page wireHash");
  // and through the replay, checked against the relay's hs reference hashes
  const { bundle } = splitBundle(bun);
  const r = replayBundle(page, bundle);
  assert.ok(r.ok, r.why);
  assert.ok(bun.hs.length > 0);
  // the src catch-up (buildBundle) on the same room facts: same T0 world
  const room = { seed: bun.seed, N: 2, worldOpts: W2, plugins: PIDS,
                 arch: new Map([[0, new Map([[0, 0]])], [1, new Map([[0, 0]])]]) };
  const sb = buildBundle(room, Core, { pluginSet: Core.pluginsFor(PIDS, REG), window: 0 });
  assert.ok(sb.ok, sb.why);
  const src0 = Core.createWorldLive({ ...pageRules, seed: bun.seed >>> 0, nHeroes: 2 });
  src0.restore(sb.msg.snap);
  assert.equal(JSON.parse(sb.msg.snap).layers.probe.v.tag, "same");
  // a hostile worldOpts reaching a catch-up directly is merged like the page does
  const hostile = JSON.parse('{"__proto__":{"mode":"conquest"}}');
  const hb = buildBundle({ seed: 5, N: 1, worldOpts: hostile, arch: new Map([[0, new Map([[0, 0]])]]) },
                         Core, { window: 0 });
  assert.ok(hb.ok, hb.why);
  assert.equal(hb.msg.T0, 1); assert.equal(hb.msg.C, 1);         // window 0: the snap is at tick 1
  const pw = Core.createWorld({ ...hostile, seed: 5 });
  assert.equal(pw.mode, "classic");
  pw.start(); pw.stepTick([0]);               // as the catch-up: started, one tick
  const hw = Core.createWorld({ ...hostile, seed: 5 });
  hw.restore(hb.msg.snap);                     // a conquest snap would not restore here
  assert.equal(hw.wireHash(), pw.wireHash(), "catch-up merged the hostile key unlike the page");
});
