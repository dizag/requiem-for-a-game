// app-smoke.test.mjs — B0 Task 14: the app loop (src/app/loop.js) runs in
// node with fake render/hud and the bot input adapter; no DOM, no relay.
//  1. solo: the loop replays cl-pac-3's script (start + the golden driver's
//     setWant decisions, recorded from tools/golden/run.cjs) through bot
//     "dir" intents, 50 ms per frame, and its world's tickHash matches the
//     golden file for 1000 ticks; render and hud get one View per frame;
//  2. net: a fake Net delivers ticks through onTick; the loop applies the
//     stage, then cmds (applyCmd, in the given order), then stepTick(codes),
//     and answers needHash with the world's wireHash (net §6.3; bombs spec
//     Ruling 1: STD carries the bombs layer, so it is not tickHash in classic);
//  3. solo turns: one tap queues code 1/2, a double tap within 350 sim ms
//     replaces the queue with 3 (pac-io.js tapTurn);
//  4. no "waiting" / "take a seat" wording anywhere in src/app.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createLoop, defendPick, exitPick } from "../src/app/loop.js";
import { createBot } from "../src/adapters/input-bot/bot.js";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const Core = await import("./fixtures/core.mjs");
const { scenarios } = require(path.join(ROOT, "tools/golden/scenarios.cjs"));
const { runScenario } = require(path.join(ROOT, "tools/golden/run.cjs"));

function fakeRender() {
  const r = { frames: 0, last: null };
  return { r, mount() {}, dispose() {}, frame(v) { r.frames++; r.last = v; } };
}
function fakeHud() {
  const h = { n: 0, last: null };
  return { h, update(v, info) { h.n++; h.last = { v, info }; }, dispose() {} };
}

// bombs (2026-11-18): cl-pac-1 -> cl-pac-3. The bomb box's draws at attempt
// tick 0 (Ruling 5) shift the ghosts' wander values; cl-pac-1's hero is now
// caught by a ghost at tick 716 (by.ghost, no bomb dropped), the world is
// over and the tick stops before 1000. cl-pac-3 (same map, solo) stays in
// play for all 3000 recorded ticks, so the 1000-frame replay still holds.
test("solo loop with bot input reproduces cl-pac-3's golden hashes for 1000 ticks", () => {
  const sc = scenarios.find((s) => s.id === "cl-pac-3");
  // golden/cl-pac-3.json is the new core's recording (state machine Task 18)
  const gold = JSON.parse(fs.readFileSync(path.join(ROOT, "golden", "cl-pac-3.json"), "utf8"));
  // record the golden driver's decisions: tick -> [[hero, dir], ...]
  const wants = new Map();
  const spy = { ...Core, createWorld(o) {
    const w = Core.createWorld(o), set = w.setWant;
    w.setWant = (i, d) => {
      if (!wants.has(w.tick)) wants.set(w.tick, []);
      wants.get(w.tick).push([i, d]);
      set(i, d);
    };
    return w;
  } };
  runScenario(spy, sc);
  assert.ok(wants.size > 500, "the driver steered (" + wants.size + " ticks)");

  // the bot replays them: poll(w, seat) runs before each loop tick
  const bot = createBot({ policy(w, seat) {
    return (wants.get(w.tick) || []).filter((e) => e[0] === seat).map((e) => ({ k: "dir", d: e[1] }));
  } });
  const render = fakeRender(), hud = fakeHud();
  const loop = createLoop({ core: Core, net: null, render, hud, inputs: [bot], seed: sc.opts.seed });
  assert.equal(loop.seat(), 0);
  assert.equal(loop.world().state, "ready");
  bot.emit({ k: "start" });                       // the script's t:0 start
  assert.equal(loop.world().state, "play");
  const hashes = [];
  for (let t = 0; t < 1000; t++) {
    loop.frame(50);
    assert.equal(loop.world().tick, t + 1, "one tick per 50 ms frame");
    hashes.push(loop.world().tickHash());
  }
  assert.deepEqual(hashes, gold.hashes.slice(0, 1000));
  assert.equal(render.r.frames, 1000);
  assert.equal(render.r.last.tick, 1000);
  assert.equal(render.r.last.net, null, "solo: no net in the View");
  assert.equal(hud.h.n, 1000);
  assert.equal(hud.h.last.v.tick, 1000);
});

