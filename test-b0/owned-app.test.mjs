// owned-app.test.mjs — B0 Task 16, the app side of the owned maze (no DOM,
// no relay): the loop and the command panel's pure helpers.
//  1. solo: a won conquest world takes the {k:"own"} command intent (the
//     COMMAND button) although the round no longer steps -> mode owned;
//  2. net: the welcome's snap is restored, its wireHash (net §6.3) compared with
//     snap.hash, then rebased; restored() reports what came back; the
//     steward sends a snap every 600 net ticks and once more on saveOwned()
//     (Task 9: {t:"snap"} replaced ownedSnap; the close snap holds the exit);
//  3. net: a snap whose hash does not fit -> a clean owned world with the
//     Bulgarian message;
//  4. net: the {k:"own"} intent on a won conquest is sent through sendCmd and
//     the loop keeps pumping until its tick runs;
// (The panel's order tests went with the old kinds and modifier switches in
// ghost-command Task 5; the panel's rules are in command-group.test.mjs.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createLoop } from "../src/app/loop.js";
import { buildView } from "../src/core/view.js";
import { createBot } from "../src/adapters/input-bot/bot.js";
import { replayBundle } from "../src/adapters/net-relay/catchup-replay.js";

const Core = (await import("./fixtures/core.mjs")).onMap("weave"); // size matters: the 50x70 map
// maps are data: an owned world on a map starts 1 ghost (the generated
// mazes started 2), so the worlds that use two ghosts pass ghosts: 2
const MISMATCH = "owned.snapMismatch";

const fakeRender = () => ({ mount() {}, dispose() {}, frame() {} });
const fakeHud = () => ({ update() {}, dispose() {} });

function win(w){
  w.dots.clear();
  for (const t of w.layerState.towers.list){ w.energ.delete(t.key); t.taken = true; }
}
function wonWorld(seed){
  const w = Core.createWorld({ seed, mode: "conquest" });
  w.start();
  win(w);
  for (let i = 0; i < 5 && w.state === "play"; i++) w.stepTick([0]);
  assert.equal(w.state, "win");
  assert.equal(w.conquered, true);
  return w;
}

// Task 9: the relay names the steward ({t:"steward", seat, live}); steward
// = -1 makes this session not the steward. A stamped cmd runs at its tick
// (N.at), as the adapter's pending X do; pump runs ready ticks (one seat:
// every tick is ready).
function fakeNet(opened, steward){
  const st = steward === undefined ? 0 : steward;
  const N = { cb: null, snaps: [], cmds: [], exec: 0, at: new Map() };
  N.net = {
    onTick(f){ N.cb = f; }, onResume() {},
    open: async () => opened,
    advance(){ return 0; }, startNow() {}, sendCode(){ return true; },
    sendCmd(c){ N.cmds.push(c); const t = N.exec + 3; N.at.set(t, [[0, c]]); return t; },
    sendOutcome(){ return true; }, sendCmdAs(){ return false; }, onCarry() {}, setHidden() {},
    sendSnap(s){ N.snaps.push(s); return true; },
    pump(n){ let k = 0; while (k < (n == null ? 8 : n)) { N.tick(); k++; } return k; },
    status: () => ({ msg: "", dead: false, watch: false, owned: true, seat: 0, exec: N.exec,
                     steward: st, stewardLive: 1 }),
    close: async () => {},
  };
  // deliver one tick as the adapter does
  N.tick = (cmds) => {
    const T = N.exec;
    const r = N.cb(T, [0], cmds || N.at.get(T) || [], [], false);
    N.exec++;
    return r;
  };
  return N;
}

function ownedSnap(seed){
  const w = wonWorld(seed);
  assert.equal(w.applyCmd(0, { k: "own" }), true);
  assert.equal(w.applyCmd(0, { k: "tpl", ghost: 0, kind: "ghost.patrol",
    center: [[...w.reach][0] % w.COLS, Math.floor([...w.reach][0] / w.COLS)],   // owner 2026-12-08: round patrol
    onDetect: "passive", range: 3 }), true);
  for (let i = 0; i < 40; i++) w.stepTick([0]);
  return { w, snap: { tick: w.tick, hash: w.wireHash() >>> 0, data: JSON.parse(w.serialize()) } };
}

