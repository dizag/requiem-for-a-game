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
//  5. the panel: pickGhost / regionOf / tplCmd;
//  6. ghost types Task 5: the type picker's commands (GUARD / PATROL / HUNT /
//     AMBUSH), the route points (cellAt, addPoint: at most 6);
//  7. ghost modifiers Task 4: the modifier row (None / Stealth / Rush): APPLY
//     sends the tpl command, then {k:"mod"} unless the modifier is None;
//     picking another ghost resets it to None.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createLoop } from "../src/app/loop.js";
import { createBot } from "../src/adapters/input-bot/bot.js";
import { pickGhost, regionOf, tplCmd, cellAt, addPoint, TYPES, selectGhost, tap, drag, isWall,
         applyIntents } from "../src/adapters/hud-dom/command-panel.js";
import { buildView } from "../src/core/view.js";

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
    region: [0, 0, w.COLS - 1, w.ROWS - 1], onDetect: "passive", range: 3 }), true);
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

test("net: own on a won conquest goes through sendCmd; the loop pumps until its tick", async () => {
  const N = fakeNet({ seat: 0, N: 1, seed: 9, mode: "conquest", worldOpts: { mode: "conquest" } });
  let adv = 0;
  N.net.advance = () => { adv++; return 0; };
  const bot = createBot({});
  const loop = createLoop({ core: Core, net: N.net, render: fakeRender(), hud: fakeHud(),
    inputs: [bot], room: { code: "MAZE-X", opts: { create: true, mode: "conquest" } } });
  await loop.start({ frames: false });
  win(loop.world());
  N.tick();
  assert.equal(loop.world().state, "win");
  loop.frame(50); assert.equal(adv, 0, "a won world does not pump");
  bot.emit({ k: "cmd", c: { k: "own" } });
  assert.deepEqual(N.cmds, [{ k: "own" }]);
  loop.frame(50); assert.equal(adv, 1, "pumps while the own tick is ahead");
  N.tick(); N.tick();
  N.tick([[0, { k: "own" }]]);
  assert.equal(loop.world().mode, "owned");
  loop.stop();
});

test("panel helpers: pickGhost, regionOf, tplCmd", () => {
  const w = Core.createWorld({ seed: 3, mode: "conquest", owned: true, ghosts: 2 });
  const v = buildView(w, 0);
  const g = v.ghosts[0];
  assert.equal(pickGhost(v, g.x + 0.3, g.y - 0.2), g.ci);
  assert.equal(pickGhost(v, g.x + 5, g.y + 5), -1);
  assert.deepEqual(regionOf(v, [5.4, 9.6], [2.2, 3.1]), [2, 3, 5, 10]);
  assert.deepEqual(regionOf(v, [-3, -2], [v.cols + 4, 1]), [0, 0, v.cols - 1, 1]);
  assert.deepEqual(tplCmd({ ghost: 1, region: [1, 2, 3, 4], onDetect: "aggressive", range: 6 }),
    { k: "tpl", ghost: 1, kind: "ghost.patrol", region: [1, 2, 3, 4], onDetect: "aggressive", range: 6 });
  assert.equal(tplCmd({ ghost: -1, region: [1, 2, 3, 4], onDetect: "passive", range: 3 }), null);
  assert.equal(tplCmd({ ghost: 0, region: null, onDetect: "passive", range: 3 }), null);
  assert.equal(tplCmd({ ghost: 0, region: [0, 0, 1, 1], onDetect: "passive", range: 9 }).range, 8);
});