test("net loop: onTick applies stage, then cmds in order, then stepTick; answers needHash", async () => {
  const calls = [];
  let tickCb = null;
  const fakeNet = {
    onTick(cb) { tickCb = cb; }, onResume() {},
    open: async () => ({ seat: 1, N: 2, seed: 9 }),
    advance(ms) { calls.push(["advance", ms]); return 0; },
    pump() { return 0; }, startNow() {}, sendCode() { return true; },
    sendCmd() { return false; }, sendOutcome() { return false; }, sendCmdAs() { return false; }, onCarry() {},
    status: () => ({ msg: "PLAYING", dead: false, watch: false, owned: false, seat: 1 }),
    close: async () => {},
  };
  const loop = createLoop({ core: Core, net: fakeNet, render: fakeRender(), hud: fakeHud(),
                            inputs: [], room: { code: "T@2", opts: { create: true } } });
  await loop.start({ frames: false });
  const w = loop.world();
  assert.equal(loop.seat(), 1);
  assert.equal(w.nHeroes, 2);
  assert.equal(w.state, "play", "a welcome starts the world (old netInit)");
  // instrument the world: record the order of what the loop does
  const ap = w.applyCmd, st = w.stepTick;
  w.applyCmd = (s, c) => { calls.push(["cmd", s, c.n, w.heroes[0].alive]); return ap(s, c); };
  w.stepTick = (f) => { calls.push(["step", f.slice()]); return st(f); };
  const h = tickCb(0, [0, 2], [[0, { k: "x", n: 1 }], [1, { k: "x", n: 2 }]], [[0, "out"]], true);
  assert.deepEqual(calls, [["cmd", 0, 1, false], ["cmd", 1, 2, false], ["step", [0, 2]]]);
  // bombs spec Ruling 1: STD carries the bombs layer, so the loop's
  // w.wireHash() (net §6.3) is no longer tickHash in classic
  assert.equal(h, w.wireHash(), "needHash -> the world's wireHash after the step");
  assert.equal(w.tick, 1);
  assert.equal(w.heroes[0].alive, false, "stage [0,\"out\"] took hero 0 off the scene");
  assert.equal(tickCb(1, [0, 0], [], [[0, "in"]], false), undefined);
  assert.equal(w.heroes[0].alive, true, "stage [0,\"in\"] brought it back");
  loop.frame(50);
  assert.deepEqual(calls.at(-1), ["advance", 50], "the frame drives net.advance");
  loop.stop();
});

test("solo turns: tap queues 1/2, a double tap within 350 sim ms replaces the queue with 3", () => {
  const bot = createBot({});
  const loop = createLoop({ core: Core, net: null, render: fakeRender(), hud: fakeHud(),
                            inputs: [bot], seed: 3 });
  bot.emit({ k: "start" });
  const w = loop.world(), seen = [];
  const st = w.stepTick;
  w.stepTick = (f) => { seen.push(f[0]); return st(f); };
  bot.emit({ k: "turn", s: -1 });
  bot.emit({ k: "turn", s: 1 });
  loop.frame(50); loop.frame(50); loop.frame(50);
  assert.deepEqual(seen, [1, 2, 0]);
  seen.length = 0;
  bot.emit({ k: "turn", s: 1 });
  bot.emit({ k: "turn", s: 1 });          // same sim time: a double tap
  loop.frame(50); loop.frame(50);
  assert.deepEqual(seen, [3, 0]);
});

test("src/app has no 'waiting' or 'take a seat' wording", () => {
  const dir = path.join(ROOT, "src/app");
  const files = fs.readdirSync(dir, { recursive: true }).filter((f) => /\.(js|html|css)$/.test(f));
  assert.ok(files.length >= 4, "src/app holds main, loop, lobby, shell");
  for (const f of files) {
    const txt = fs.readFileSync(path.join(dir, f), "utf8");
    assert.doesNotMatch(txt, /waiting|take a seat/i, f);
  }
});

