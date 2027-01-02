// steward.test.mjs — siege Task 9: steward snapshots and the empty maze
// (net §6.6, §6.8), against a real relay on PORT 8846 (killed by PID).
//  1. {t:"steward", seat} names the lowest live seat and moves when it leaves;
//  2. {t:"snap", tick, h, data} from the steward is accepted only when
//     another live seat's H (or O.h) for that tick equals h, or the steward
//     is alone; a snap from a non-steward, too big, or whose data does not
//     hash to h is refused;
//  3. a snap at an outcome tick, verified by the other seat's O.h; everyone
//     leaves at once; re-entry starts from that snap and the new ownerSeat;
//  4. the empty maze stands still: re-entry after a gap gets exactly the
//     accepted snap (same world tick, sim clock and hash);
//  5. a commander's XC sent into the empty maze is not timed out and is
//     carried by the entrant at its first tick.
//  6. (follow-up) the last seat's exit snap holds the exit: re-entry from
//     it does not revive the exited hero.
//  7. (fix round 1) the queued XC through the real client path (createLoop +
//     the relay adapter): fresh -> relTop = C-1 -> onCarry -> stamp lands at
//     C, in the entrant's first delivered tick, and the same tick reaches
//     the commander and a later watcher's bundle.
//  8. (fix round 1) MY MAZE from the exit snap: the owner's hero comes in at
//     tick 0 (an "in" seat event) on the page and in a watcher's catch-up.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createLoop } from "../src/app/loop.js";
import { createRelayNet } from "../src/adapters/net-relay/relay-net.js";
import { replayBundle } from "../src/adapters/net-relay/catchup.js";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { WebSocket } = require("ws");
const Core = await import("./fixtures/core.mjs");