test("solo: a won conquest takes the own command intent (COMMAND) -> owned", () => {
  const bot = createBot({});
  const w0 = wonWorld(5);
  const loop = createLoop({ core: Core, net: null, render: fakeRender(), hud: fakeHud(),
    inputs: [bot], seed: 5, makeWorld: () => w0 });
  bot.emit({ k: "cmd", c: { k: "own" } });
  loop.frame(60);
  assert.equal(loop.world().mode, "owned");
  assert.equal(loop.world().state, "play");
});

test("net: the welcome's snap is restored, checked, rebased; a snap every 600 ticks and on save", async () => {
  const { w: src, snap } = ownedSnap(7);
  const N = fakeNet({ seat: 0, N: 1, seed: 7, mode: "conquest", worldOpts: { mode: "conquest" }, snap });
  const loop = createLoop({ core: Core, net: N.net, render: fakeRender(), hud: fakeHud(),
    room: { code: "MAZE-X", opts: { create: true, mode: "conquest" } } });
  await loop.start({ frames: false });
  const w = loop.world();
  const r = loop.restored();
  assert.equal(r.ok, true);
  assert.equal(r.hash, snap.hash);
  assert.equal(r.tick, 0);
  assert.equal(r.dots, src.dots.size);
  assert.equal(r.tpl0, JSON.stringify(src.tpl[0]));
  assert.equal(w.mode, "owned");
  assert.equal(w.tick, 0, "rebased");
  assert.notEqual(w.msg, MISMATCH);
  for (let i = 0; i < 599; i++) N.tick();
  assert.equal(N.snaps.length, 0);
  N.tick();
  assert.equal(N.snaps.length, 1, "one snap at 600 owned ticks");
  const s = N.snaps[0];
  assert.equal(s.tick, w.tick - 1);        // Task 9: the net tick (the world after it)
  assert.equal(s.h, w.wireHash() >>> 0);
  assert.equal(typeof s.data, "object");
  assert.ok(JSON.stringify(s.data).length <= 65536);
  for (let i = 0; i < 600; i++) N.tick();
  assert.equal(N.snaps.length, 2);
  assert.ok(loop.saveOwned());
  assert.equal(N.snaps.length, 3, "a snap on close");
  assert.equal(loop.snaps().sent, 3);
  assert.equal(loop.snaps().last.hash, N.snaps[2].h);
  // Task 9 follow-up (net §6.8: exit cmd -> snap -> leave): the close snap
  // is taken at the exit's tick and holds it
  assert.deepEqual(N.cmds, [{ k: "exit" }]);
  assert.equal(N.snaps[2].tick, 1200 + 3, "the close snap is not at the exit's tick");
  const back = Core.createWorld({ seed: 7, mode: "conquest" });
  back.restore(N.snaps[2].data);
  assert.equal(back.wireHash() >>> 0, N.snaps[2].h);
  assert.equal(back.heroes[0].alive, false, "the exit snap restores the exited hero alive");
  loop.stop();
});

// owner 2026-12-06: no button — a frame sees my win and queues own, the next runs it
test("solo: a won conquest becomes the owned maze by itself and play goes on", () => {
  const w0 = wonWorld(6);
  let said = 0;
  const loop = createLoop({ core: Core, net: null, render: fakeRender(), hud: fakeHud(),
    hooks: { onConquered: () => { said++; } }, inputs: [], seed: 6, makeWorld: () => w0 });
  loop.frame(60);
  assert.equal(loop.world().state, "win", "the frame that sees the win");
  loop.frame(60);
  assert.equal(loop.world().mode, "owned");
  assert.equal(loop.world().state, "play");
  const t0 = loop.world().tick;
  loop.frame(200);
  assert.ok(loop.world().tick > t0, "the world steps on");
  assert.equal(said, 1);
});

test("net: a snap that does not fit -> a clean owned maze and the mismatch message key", async () => {
  const { snap } = ownedSnap(8);
  const bad = { ...snap, hash: (snap.hash + 1) >>> 0 };
  const N = fakeNet({ seat: 0, N: 1, seed: 8, mode: "conquest", worldOpts: { mode: "conquest" }, snap: bad });
  const loop = createLoop({ core: Core, net: N.net, render: fakeRender(), hud: fakeHud(),
    room: { code: "MAZE-X", opts: { create: true, mode: "conquest" } } });
  await loop.start({ frames: false });
  const w = loop.world();
  assert.equal(loop.restored().ok, false);
  assert.equal(w.mode, "owned");
  assert.equal(w.state, "play");
  assert.equal(w.msg, MISMATCH);
  assert.ok(w.tpl.every((t) => t === null), "no templates: clean");
  // fix round 1: the clean maze replaces the bad snap on the relay at once
  // (Task 9: at the first tick, when the steward is known)
  N.tick();
  assert.equal(N.snaps.length, 1, "one snap right after the mismatch");
  assert.equal(N.snaps[0].h, w.wireHash() >>> 0);
  assert.equal(N.snaps[0].tick, w.tick - 1);
  loop.stop();
});