// ---- T14 fix round 1 ----
import { rowActions } from "../src/app/lobby.js";

test("lobby rows: JOIN/WATCH per the old rules (WATCH only live; live JOIN only with a hole)", () => {
  const L = "тече", O = "чака";
  assert.deepEqual(rowActions({ state: O, players: 1, N: 4 }),
                   { word: "open", join: true, watch: false, stalled: false, full: false });
  assert.deepEqual(rowActions({ state: O, players: 4, N: 4 }),
                   { word: "open", join: false, watch: false, stalled: false, full: true });
  assert.deepEqual(rowActions({ state: L, players: 2, N: 4 }),
                   { word: "live", join: false, watch: true, stalled: false, full: false },
                   "live with free seats but no hole: a join would answer full");
  assert.deepEqual(rowActions({ state: L, players: 3, N: 4, holes: [1] }),
                   { word: "live", join: true, watch: true, stalled: false, full: false });
  assert.deepEqual(rowActions({ state: L, players: 1, N: 2, join: false }),
                   { word: "live", join: false, watch: false, stalled: true, full: false });
});

test("net open(): the world is built from the welcome's rules, not the requested ones", async () => {
  const made = [];
  const fakeNet = {
    onTick() {}, onResume() {},
    open: async () => ({ seat: 0, N: 1, seed: 9, mode: "conquest", worldOpts: { mode: "conquest", coolTicks: 20 } }),
    advance() { return 0; }, startNow() {}, sendCode() { return true; },
    sendCmd() { return false; }, sendOutcome() { return false; }, sendCmdAs() { return false; }, onCarry() {}, setHidden() {},
    status: () => ({ msg: "", dead: false, watch: false, owned: false, seat: 0 }),
    close: async () => {},
  };
  const loop = createLoop({ core: Core, net: fakeNet, render: fakeRender(), hud: fakeHud(),
    room: { code: "MAZE-X", opts: { create: true, worldOpts: { mode: "conquest", coolTicks: 5 } } },
    makeWorld: (seed, n, r) => { made.push([seed, n, r]); return Core.createWorld({ seed, ...(r.mode ? { mode: r.mode } : {}), ...(r.coolTicks ? { coolTicks: r.coolTicks } : {}) }); } });
  await loop.start({ frames: false });
  assert.deepEqual(made.at(-1), [9, 1, { mode: "conquest", coolTicks: 20 }]);
  assert.ok(loop.world().cq, "a conquest world");
  loop.stop();
});

// ---- Siege Task 19: the page side of the siege (DOM-less parts) ----
import { ownedRow } from "../src/app/lobby.js";
import { siegeBar, siegeRole } from "../src/adapters/hud-dom/hud.js";
import { createRelayNet, openPresence } from "../src/adapters/net-relay/relay-net.js";
import { otherWin, ownerFell } from "../src/app/loop.js";
import { setLang } from "../src/lang/index.js";

test("lobby: an owned row — ATTACK on someone else's, ENTER/WATCH on mine (MY MAZE code -> maze)", () => {
  setLang("en");
  const r = { code: "MAZE-AAAA0001", kind: "owned", owner: "bob", attackers: 2 };
  assert.deepEqual(ownedRow(r, new Set(), "MAZE-HOME0001"), {
    label: "MAZE-AAAA0001 · bob", info: "UNDER ATTACK (2)",
    acts: [{ x: "join", text: "ATTACK", alt: false }] });
  assert.deepEqual(ownedRow({ ...r, attackers: 0 }, new Set(), "").info, "CONQUERED");
  // mine, not my MY MAZE code (a maze I took): ENTER is a plain join
  assert.deepEqual(ownedRow(r, new Set([r.code]), "MAZE-HOME0001").acts, [
    { x: "join", text: "ENTER", alt: false }, { x: "watch", text: "WATCH", alt: true }]);
  // mine and my MY MAZE code: ENTER is MY MAZE
  const h = { code: "MAZE-HOME0001", kind: "owned", owner: "me", attackers: 1 };
  assert.deepEqual(ownedRow(h, new Set([h.code]), h.code).acts, [
    { x: "maze", text: "ENTER", alt: false }, { x: "watch", text: "WATCH", alt: true }]);
  setLang("bg");
  try { assert.equal(ownedRow(r, new Set(), "").acts[0].text, "АТАКУВАЙ"); }
  finally { setLang("en"); }
});