// ghost types Task 5: the four types. GUARD is today's patrol (no type =
// GUARD); PATROL sends the route only with 2..6 points; HUNT has no
// fields; AMBUSH needs its home. Every command the panel builds is one the
// core takes on an owned world.
test("panel helpers: the four types build their tpl commands", () => {
  assert.deepEqual(TYPES, ["guard", "patrol", "hunt", "ambush"]);
  const w = Core.createWorld({ seed: 3, mode: "conquest", owned: true, ghosts: 2 });
  const v = buildView(w, 0);
  const open = [];
  for (let y = 0; y < w.ROWS && open.length < 7; y++)
    for (let x = 0; x < w.COLS && open.length < 7; x++)
      if (w.cell(x, y) && w.reach.has(y * w.COLS + x)) open.push([x, y]);
  assert.deepEqual(cellAt(v, [open[0][0] + 0.4, open[0][1] - 0.3]), open[0]);
  assert.deepEqual(cellAt(v, [-5, v.rows + 9]), [0, v.rows - 1]);
  let route = [];
  for (const p of open) route = addPoint(route, p);
  assert.equal(route.length, 6, "a 7th point is ignored");
  assert.deepEqual(route, open.slice(0, 6));
  const base = { ghost: 1, onDetect: "aggressive", range: 4 };
  assert.deepEqual(tplCmd({ ...base, type: "guard", region: [1, 2, 3, 4] }),
    { k: "tpl", ghost: 1, kind: "ghost.patrol", region: [1, 2, 3, 4], onDetect: "aggressive", range: 4 });
  assert.equal(tplCmd({ ...base, type: "patrol", route: [] }), null);
  assert.equal(tplCmd({ ...base, type: "patrol", route: open.slice(0, 1) }), null, "one point: no send");
  assert.deepEqual(tplCmd({ ...base, type: "patrol", route: open.slice(0, 3) }),
    { k: "tpl", ghost: 1, kind: "ghost.route", route: open.slice(0, 3), onDetect: "aggressive", range: 4 });
  assert.equal(tplCmd({ ...base, type: "patrol", route: open.slice(0, 7) }), null, "7 points: no send");
  assert.deepEqual(tplCmd({ ...base, type: "hunt" }), { k: "tpl", ghost: 1, kind: "ghost.hunt" });
  assert.equal(tplCmd({ ...base, type: "hunt", ghost: -1 }), null);
  assert.equal(tplCmd({ ...base, type: "ambush", home: null }), null);
  assert.deepEqual(tplCmd({ ...base, type: "ambush", home: open[2] }),
    { k: "tpl", ghost: 1, kind: "ghost.ambush", home: open[2] });
  // the core takes each of them on an owned world
  const o = Core.createWorld({ seed: 3, mode: "conquest", owned: true, ghosts: 2 });
  for (const c of [tplCmd({ ...base, type: "patrol", route: open.slice(0, 3) }),
                   tplCmd({ ...base, type: "hunt" }),
                   tplCmd({ ...base, type: "ambush", home: open[2] })]){
    assert.equal(o.applyCmd(0, c), true, JSON.stringify(c));
    assert.equal(o.tpl[1].kind, c.kind);
  }
});

// final fix wave: the panel's clicks (tap / drag, what onUp calls). Picking
// another ghost empties the area, route and home, so APPLY never sends ghost
// 0's route for ghost 1; a click on a wall adds no route point / no home.
function panelWorld(){
  const w = Core.createWorld({ seed: 3, mode: "conquest", owned: true, ghosts: 2 });
  const v = buildView(w, 0);
  assert.ok(v.ghosts.length >= 2);
  const far = (x, y) => v.ghosts.every(g => (g.x - x) ** 2 + (g.y - y) ** 2 > 4);
  const open = [], walls = [];
  for (let y = 0; y < w.ROWS; y++)
    for (let x = 0; x < w.COLS; x++){
      if (!far(x, y)) continue;
      if (w.cell(x, y) && w.reach.has(y * w.COLS + x)) open.push([x, y]);
      else if (!w.cell(x, y)) walls.push([x, y]);
    }
  return { w, v, open, walls };
}
const freshS = (type) => ({ type, ghost: -1, region: null, route: [], home: null,
                            onDetect: "passive", range: 3, mod: "none" });