const PORT = 8846;
const URL = "ws://127.0.0.1:" + PORT + "/room";
const PLUGINS = Core.loadPlugins(Core.STD_PLUGINS);
const RULES_HEX = (Core.sessionHash(PLUGINS) >>> 0).toString(16).padStart(8, "0");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let relay = null;
const socks = [], nets = [];
before(async () => {
  relay = spawn(process.execPath, ["net-server.js"], {
    cwd: ROOT, env: { ...process.env, PAC_DEBUG_OPEN: "1", PAC_PORT: String(PORT), PAC_LOBBY: "30000" },
    stdio: ["ignore", "pipe", "pipe"] });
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
const debugRoom = async (code) => {
  const d = await (await fetch("http://127.0.0.1:" + PORT + "/debug?room=" + code + "&n=0")).json();
  return d.стаи[0];
};
async function hotRoom(code, ids) {
  const cs = [];
  for (const id of ids) cs.push(await client(id));
  cs[0].send({ t: "create", room: code, N: ids.length, proto: 1, rules: RULES_HEX });
  await sleep(100);
  for (const c of cs.slice(1)) c.send({ t: "join", room: code, proto: 1, rules: RULES_HEX });
  for (const c of cs) assert.ok(await waitT(c, "welcome"), "no welcome");
  return cs;
}
const commit = (cs, tick, n) => {
  for (const c of cs) c.send({ t: "I", tick, codes: new Array(n || 10).fill(0) });
};
// the room's world after net tick T (every code 0, no seat events), as a
// seat's page has it: {h: wireHash, data, w}
function worldAt(welcome, T) {
  const w = Core.createWorld({ ...(welcome.worldOpts || {}), plugins: Core.STD_PLUGINS,
                               seed: welcome.seed >>> 0, nHeroes: welcome.N });
  w.start();
  for (let t = 0; t <= T; t++) w.stepTick(new Array(welcome.N).fill(0));
  return { h: w.wireHash() >>> 0, data: JSON.parse(w.serialize()), w };
}
const refusals = (c) => c.msgs.filter((m) => m.t === "snapRefused");
const join = (c, code, extra) => c.send({ t: "join", room: code, proto: 1, rules: RULES_HEX, ...(extra || {}) });

test("steward moves when lowest seat leaves", async () => {
  const [a, b, c] = await hotRoom("STW", ["cid-stw-a", "cid-stw-b", "cid-stw-c"]);
  for (const x of [a, b, c]) {
    const m = await waitFor(x, (m) => m.t === "steward");
    assert.ok(m, "no steward message");
    assert.equal(m.seat, 0, "the steward is not the lowest live seat");
  }
  a.send({ t: "leave" });
  for (const x of [b, c]) {
    const m = await waitFor(x, (m) => m.t === "steward" && m.seat === 1);
    assert.ok(m, "the steward did not move to seat 1");
  }
  assert.equal((await debugRoom("STW")).steward, 1);
});

test("mismatching snap refused", async () => {
  const [a, b] = await hotRoom("SMM", ["cid-smm-a", "cid-smm-b"]);
  const wel = a.msgs.find((m) => m.t === "welcome");
  commit([a, b], 0, 20);
  await sleep(50);
  const s4 = worldAt(wel, 4), s9 = worldAt(wel, 9);
  // not the steward
  b.send({ t: "snap", tick: 4, h: s4.h, data: s4.data });
  assert.equal((await waitT(b, "snapRefused")).why, "not steward");
  // data that does not hash to h
  a.send({ t: "snap", tick: 4, h: (s4.h + 1) >>> 0, data: s4.data });
  assert.equal((await waitT(a, "snapRefused")).why, "mismatch");
  // the other seat's H for that tick differs
  a.msgs.length = 0;
  b.send({ t: "H", tick: 4, h: (s4.h + 7) >>> 0, src: 1 });
  await sleep(50);
  a.send({ t: "snap", tick: 4, h: s4.h, data: s4.data });
  assert.equal((await waitT(a, "snapRefused")).why, "mismatch");
  // too big
  a.msgs.length = 0;
  a.send({ t: "snap", tick: 9, h: s9.h, data: { pad: "x".repeat(70000) } });
  assert.equal((await waitT(a, "snapRefused")).why, "too big");
  assert.equal((await debugRoom("SMM")).cmds.baseAt, undefined, "a refused snap moved the base");
  // the matching H: accepted, the base moves to the next tick
  a.msgs.length = 0;
  b.send({ t: "H", tick: 9, h: s9.h, src: 1 });
  await sleep(50);
  a.send({ t: "snap", tick: 9, h: s9.h, data: s9.data });
  await sleep(300);
  assert.deepEqual(refusals(a), [], "a verified snap was refused");
  const d = await debugRoom("SMM");
  assert.equal(d.cmds.baseAt, 10);
  assert.equal(d.snap.tick, 9);
});

// a two-seat room whose owner outcome (seat 1) and the steward's snap at
// that tick were accepted; -> {a, b, wel, s}
async function ownedRoom(code, ids) {
  const [a, b] = await hotRoom(code, ids);
  const wel = a.msgs.find((m) => m.t === "welcome");
  commit([a, b], 0, 15);       // not past 5 + O_LAG: no dissent before the O
  await sleep(50);
  const s = worldAt(wel, 5);
  a.send({ t: "O", tick: 5, r: { k: "owner", seat: 1 }, h: s.h });
  b.send({ t: "O", tick: 5, r: { k: "owner", seat: 1 }, h: s.h });
  assert.ok(await waitT(b, "owned"), "the owner outcome was not accepted");
  a.send({ t: "snap", tick: 5, h: s.h, data: s.data });   // verified by b's O.h
  await sleep(300);
  assert.deepEqual(refusals(a), [], "the outcome snap was refused");
  assert.equal((await debugRoom(code)).cmds.baseAt, 6);
  return { a, b, wel, s };
}
// a C bundle's snap restored: its wireHash and world clock
function bundleWorld(wel, bun) {
  const w = Core.createWorld({ ...(bun.worldOpts || {}), plugins: Core.STD_PLUGINS,
                               seed: bun.seed >>> 0, nHeroes: bun.N });
  w.restore(bun.snap);
  return { h: w.wireHash() >>> 0, tick: w.tick, simMs: w.simMs };
}

test("snapshot on outcome", async () => {
  const ids = ["cid-sso-a", "cid-sso-b", "cid-sso-c"];
  const { a, b, wel, s } = await ownedRoom("SSO", ids.slice(0, 2));
  // everyone leaves at once: the room sleeps on the accepted snap
  a.send({ t: "leave" }); b.send({ t: "leave" });
  await sleep(300);
  const d0 = await debugRoom("SSO");
  assert.ok(d0, "the empty maze was forgotten");
  assert.equal(d0.sleeping, true);
  // the owner comes back: its own seat, from the snap
  const b2 = await client(ids[1]);
  join(b2, "SSO");
  const bun = await waitFor(b2, (m) => m.t === "C");
  assert.ok(bun && !bun.refused, "no bundle: " + JSON.stringify(bun));
  assert.equal(bun.seat, 1, "the owner did not get its seat back");
  assert.equal(bun.C, 6);
  assert.equal(bun.T0, 6);
  assert.equal(bun.fresh, 1);
  assert.equal(bundleWorld(wel, bun).h, s.h, "the bundle is not the snap");
  assert.ok(await waitT(b2, "owned"), "the owner did not hear owned");
  assert.ok(await waitFor(b2, (m) => m.t === "steward" && m.seat === 1), "no steward for the entrant");
  const d1 = await debugRoom("SSO");
  assert.equal(d1.ownerSeat, 1);
  assert.equal(d1.sleeping, false);
  // another identity: the lowest free seat (the owner's is reserved)
  const c = await client(ids[2]);
  join(c, "SSO");
  const bc = await waitFor(c, (m) => m.t === "C");
  assert.ok(bc && !bc.refused, "no bundle for the second entrant: " + JSON.stringify(bc));
  assert.equal(bc.seat, 0);
});

test("empty maze timers frozen", async () => {
  const { a, b, wel, s } = await ownedRoom("SFZ", ["cid-sfz-a", "cid-sfz-b"]);
  a.send({ t: "leave" }); b.send({ t: "leave" });
  await sleep(1500);                         // the empty gap
  const e = await client("cid-sfz-e");
  join(e, "SFZ");
  const bun = await waitFor(e, (m) => m.t === "C");
  assert.ok(bun && !bun.refused, "no bundle: " + JSON.stringify(bun));
  assert.equal(bun.C, 6, "the world moved while empty");
  const bw = bundleWorld(wel, bun);
  assert.equal(bw.h, s.h);
  assert.equal(bw.tick, s.w.tick, "the world tick moved while empty");
  assert.equal(bw.simMs, s.w.simMs, "the sim clock moved while empty");
});

test("XC queued in empty maze applied at re-entry first tick", async () => {
  const ids = ["cid-sxc-a", "cid-sxc-b", "cid-sxc-c"];
  const { a, b } = await ownedRoom("SXC", ids.slice(0, 2));
  a.send({ t: "leave" }); b.send({ t: "leave" });
  await sleep(300);
  // the owner watches the empty maze and commands
  const ow = await client(ids[1]);
  join(ow, "SXC", { watch: true });
  await sleep(100);
  ow.send({ t: "XC", c: { k: "exit" } });
  await sleep(2600);                         // > XC_TTL: frozen while nobody plays
  assert.equal(ow.msgs.some((m) => m.t === "XC" && m.ok === false), false,
               "the XC timed out in the empty maze");
  // an entrant: the queue rides in its wake bundle (carry), it stamps at
  // its first tick; no separate XR follows (it would land behind the
  // entrant's first I frame)
  const c = await client(ids[2]);
  join(c, "SXC");
  const bun = await waitFor(c, (m) => m.t === "C");
  assert.ok(bun && !bun.refused, "no bundle: " + JSON.stringify(bun));
  assert.ok(Array.isArray(bun.carry) && bun.carry.length === 1,
            "the queued XC was not handed to the entrant: " + JSON.stringify(bun.carry));
  const xr = bun.carry[0];
  assert.equal(xr.seat, 1);
  assert.deepEqual(xr.c, { k: "exit" });
  await sleep(200);
  assert.equal(c.msgs.some((m) => m.t === "XR"), false, "the XC was also handed as a separate XR");
  c.send({ t: "X", tick: bun.C, ref: xr.id });
  const x = await waitFor(ow, (m) => m.t === "X" && m.tick === bun.C && m.seat === 1);
  assert.ok(x, "the carried command did not land at the first tick");
  assert.equal((await debugRoom("SXC")).cmds.ticks, 1);
  assert.ok(await waitFor(ow, (m) => m.t === "C" && !m.refused), "the watcher got no bundle at the wake");
});

// Task 9 follow-up (net §6.8: exit cmd -> snap -> leave). The last seat's
// close: its exit command lands at tick T, its snap is the world after T
// (the exit applied), then it leaves. Re-entry from that snap does not
// bring the exited hero back. The entrant is another identity, so it takes
// seat 0 and the exited seat 1 (the owner's, reserved) is not the one that
// revives at the wake.
test("re-entry from the exit snap does not revive the exited hero", async () => {
  const ids = ["cid-sex-a", "cid-sex-b", "cid-sex-e"];
  const { a, b, wel } = await ownedRoom("SEX", ids.slice(0, 2));
  a.send({ t: "leave" });
  assert.ok(await waitFor(b, (m) => m.t === "steward" && m.seat === 1), "b is not the steward");
  const T = 15, exit = { k: "exit" };
  b.send({ t: "X", tick: T, c: exit });
  b.send({ t: "I", tick: T, codes: [0] });
  // b's page: ticks 0..T-1, then at T the exit before the step
  const w = Core.createWorld({ ...(wel.worldOpts || {}), plugins: Core.STD_PLUGINS,
                               seed: wel.seed >>> 0, nHeroes: wel.N });
  w.start();
  for (let t = 0; t < T; t++) w.stepTick([0, 0]);
  assert.equal(w.heroes[1].alive, true, "an exec-1 snap would hold the hero alive");
  assert.equal(w.applyCmd(1, exit), true);
  w.stepTick([0, 0]);
  assert.equal(w.heroes[1].alive, false, "the exit did not take the hero out");
  const h = w.wireHash() >>> 0;
  b.send({ t: "snap", tick: T, h, data: JSON.parse(w.serialize()) });
  await sleep(300);
  assert.deepEqual(refusals(b), [], "the exit snap was refused");
  assert.equal((await debugRoom("SEX")).cmds.baseAt, T + 1);
  b.send({ t: "leave" });
  await sleep(300);
  assert.equal((await debugRoom("SEX")).sleeping, true);
  const e = await client(ids[2]);
  join(e, "SEX");
  const bun = await waitFor(e, (m) => m.t === "C");
  assert.ok(bun && !bun.refused, "no bundle: " + JSON.stringify(bun));
  assert.equal(bun.seat, 0);
  assert.equal(bun.C, T + 1);
  assert.deepEqual(bun.cmds || [], [], "the exit is replayed on top of the snap");
  const back = Core.createWorld({ ...(bun.worldOpts || {}), plugins: Core.STD_PLUGINS,
                                  seed: bun.seed >>> 0, nHeroes: bun.N });
  back.restore(bun.snap);
  assert.equal(back.wireHash() >>> 0, h, "the bundle is not the exit snap");
  assert.equal(back.heroes[1].alive, false, "re-entry revived the exited hero");
});

// ---- fix round 1: the empty-maze XC through the real client path ----
const fakeRender = () => ({ mount() {}, dispose() {}, frame() {} });
const fakeHud = () => ({ update() {}, dispose() {} });
async function until(pred, ms, what) {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error("timeout: " + what);
    await sleep(5);
  }
}
// a real page: createLoop + the relay adapter + replayBundle; records the
// ticks it delivered with their cmds, its carries, its wireHash per tick
// and the bundle it replayed
function realLoop(id, code, opts, Socket = WebSocket) {
  const net = createRelayNet({ url: URL, id, rulesHex: RULES_HEX, WebSocket: Socket, wireMax: 100000 });
  nets.push(net);
  const rec = { net, loop: null, ticks: [], carried: [], hs: new Map(), bundle: null };
  const spy = { ...net, onTick(cb) {
    net.onTick((tick, codes, cmds, stage, needHash) => {
      rec.ticks.push([tick, cmds.map((e) => [e[0], e[1]])]);
      const r = cb(tick, codes, cmds, stage, needHash);
      rec.hs.set(tick, rec.loop.world().wireHash() >>> 0);
      return r;
    });
  }, onCarry(cb) {
    net.onCarry((req) => {
      const t = cb(req);
      if (typeof t === "number") rec.carried.push([req.id, t]);
      return t;
    });
  } };
  const replay = (w, b, ...rest) => { rec.bundle = b; return replayBundle(w, b, ...rest); };
  rec.loop = createLoop({ core: Core, net: spy, render: fakeRender(), hud: fakeHud(),
                          replay, room: { code, opts } });
  return rec;
}

test("XC queued in empty maze: the real client path stamps it at C, the first tick, on every client", async () => {
  const ids = ["cid-sxr-a", "cid-sxr-b", "cid-sxr-e", "cid-sxr-w"];
  const { a, b } = await ownedRoom("SXR", ids.slice(0, 2));
  a.send({ t: "leave" }); b.send({ t: "leave" });
  await sleep(300);
  assert.equal((await debugRoom("SXR")).sleeping, true);
  const C = 6;                               // the snap of tick 5 (ownedRoom)
  // the commander (the owner, seat 1) watches the empty maze and commands
  const ow = await client(ids[1]);
  join(ow, "SXR", { watch: true });
  await sleep(100);
  const cmd = { k: "exit" };
  ow.send({ t: "XC", c: cmd });
  await sleep(300);
  const live = [];
  const iv = setInterval(() => { for (const r of live) r.loop.frame(50); }, 20);
  try {
    const E = realLoop(ids[2], "SXR", {});
    live.push(E);
    const opE = await E.loop.start({ frames: false });
    assert.equal(opE.seat, 0, "the entrant is not on the lowest free seat");
    await until(() => E.ticks.length > 20, 6000, "the entrant runs");
    // the carry went out through onCarry -> stamp at relTop + 1 = C
    assert.equal(E.carried.length, 1, "the queued XC was not carried");
    assert.equal(E.carried[0][1], C, "the carried XC was not stamped at C");
    // the entrant's first delivered tick is C and it carries the command
    assert.equal(E.ticks[0][0], C, "the entrant ran a tick before C");
    assert.deepEqual(E.ticks[0][1], [[1, cmd]], "the command is not in the first tick");
    for (const [t, cs] of E.ticks.slice(1)) assert.deepEqual(cs, [], "a cmd at tick " + t);
    // the commander hears the same tick
    const x = await waitFor(ow, (m) => m.t === "X" && m.seat === 1);
    assert.ok(x, "the commander got no X");
    assert.equal(x.tick, C);
    // a later watcher: its bundle holds the command at C and its world
    // agrees with the entrant's on every common tick
    const W = realLoop(ids[3], "SXR", { watch: true });
    live.push(W);
    const opW = await W.loop.start({ frames: false });
    assert.equal(opW.seat, -1);
    assert.ok(W.bundle, "the watcher replayed no bundle");
    assert.deepEqual((W.bundle.cmds || []).filter((e) => e[0] === C).map((e) => e.slice(0, 3)), [[C, 1, cmd]],
                     "the watcher's bundle does not carry the command at C");
    const t1 = E.ticks[E.ticks.length - 1][0];
    await until(() => W.loop.world().tick > t1 + 10 && E.loop.world().tick > t1 + 10, 6000, "both run on");
    let common = 0;
    for (const [t, h] of W.hs) if (E.hs.has(t)) { assert.equal(E.hs.get(t), h, "wireHash differs at tick " + t); common++; }
    assert.ok(common > 5, "too few common ticks: " + common);
    assert.equal((await debugRoom("SXR")).cmds.ticks, 1);
    for (const r of live) assert.equal(r.net.status().dead, false, r.net.status().msg);
  } finally {
    clearInterval(iv);
    for (const r of live) r.loop.stop();
  }
});

// Fix round 1 (I1, net §6.8): MY MAZE reopens from the close snap, which
// holds the owner's exit (its hero is out). The reopen brings the owner's
// hero in at tick 0 the way the wake brings its entrant in (an "in" seat
// event): on the owner's page (the relay adapter's welcome) and in every
// catch-up (a watcher's bundle), so both run the same world.
test("MY MAZE reopens from the exit snap with the owner's hero in, on the page and in the bundle", async () => {
  const OWN = "cid-smy-o", CQ = { mode: "conquest" };
  const h = await client(OWN);
  h.send({ t: "home" });
  const seed = (await waitT(h, "home")).seed >>> 0;
  // the first visit: the win, then the close snap with the exit applied
  const o = await client(OWN);
  o.send({ t: "create", room: "SMYA", conquest: true, proto: 1, rules: RULES_HEX, worldOpts: CQ });
  assert.ok(await waitT(o, "welcome"));
  o.send({ t: "I", tick: 0, codes: [0] });
  o.send({ t: "O", tick: 0, r: { k: "conquered" }, h: 7 });
  assert.ok(await waitT(o, "owned"));
  const w = Core.createWorld({ ...CQ, owned: true, plugins: Core.STD_PLUGINS, seed, nHeroes: 1 });
  assert.equal(w.mode, "owned");
  assert.equal(w.applyCmd(0, { k: "exit" }), true, "the owned world takes no exit");
  w.stepTick([0]);
  assert.equal(w.heroes[0].alive, false, "the exit snap does not hold the exit");
  o.send({ t: "snap", tick: 0, h: w.wireHash() >>> 0, data: JSON.parse(w.serialize()) });
  await sleep(200);
  assert.deepEqual(refusals(o), [], "the exit snap was refused");
  o.send({ t: "leave" });
  await sleep(100);
  // MY MAZE again: the real page path (createLoop + the relay adapter)
  const live = [];
  const iv = setInterval(() => { for (const r of live) r.loop.frame(50); }, 20);
  try {
    const P = realLoop(OWN, "SMYB", { create: true, mode: "conquest", worldOpts: CQ });
    live.push(P);
    const op = await P.loop.start({ frames: false });
    assert.equal(op.seat, 0);
    assert.ok(op.snap, "the welcome carried no home snap");
    assert.equal(P.loop.restored().ok, true, "the page did not restore the snap: " +
                 JSON.stringify(P.loop.restored()));
    await until(() => P.ticks.length > 20, 6000, "the reopened maze runs");
    assert.equal(P.loop.world().mode, "owned");
    assert.equal(P.loop.world().heroes[0].alive, true, "the owner's hero is still out after the reopen");
    // a watcher (the owner's second tab): the catch-up brings the hero in
    // at tick 0 too, and its world agrees with the page's on common ticks
    const W = realLoop(OWN, "SMYB", { watch: true, mode: "conquest" });
    live.push(W);
    const opW = await W.loop.start({ frames: false });
    assert.equal(opW.seat, -1);
    assert.ok(W.bundle, "the watcher replayed no bundle");
    assert.equal(W.loop.world().heroes[0].alive, true, "the watcher's hero is out");
    const t1 = P.ticks[P.ticks.length - 1][0];
    const nCommon = () => { let n = 0; for (const t of W.hs.keys()) if (P.hs.has(t)) n++; return n; };
    await until(() => W.loop.world().tick > t1 + 10 && nCommon() > 10, 6000, "both run on together");
    let common = 0;
    for (const [t, hs] of W.hs) if (P.hs.has(t)) { assert.equal(hs, P.hs.get(t), "hash at tick " + t); common++; }
    assert.ok(common > 5, "too few common ticks: " + common);
  } finally { clearInterval(iv); }
});

// ---- owner 2027-01-02: "desync" on the way from one maze into another ----
// the wake bundle and the relay's {t:"V"} for the same free seat are two
// messages; here everything after the bundle lands 120 ms later, so the page
// has played the bundle's first tick by then. It must play on.
class SplitSocket extends WebSocket {
  set onmessage(fn) {
    let late = false;
    super.onmessage = (e) => {
      if (late) { setTimeout(() => fn(e), 120); return; }
      late = JSON.parse(String(e.data)).t === "C";
      fn(e);
    };
  }
}
test("entering a sleeping maze survives a gap between its bundle and the free seats", async () => {
  const { a, b } = await ownedRoom("SVG", ["cid-svg-a", "cid-svg-b"]);
  a.send({ t: "leave" }); b.send({ t: "leave" });
  await sleep(300);
  assert.equal((await debugRoom("SVG")).sleeping, true);
  const E = realLoop("cid-svg-e", "SVG", {}, SplitSocket);
  const iv = setInterval(() => E.loop.frame(50), 20);
  try {
    await E.loop.start({ frames: false });
    await until(() => E.ticks.length > 20 || E.net.status().dead, 6000, "the entrant runs");
    assert.equal(E.net.status().dead, false, "the page died: " + E.net.status().msg);
  } finally { clearInterval(iv); }
});