function siegeView(me, alive){
  return { me, mode: "owned", conquest: { ownerSeat: 0 },
           heroes: alive.map((a) => ({ alive: a })) };
}
test("top bar: attacker DOTS n/need · TOWERS k/4; owner ATTACKERS n + the tower holders", () => {
  setLang("en");
  const s = { flags: [0, 2, 2, -1], eaten: [0, 0, 5, 0, 0, 0, 0, 0], need: 9 };
  const v = siegeView(2, [true, false, true, false, false, true, false, false]);
  assert.equal(siegeBar(v, s, "attacker"), "DOTS 5/9 · TOWERS 2/4");
  assert.equal(siegeBar({ ...v, me: 0 }, s, "owner"), "ATTACKERS 2 · FLAGS YOU P3 P3 —");
  assert.equal(siegeBar(v, s, "watch"), "ATTACKERS 2 · FLAGS P1 P3 P3 —");
  assert.equal(siegeBar(v, null, "attacker"), "", "no siege layer: no bar");
  assert.equal(siegeBar({ ...v, mode: "conquest" }, s, "attacker"), "", "not owned: no bar");
  // the role: a commander (watching) or my seat = ownerSeat is the owner
  assert.equal(siegeRole(v, { commander: true }), "owner");
  assert.equal(siegeRole({ ...v, me: 0 }, { cmd: true }), "owner");
  assert.equal(siegeRole(v, { cmd: true }), "attacker");
  assert.equal(siegeRole(v, { cmd: false }), "watch");
  setLang("bg");
  try { assert.equal(siegeBar(v, s, "attacker"), "ТОЧКИ 5/9 · КУЛИ 2/4"); }
  finally { setLang("en"); }
});

function sigNet(opened, st){
  const N = { adv: 0, outs: [] };
  N.net = {
    onTick() {}, onResume() {}, open: async () => opened,
    advance() { N.adv++; return 0; }, pump() { return 0; }, startNow() {}, sendCode() { return true; },
    sendCmd() { return true; }, sendOutcome(t, e) { N.outs.push(e); return true; },
    sendCmdAs() { return false; }, onCarry() {}, setHidden() {},
    status: () => ({ msg: "", dead: false, watch: false, owned: false, seat: opened.seat, exec: 0,
                     steward: 0, stewardLive: 2, ...(st || {}) }),
    close: async () => {},
  };
  return N;
}

test("no-snap MY MAZE: the welcome's owned:true builds the 8-hero owned world", async () => {
  const seed = 4242;
  const wo = { mode: "conquest", owned: true, ghosts: 4 };
  const N = sigNet({ seat: 0, N: 8, seed, mode: "conquest", worldOpts: wo });
  const loop = createLoop({ core: Core, net: N.net, render: fakeRender(), hud: fakeHud(),
                            room: { code: "MAZE-X", opts: { create: true, mode: "conquest" } } });
  await loop.start({ frames: false });
  const w = loop.world();
  assert.equal(w.mode, "owned");
  assert.equal(w.nHeroes, 8);
  const ref = Core.createWorld({ ...wo, seed, nHeroes: 8 });
  ref.start();
  assert.equal(w.wireHash(), ref.wireHash(), "the same world the relay builds");
  loop.stop();
});

function wonAt(w){
  w.dots.clear();
  for (const t of w.layerState.towers.list){ w.energ.delete(t.key); t.taken = true; }
  for (let i = 0; i < 5 && w.state === "play"; i++) w.stepTick(new Array(w.nHeroes).fill(0));
  assert.equal(w.state, "win");
}