test("panel: picking another ghost empties route / home / area; APPLY sends no old choice", () => {
  const { v, open } = panelWorld();
  const g0 = v.ghosts[0], g1 = v.ghosts[1];
  // PATROL: a route for ghost 0, then a tap on ghost 1
  const S = freshS("patrol");
  tap(S, v, [g0.x, g0.y]);
  assert.equal(S.ghost, g0.ci);
  for (const p of open.slice(0, 3)) tap(S, v, p);
  assert.deepEqual(S.route, open.slice(0, 3));
  assert.equal(tplCmd(S).ghost, g0.ci, "ghost 0's route is complete");
  tap(S, v, [g1.x + 0.2, g1.y]);
  assert.equal(S.ghost, g1.ci);
  assert.deepEqual(S.route, [], "ghost 1 starts with no route");
  assert.equal(tplCmd(S), null, "APPLY does not send ghost 0's route for ghost 1");
  // the same ghost again keeps the choice
  for (const p of open.slice(0, 2)) tap(S, v, p);
  tap(S, v, [g1.x, g1.y]);
  assert.deepEqual(S.route, open.slice(0, 2));
  // AMBUSH: the home goes too
  const A = freshS("ambush");
  tap(A, v, [g0.x, g0.y]); tap(A, v, open[4]);
  assert.deepEqual(A.home, open[4]);
  tap(A, v, [g1.x, g1.y]);
  assert.equal(A.home, null);
  assert.equal(tplCmd(A), null);
  // GUARD: the area goes too
  const G = freshS("guard");
  tap(G, v, [g0.x, g0.y]); drag(G, v, [1, 1], [4, 5]);
  assert.deepEqual(G.region, [1, 1, 4, 5]);
  tap(G, v, [g1.x, g1.y]);
  assert.equal(G.region, null);
  assert.equal(tplCmd(G), null);
  // selectGhost on its own
  const X = { ...freshS("patrol"), ghost: 2, route: [[1, 1], [2, 1]] };
  selectGhost(X, 2);
  assert.equal(X.route.length, 2);
  selectGhost(X, 3);
  assert.deepEqual(X.route, []);
});

test("panel: a tap on a wall adds no route point and sets no home", () => {
  const { v, open, walls } = panelWorld();
  assert.ok(walls.length && open.length);
  const wall = walls[0];
  assert.equal(isWall(v, wall), true);
  assert.equal(isWall(v, open[0]), false);
  const S = { ...freshS("patrol"), ghost: 0 };
  tap(S, v, wall);
  assert.deepEqual(S.route, [], "a wall is not a route point");
  tap(S, v, open[0]); tap(S, v, [wall[0] + 0.3, wall[1] - 0.2]);
  assert.deepEqual(S.route, [open[0]]);
  const A = { ...freshS("ambush"), ghost: 0 };
  tap(A, v, wall);
  assert.equal(A.home, null, "a wall is not a home");
  tap(A, v, open[1]); tap(A, v, wall);
  assert.deepEqual(A.home, open[1], "a wall tap keeps the home");
  // HUNT / GUARD: a tap off a ghost changes nothing
  for (const type of ["hunt", "guard"]){
    const H = { ...freshS(type), ghost: 0 };
    tap(H, v, open[0]);
    assert.deepEqual(H, { ...freshS(type), ghost: 0 });
  }
  // a drag only means something to GUARD
  const P = { ...freshS("patrol"), ghost: 0 };
  drag(P, v, [1, 1], [4, 5]);
  assert.equal(P.region, null);
});