// owner 2026-12-06: a conquest win does not wait for COMMAND — the loop
// sends own itself (loop-win.js), once, and tells the page once
test("net: my conquest win sends own by itself; the loop pumps until its tick", async () => {
  const N = fakeNet({ seat: 0, N: 1, seed: 9, mode: "conquest", worldOpts: { mode: "conquest" } });
  let adv = 0;
  N.net.advance = () => { adv++; return 0; };
  const bot = createBot({});
  let said = 0, ended = 0;
  const loop = createLoop({ core: Core, net: N.net, render: fakeRender(), hud: fakeHud(),
    hooks: { onConquered: () => { said++; }, onEnd: () => { ended++; } },
    inputs: [bot], room: { code: "MAZE-X", opts: { create: true, mode: "conquest" } } });
  await loop.start({ frames: false });
  win(loop.world());
  N.tick();
  assert.equal(loop.world().state, "win");
  assert.deepEqual(N.cmds, [], "nothing before the frame that sees the win");
  loop.frame(50); assert.equal(adv, 0, "a won world does not pump");
  assert.deepEqual(N.cmds, [{ k: "own" }], "no button: the loop sent own");
  assert.equal(said, 1, "the page hears the win once");
  loop.frame(50); assert.equal(adv, 1, "pumps while the own tick is ahead");
  assert.equal(N.cmds.length, 1, "one own while its tick is ahead");
  // COMMAND pressed in that gap is harmless: the core takes the first own
  bot.emit({ k: "cmd", c: { k: "own" } });
  N.tick(); N.tick();
  N.tick([[0, { k: "own" }], [0, { k: "own" }]]);
  assert.equal(loop.world().mode, "owned");
  assert.equal(loop.world().state, "play", "the game goes on");
  loop.frame(50); loop.frame(50);
  assert.equal(N.cmds.length, 2, "no own once the maze is owned");
  assert.equal(said, 1);
  assert.equal(ended, 0, "no end menu on my win");
  loop.stop();
});

// the ghost-mods View entry (the plan reads it): there only while the panel
// is open and only with a modifier
test("view: plugins['ghost-mods'] lists the modifiers while the panel is open", () => {
  const w = Core.createWorld({ seed: 3, mode: "conquest", owned: true, ghosts: 2 });
  const own = w.ownerSeat;
  assert.ok(buildView(w, 0).ghosts.length >= 2);
  assert.equal(w.applyCmd(own, { k: "tpl", ghost: 0, kind: "ghost.hunt" }), true);
  assert.equal(w.applyCmd(own, { k: "mod", ghost: 0, mod: "stealth" }), true);
  assert.equal(w.applyCmd(own, { k: "tpl", ghost: 1, kind: "ghost.hunt" }), true);
  assert.equal(w.applyCmd(own, { k: "mod", ghost: 1, mod: "rush" }), true);
  const v = buildView(w, own, { panelOpen: true });
  assert.deepEqual(v.plugins["ghost-mods"],
                   { ghosts: [{ ghost: 0, ci: 0, mod: "stealth" }, { ghost: 1, ci: 1, mod: "rush" }] });
  assert.equal(buildView(w, own, {}).plugins["ghost-mods"], undefined);
  const bare = Core.createWorld({ seed: 3, mode: "conquest", owned: true, ghosts: 2 });
  assert.equal(buildView(bare, bare.ownerSeat, { panelOpen: true }).plugins["ghost-mods"], undefined);
});