test("someone else's win: an attacker keeps pumping, sends no conquered, no end", async () => {
  let t = 0, ends = 0;
  const N = sigNet({ seat: 3, N: 8, seed: 77, mode: "conquest", worldOpts: { mode: "conquest" } });
  const hud = fakeHud();
  const loop = createLoop({ core: Core, net: N.net, render: fakeRender(), hud, now: () => t,
                            room: { code: "MAZE-Y", opts: {} }, hooks: { onEnd(){ ends++; } } });
  await loop.start({ frames: false });
  const w = loop.world();
  wonAt(w);
  assert.equal(w.ownerSeat, 0);
  assert.equal(otherWin(w, 3), true);
  assert.equal(otherWin(w, 0), false, "my own win is not someone else's");
  const a0 = N.adv;
  for (let i = 0; i < 80; i++){ t += 50; loop.frame(50); }
  assert.ok(N.adv > a0, "the attacker pumps the win world (the owner's own needs its codes)");
  assert.equal(ends, 0, "someone else's win is not my end");
  assert.ok(!N.outs.some((e) => e.k === "conquered"), "no conquered O from a non-owner seat");
  loop.stop();
});

test("ownerFell: the owner's seat dead in its owned world -> commander mode", () => {
  const w = Core.createWorld({ seed: 5, mode: "conquest", owned: true, ghosts: 4, nHeroes: 8 });
  w.start();
  assert.equal(ownerFell(w, 0), false, "alive");
  w.heroes[0].alive = false;
  assert.equal(ownerFell(w, 0), true);
  assert.equal(ownerFell(w, 3), false, "an attacker is not the owner");
  const c = Core.createWorld({ seed: 5, mode: "conquest" });
  c.start(); c.heroes[0].alive = false;
  assert.equal(ownerFell(c, 0), false, "not an owned world");
});

/* Final review T21: the two app routes into an owned maze that no gate
   walks. DEFEND on an alert for a maze that is not my MY MAZE code joins
   it with mode conquest (a classic join dies on DIFFERENT RULES); my own
   code opens MY MAZE. The owner who fell in its maze leaves on EXIT as
   the commander (a watcher of that code, mode conquest); anyone else, a
   solo loop, or a page with no code goes back to the list (null). */
test("defendPick: my code -> MY MAZE; another owned maze -> join with mode conquest", () => {
  assert.deepEqual(defendPick("MAZE-AAAA", "MAZE-AAAA"), { kind: "maze" });
  assert.deepEqual(defendPick("MAZE-BBBB", "MAZE-AAAA"), { kind: "join", code: "MAZE-BBBB", mode: "conquest" });
  assert.deepEqual(defendPick("MAZE-BBBB", null), { kind: "join", code: "MAZE-BBBB", mode: "conquest" });
});

test("exitPick: the owner fell in its owned maze -> watch it as commander; else the list", () => {
  const w = Core.createWorld({ seed: 5, mode: "conquest", owned: true, ghosts: 4, nHeroes: 8 });
  w.start();
  const net = {};
  assert.equal(exitPick(net, w, 0, "MAZE-AAAA"), null, "the owner is alive");
  w.heroes[0].alive = false;
  assert.deepEqual(exitPick(net, w, 0, "MAZE-AAAA"), { kind: "watch", code: "MAZE-AAAA", mode: "conquest" });
  assert.equal(exitPick(net, w, 3, "MAZE-AAAA"), null, "an attacker goes to the list");
  assert.equal(exitPick(null, w, 0, "MAZE-AAAA"), null, "a solo loop goes to the list");
  assert.equal(exitPick(net, w, 0, ""), null, "no room code");
  assert.equal(exitPick(net, null, 0, "MAZE-AAAA"), null, "no world");
});