// ghost modifiers Task 4: the modifier row. APPLY sends the tpl command
// first (the core refuses {k:"mod"} on a ghost with no template, and a tpl
// drops any modifier), then the modifier; None sends no modifier command.
test("panel: APPLY sends tpl then mod; None sends only tpl; another ghost resets to None", () => {
  const { v } = panelWorld();
  const g0 = v.ghosts[0], g1 = v.ghosts[1];
  assert.equal(g0.ci, 0);
  const S = freshS("hunt");
  tap(S, v, [g0.x, g0.y]);
  S.mod = "rush";
  assert.deepEqual(applyIntents(S), [
    { k: "cmd", c: { k: "tpl", ghost: 0, kind: "ghost.hunt" } },
    { k: "cmd", c: { k: "mod", ghost: 0, mod: "rush" } },
  ]);
  S.mod = "stealth";
  assert.deepEqual(applyIntents(S)[1], { k: "cmd", c: { k: "mod", ghost: 0, mod: "stealth" } });
  S.mod = "none";
  assert.deepEqual(applyIntents(S), [{ k: "cmd", c: { k: "tpl", ghost: 0, kind: "ghost.hunt" } }]);
  // the same ghost again keeps the modifier, another ghost resets it
  S.mod = "rush";
  tap(S, v, [g0.x, g0.y]);
  assert.equal(S.mod, "rush");
  tap(S, v, [g1.x, g1.y]);
  assert.equal(S.ghost, g1.ci);
  assert.equal(S.mod, "none");
  assert.equal(applyIntents(S).length, 1);
  // an incomplete choice sends nothing, the modifier neither
  const P = { ...freshS("patrol"), ghost: 0, mod: "stealth" };
  assert.deepEqual(applyIntents(P), []);
  // an unknown modifier is no modifier
  assert.equal(applyIntents({ ...S, mod: "fly" }).length, 1);
  // both commands are accepted by the core in that order
  const w = Core.createWorld({ seed: 3, mode: "conquest", owned: true, ghosts: 2 });
  for (const i of applyIntents({ ...freshS("hunt"), ghost: 0, mod: "rush" }))
    assert.equal(w.applyCmd(0, i.c), true, JSON.stringify(i.c));
  assert.deepEqual({ ...w.tpl[0] }, { kind: "ghost.hunt", mod: "rush" });
});

// final review fix 1: picking a ghost starts the modifier row from that
// ghost's own modifier (the ghost-mods plugin's View entry, there while the
// panel is open), so re-picking a STEALTH ghost to change its type and
// pressing APPLY does not strip STEALTH (a tpl drops the modifier; the mod
// that follows puts it back).
test("panel: picking a ghost starts from its modifier; APPLY keeps it", () => {
  const { w } = panelWorld();
  const own = w.ownerSeat;
  assert.equal(w.applyCmd(own, { k: "tpl", ghost: 0, kind: "ghost.hunt" }), true);
  assert.equal(w.applyCmd(own, { k: "mod", ghost: 0, mod: "stealth" }), true);
  assert.equal(w.applyCmd(own, { k: "tpl", ghost: 1, kind: "ghost.hunt" }), true);
  assert.equal(w.applyCmd(own, { k: "mod", ghost: 1, mod: "rush" }), true);
  const v = buildView(w, own, { panelOpen: true });
  assert.deepEqual(v.plugins["ghost-mods"],
                   { ghosts: [{ ghost: 0, ci: 0, mod: "stealth" }, { ghost: 1, ci: 1, mod: "rush" }] });
  const g0 = v.ghosts.find(g => g.ci === 0), g1 = v.ghosts.find(g => g.ci === 1);
  const S = freshS("guard");
  tap(S, v, [g0.x, g0.y]);
  assert.equal(S.ghost, 0);
  assert.equal(S.mod, "stealth");
  // change only the type (the modifier row is not touched) and APPLY
  S.type = "hunt";
  assert.deepEqual(applyIntents(S), [
    { k: "cmd", c: { k: "tpl", ghost: 0, kind: "ghost.hunt" } },
    { k: "cmd", c: { k: "mod", ghost: 0, mod: "stealth" } },
  ]);
  for (const i of applyIntents(S)) assert.equal(w.applyCmd(own, i.c), true, JSON.stringify(i.c));
  assert.equal(w.tpl[0].mod, "stealth");
  // another ghost: its own modifier; a ghost with none: None
  tap(S, v, [g1.x, g1.y]);
  assert.equal(S.mod, "rush");
  assert.equal(w.applyCmd(own, { k: "mod", ghost: 1, mod: null }), true);
  const v2 = buildView(w, own, { panelOpen: true });
  tap(S, v2, [g0.x, g0.y]);
  assert.equal(S.mod, "stealth");
  tap(S, v2, [g1.x, g1.y]);
  assert.equal(S.mod, "none");
  // the same ghost again keeps the row as the owner left it
  tap(S, v, [g0.x, g0.y]);
  S.mod = "none";
  tap(S, v, [g0.x, g0.y]);
  assert.equal(S.mod, "none");
  // the entry is there only while the panel is open, and only with a modifier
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