// final fix 1: a tab close / reload / navigation (pagehide) sends the owned
// maze's last snapshot once, on the open socket; a session that is not an
// owned maze sends nothing
test("pagehide: one snap from the steward, none otherwise", async () => {
  const { bindPageClose } = await import("../src/app/page-close.js");
  const { snap } = ownedSnap(11);
  const N = fakeNet({ seat: 0, N: 1, seed: 11, mode: "conquest", worldOpts: { mode: "conquest" }, snap });
  const loop = createLoop({ core: Core, net: N.net, render: fakeRender(), hud: fakeHud(),
    room: { code: "MAZE-X", opts: { create: true, mode: "conquest" } } });
  await loop.start({ frames: false });
  assert.equal(loop.world().mode, "owned");
  for (let i = 0; i < 10; i++) N.tick();
  assert.equal(N.snaps.length, 0);
  let cur = { loop, net: N.net };
  const saved = [];
  const page = new EventTarget();
  const off = bindPageClose(page, () => cur, (c) => saved.push(c));
  page.dispatchEvent(new Event("pagehide"));
  assert.equal(N.snaps.length, 1, "exactly one snap on pagehide");
  assert.equal(N.snaps[0].tick, loop.world().tick - 1);
  assert.equal(N.snaps[0].h, loop.world().wireHash() >>> 0);
  assert.equal(saved.length, 1);
  loop.stop();

  // not the steward: sends nothing (Task 9: the steward snaps, not the owner)
  const M = fakeNet({ seat: 0, N: 1, seed: 12, mode: "conquest", worldOpts: { mode: "conquest" } }, -1);
  const l2 = createLoop({ core: Core, net: M.net, render: fakeRender(), hud: fakeHud(),
    room: { code: "ROOM-Y", opts: { create: true, mode: "conquest" } } });
  await l2.start({ frames: false });
  M.tick();
  cur = { loop: l2, net: M.net };
  page.dispatchEvent(new Event("pagehide"));
  assert.equal(M.snaps.length, 0, "no snap when not the steward");
  cur = null;
  page.dispatchEvent(new Event("pagehide"));   // no session: no throw
  assert.equal(saved.length, 1);
  off();
  l2.stop();
});

// owner 2026-12-18: "the snapshot did not fit" stayed on screen through every
// reload — the clean maze's banner went into the snap the steward sent, so
// the next MY MAZE restored it with the banner. A notice is not the maze:
// a snap that fits never brings the mismatch banner back.
test("net: a snap that fits does not bring back the mismatch banner it carried", async () => {
  const { w: src, snap } = ownedSnap(9);
  src.msg = MISMATCH;
  const carried = { tick: src.tick, hash: src.wireHash() >>> 0, data: JSON.parse(src.serialize()) };
  assert.equal(carried.hash, snap.hash, "the banner is not in the wire hash");
  const N = fakeNet({ seat: 0, N: 1, seed: 9, mode: "conquest", worldOpts: { mode: "conquest" }, snap: carried });
  const loop = createLoop({ core: Core, net: N.net, render: fakeRender(), hud: fakeHud(),
    room: { code: "MAZE-X", opts: { create: true, mode: "conquest" } } });
  await loop.start({ frames: false });
  assert.equal(loop.restored().ok, true);
  assert.notEqual(loop.world().msg, MISMATCH);
  loop.stop();
});

// owner 2026-12-20: the same banner by the other way in — a portal into a
// sleeping maze gets a catch-up bundle, not the welcome's snap
test("net: a bundle whose base carries the mismatch banner does not show it", async () => {
  const { w: src } = ownedSnap(10);
  src.msg = MISMATCH;
  const bundle = { seed: 10, N: src.nHeroes, T0: src.tick, C: src.tick, snap: JSON.parse(src.serialize()),
                   worldOpts: { mode: "conquest" } };
  assert.equal(bundle.snap.msg, MISMATCH, "the base carries the banner");
  const N = fakeNet({ seat: 0, N: src.nHeroes, seed: 10, bundle });
  const loop = createLoop({ core: Core, net: N.net, render: fakeRender(), hud: fakeHud(), replay: replayBundle,
    room: { code: "MAZE-X", opts: {} } });
  await loop.start({ frames: false });
  assert.equal(loop.world().mode, "owned");
  assert.equal(loop.world().msg, "");
  loop.stop();
});

test("net: the snap sent after a mismatch does not carry the banner; the screen keeps it", async () => {
  const { snap } = ownedSnap(8);
  const bad = { ...snap, hash: (snap.hash + 1) >>> 0 };
  const N = fakeNet({ seat: 0, N: 1, seed: 8, mode: "conquest", worldOpts: { mode: "conquest" }, snap: bad });
  const loop = createLoop({ core: Core, net: N.net, render: fakeRender(), hud: fakeHud(),
    room: { code: "MAZE-X", opts: { create: true, mode: "conquest" } } });
  await loop.start({ frames: false });
  N.tick();
  assert.equal(N.snaps.length, 1);
  assert.equal(N.snaps[0].data.msg, "");
  assert.equal(loop.world().msg, MISMATCH, "the session that hit it still says so");
  loop.stop();
});