test("commander: a watcher of my maze gets cmd + commander and the siege bar data", async () => {
  const N = sigNet({ seat: -1, N: 8, seed: 9, mode: "conquest",
                     worldOpts: { mode: "conquest", owned: true, ghosts: 4 } }, { watch: true });
  const hud = fakeHud();
  const loop = createLoop({ core: Core, net: N.net, render: fakeRender(), hud,
                            room: { code: "MAZE-Z", opts: { watch: true } },
                            hooks: { commander: () => true } });
  await loop.start({ frames: false });
  loop.frame(50);
  const info = hud.h.last.info;
  assert.equal(info.commander, true);
  assert.equal(info.cmd, true);
  assert.deepEqual(Object.keys(info.siege).sort(), ["eaten", "flags", "need"]);
  assert.equal(info.siege.flags.length, 4);
  loop.stop();
});

// a fake socket: open by hand, messages by hand
function fakeWS(){
  const F = { all: [] };
  F.WS = class { constructor(url){ this.url = url; this.readyState = 0; this.sent = []; F.all.push(this); }
                 send(d){ this.sent.push(JSON.parse(d)); } close(){ this.readyState = 3; if (this.onclose) this.onclose(); } };
  F.up = (ws) => { ws.readyState = 1; ws.onopen && ws.onopen(); };
  F.rx = (ws, m) => ws.onmessage({ data: JSON.stringify(m) });
  return F;
}

test("relay-net: owned with another code is not this room's; alert/lost/owned reach onSignal; home.code kept", () => {
  const F = fakeWS(), sig = [];
  const net = createRelayNet({ url: "ws://x/room", id: "cid-1", rulesHex: "00000000", WebSocket: F.WS,
                               onSignal: (m) => sig.push(m) });
  net.open("MAZE-A", { mode: "conquest" }).catch(() => {});
  const ws = F.all[0];
  F.up(ws);
  F.rx(ws, { t: "home", seed: 3, code: "MAZE-N" });
  assert.equal(net.status().home.code, "MAZE-N");
  F.rx(ws, { t: "owned", tick: 9, code: "MAZE-B" });
  assert.equal(net.status().owned, false, "another maze's owned does not make this room mine");
  F.rx(ws, { t: "owned", tick: 9 });
  assert.equal(net.status().owned, true, "the win's owned (no code) is this room's");
  F.rx(ws, { t: "owned", tick: 9, code: "MAZE-A" });
  F.rx(ws, { t: "alert", code: "MAZE-A", n: 2 });
  F.rx(ws, { t: "lost", code: "MAZE-A" });
  assert.deepEqual(sig.map((m) => m.t + ":" + m.code), [
    "home:MAZE-N", "owned:MAZE-B", "owned:MAZE-A", "owned:MAZE-A", "alert:MAZE-A", "lost:MAZE-A"]);
  assert.equal(sig[4].n, 2);
});

test("openPresence: a lobby socket says home with my id and passes the siege signals on", () => {
  const F = fakeWS(), sig = [];
  const p = openPresence({ url: "ws://x/room", id: "cid-2", WebSocket: F.WS, onMsg: (m) => sig.push(m),
                           retryMs: 0 });
  const ws = F.all[0];
  F.up(ws);
  assert.deepEqual(ws.sent, [{ t: "home", id: "cid-2" }]);
  F.rx(ws, { t: "alert", code: "MAZE-A", n: 1 });
  F.rx(ws, { t: "X", tick: 1 });
  F.rx(ws, { t: "home", seed: 1, code: "MAZE-Q" });
  assert.deepEqual(sig.map((m) => m.t), ["alert", "home"]);
  // world-map (R14, final review): the transit family, transitOff too
  for (const t of ["transit", "transitEnd", "transitOff"]) F.rx(ws, { t, code: "MAZE-A", seat: 1 });
  assert.deepEqual(sig.map((m) => m.t), ["alert", "home", "transit", "transitEnd", "transitOff"]);
  p.home();
  assert.deepEqual(ws.sent.at(-1), { t: "home", id: "cid-2" });
  p.close();
  assert.equal(F.all.length, 1, "a close by me does not reconnect");
});
