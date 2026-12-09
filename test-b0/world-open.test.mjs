// world-open.test.mjs — world-map Task 7: the squares are open (spec
// "Стартовият лабиринт вече не е частен"; rulings R4, R5, R13).
//  1. R4: a conquest world of SIEGE_SEATS seats (the others out at tick 0,
//     ghosts pinned to the 1-seat count) plays exactly as the 1-seat world
//     (the relay's open square now starts with OPEN_MAZE_GHOSTS, 2026-11-28);
//  2. a stranger takes a seat in a running starter (no refused.private);
//  3. a cold square (no room) is built on the square's seed and form; an
//     owned square's sleeping room wakes as today;
//  4. a vacated square's new code opens a conquest room on the new seed;
//  5. R5: a stranger's win takes a grey starter; its player hears lost and
//     gets a new home;
//  6. a stranger's death / leave in a grey maze changes nothing;
//  7. an owner outcome for a transit seat changes nothing, for an attack
//     seat it moves the owner as today;
//  8. R13: the initiator leaves, a stranger stays: the square stays until
//     the stranger leaves too, then frees after RESUME_MS;
//  9. the owner's own win (seat 0, or no seat) is today's path.
//  10. an owner's entry to a cold square is that square's grey maze.
// Every relay test runs its own relay on its own port (8951–8959).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import crypto from "node:crypto";
import { createLoop } from "../src/app/loop.js";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SERVER = path.join(ROOT, "net-server.js");
const { WebSocket } = require("ws");
// world-map Task 9: a transit pays the fee (the relay's default here)
const FEE = require("../src/config/numbers.js").DEFAULTS.TRANSIT_FEE;
const { OPEN_MAZE_GHOSTS } = require("../src/config/relay-numbers.cjs");
const Core = await import("./fixtures/core.mjs");
const Pac = Core.onMap("pacman-28x31-portals");
const { SIEGE_SEATS } = await import("../src/plugins/siege/index.js");
const RULES_HEX = (Core.sessionHash(Core.loadPlugins(Core.STD_PLUGINS)) >>> 0)
  .toString(16).padStart(8, "0");
const JOIN = { proto: 1, rules: RULES_HEX };
const CQ = { mode: "conquest" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const procs = [], socks = [];
after(() => {
  for (const c of socks) { try { c.ws.terminate(); } catch (e) {} }
  for (const p of procs) { p.removeAllListeners("exit"); p.kill("SIGKILL"); }
});

function startRelay(port, env) {
  const p = spawn(process.execPath, [SERVER], {
    cwd: ROOT,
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
const bundleOf = (c, ms) => waitFor(c, (m) => m.t === "C" && !m.refused, ms);
const refusalOf = (c, ms) => waitFor(c, (m) => m.t === "refused" || (m.t === "C" && m.refused), ms);
// a seat answer: the welcome of a fresh room, or the bundle of a running one
const seatOf = (c, ms) => waitFor(c, (m) => m.t === "welcome" || (m.t === "C" && !m.refused) ||
                                           m.t === "refused" || (m.t === "C" && m.refused), ms);
const closeC = (c) => new Promise((res) => {
  if (c.ws.readyState !== 1) { res(); return; }
  c.ws.once("close", res); c.ws.close();
});
async function homeOf(cid, port) {
  const h = await client(cid, port);
  h.send({ t: "home" });
  const m = await waitT(h, "home");
  await closeC(h);
  if (m && m.code) seen.set(port + ":" + m.x + "," + m.y, m);
  return m;
}
// every square a homeOf has shown, by cell: a non-attack entry needs a
// portal (Task 8 fix round 1), so enter() comes from a known neighbour
const seen = new Map();
const SIDES = JSON.parse(fs.readFileSync(path.join(ROOT, "src/config/world.json"), "utf8")).sides;
const debugRoom = async (code, port) => {
  const d = await (await fetch("http://127.0.0.1:" + port + "/debug?room=" + code + "&n=0")).json();
  return d.стаи[0];
};
async function openStarter(cid, home, port) {
  const o = await client(cid, port);
  o.send({ t: "create", room: home.code, conquest: true, map: home.map, ...JOIN, worldOpts: CQ });
  return o;
}
// a join on a square code, with the entry mode the relay keeps for the seat;
// a non-attack mode comes through the portal of a known neighbour
function viaOf(code, how, port) {
  if (!how || how === "attack") return how ? { how } : null;
  const to = [...seen.entries()].filter(([k]) => k.startsWith(port + ":")).map(([, q]) => q).find((q) => q.code === code);
  for (const side of Object.keys(SIDES)) {
    const nb = to && seen.get(port + ":" + (to.x + SIDES[side][0]) + "," + (to.y + SIDES[side][1]));
    if (nb && nb.code !== code) return { from: nb.code, side, how };
  }
  throw new Error("no known neighbour of " + code + " to enter by");
}
// world-map Task 9: cid earns `score` in its starter (the wallet answers
// on the same socket, so it is in), then leaves it
async function fund(cid, home, port, score) {
  const o = await openStarter(cid, home, port);
  assert.ok(await waitT(o, "welcome"), "the starter of " + cid + " did not open");
  o.send({ t: "earned", code: home.code, score });
  o.send({ t: "wallet" });
  assert.equal((await waitT(o, "wallet")).points >= score, true, "the wallet of " + cid + " was not funded");
  o.send({ t: "leave" });
  await closeC(o);
  await sleep(250);
}
async function enter(cid, code, port, how, extra) {
  const c = await client(cid, port);
  const via = viaOf(code, how, port);
  c.send({ t: "join", room: code, ...JOIN, ...(via ? { via } : {}), ...(extra || {}) });
  return c;
}
// the seat's first own tick: a fresh room's 0, a late seat's BACK tick
// (its codes and outcomes count from there)
async function firstTick(c, b) {
  if (b.t === "welcome") return 0;
  const bk = await waitFor(c, (m) => m.t === "BACK" && m.seat === b.seat, 3000);
  return bk ? bk.from : 0;
}

// ---------------------------------------------------------------- R4 (core)
// a fixed bot for hero 0: a turn intent every few ticks from an LCG
function botCodes(n) {
  let s = 12345;
  const out = [];
  for (let t = 0; t < n; t++) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    out.push(t % 7 === 0 ? (s >>> 16) % 4 : 0);
  }
  return out;
}
test("solo game unchanged by extra seats (R4)", () => {
  const SEED = 4242;
  const one = Pac.createWorld({ seed: SEED, mode: "conquest", nHeroes: 1 });
  const ghosts = one.cq.start.n0;
  const many = Pac.createWorld({ seed: SEED, mode: "conquest", nHeroes: SIEGE_SEATS, ghosts });
  for (let s = 1; s < SIEGE_SEATS; s++) many.applySys(s, { k: "out" });
  one.start(); many.start();
  const codes = botCodes(1200);
  const pick = (w) => {
    const h = w.heroes[0];
    return { hero: [h.x, h.y, h.h, h.alive, h.score],
             ghosts: w.ghosts.map((g) => [g.x, g.y, g.eaten]), dots: w.dots.size };
  };
  assert.deepEqual(pick(many), pick(one), "differ before tick 0");
  // a parked hero (stepped on a portal) comes back the same way in both
  // worlds, so the bot keeps playing the whole run
  const cells = new Set();
  let fewest = one.dots.size;   // a death refills the maze, so the run's least
  for (let t = 0; t < 1200; t++) {
    for (const w of [one, many]) if (w.layerState.portals?.parked?.[0] !== undefined) w.applyCmd(0, { k: "portalBack" });
    one.stepTick([codes[t]]);
    many.stepTick([codes[t], ...new Array(SIEGE_SEATS - 1).fill(0)]);
    assert.deepEqual(pick(many), pick(one), "R4: the worlds differ at tick " + t);
    cells.add(one.heroes[0].x + "," + one.heroes[0].y);
    fewest = Math.min(fewest, one.dots.size);
  }
  assert.ok(cells.size > 100, "the bot really played (cells " + cells.size + ")");
  assert.ok(fewest < Pac.createWorld({ seed: SEED, mode: "conquest", nHeroes: 1 }).dots.size, "dots were eaten");
});

// ---------------------------------------------------------------- app (R5)
// the page's win names the seat that finished it (the portals finisher)
test("app: the conquered outcome carries the finisher's seat", async () => {
  const outs = [];
  let cb = null;
  const net = {
    onTick(f){ cb = f; }, onResume() {}, onCarry() {},
    open: async () => ({ seat: 1, N: 2, seed: 5, mode: "conquest", worldOpts: CQ }),
    advance(){ return 0; }, startNow() {}, sendCode(){ return true; }, sendCmd(){ return false; },
    sendCmdAs(){ return 0; }, sendOutcome(tick, r, h){ outs.push({ tick, r, h }); return true; },
    setHidden() {}, sendOwnedSnap(){ return true; },
    status: () => ({ msg: "", dead: false, watch: false, owned: false, seat: 1, exec: 0 }),
    close: async () => {},
  };
  const nop = () => ({ mount() {}, dispose() {}, frame() {}, update() {} });
  const loop = createLoop({ core: Core, net, render: nop(), hud: nop(),
    room: { code: "MAZE-W", opts: { mode: "conquest" } } });
  await loop.start({ frames: false });
  const w = loop.world();
  w.layerState.portals.finisher = 1;
  w.dots.clear();
  for (const t of w.layerState.towers.list){ w.energ.delete(t.key); t.taken = true; }
  cb(0, [0, 0], [], [], false);
  assert.equal(w.state, "win");
  // (the relay keys an outcome by tick and kind: a repeat in one tick is one)
  assert.ok(outs.length >= 1, "the win was not reported");
  for (const o of outs) assert.deepEqual(o.r, { k: "conquered", seat: 1 });
  loop.stop();
});

// ---------------------------------------------------------------- relay
test("stranger enters a running starter", async () => {
  const PORT = 8951;
  await startRelay(PORT, {});
  const ha = await homeOf("op-a", PORT);
  await homeOf("op-b", PORT);
  const o = await openStarter("op-a", ha, PORT);
  const w = await waitT(o, "welcome");
  assert.ok(w, "the starter did not open");
  assert.equal(w.N, SIEGE_SEATS, "R4: the starter has SIEGE_SEATS seats");
  assert.equal(w.role, 0);
  assert.equal(w.worldOpts.ghosts, OPEN_MAZE_GHOSTS,
               "owner 2026-11-28: an open square starts with OPEN_MAZE_GHOSTS ghosts");
  o.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });
  await sleep(60);
  const b = await enter("op-b", ha.code, PORT, "enter", { map: ha.map });
  const sb = await seatOf(b);
  assert.ok(sb, "no answer to the stranger");
  assert.notEqual(sb.key, "refused.private", "the starter is still private");
  assert.equal(sb.t, "C", "the stranger got no seat: " + JSON.stringify(sb));
  assert.notEqual(sb.seat, 0, "the stranger took the creator's seat");
  // a watcher on a square code is not refused either
  const v = await client("op-v", PORT);
  v.send({ t: "join", room: ha.code, watch: true, ...JOIN });
  const vr = await waitFor(v, (m) => m.t === "C" || m.t === "refused");
  assert.ok(vr, "no answer to the watcher");
  assert.notEqual(vr.key, "refused.private", "a watcher was refused as private");
  for (const c of [o, b, v]) await closeC(c);
});

test("cold square builds", async () => {
  const PORT = 8952;
  await startRelay(PORT, { PAC_RESUME_MS: "60000" });
  const ha = await homeOf("cd-a", PORT);   // a is placed, its room never opened
  await homeOf("cd-b", PORT);
  const b = await enter("cd-b", ha.code, PORT, "enter");
  const w = await seatOf(b);
  assert.ok(w, "no answer for the cold square");
  assert.equal(w.t, "welcome", "the cold square was not built: " + JSON.stringify(w));
  assert.equal(w.seed >>> 0, ha.seed >>> 0, "the room is not on the square's seed");
  assert.equal(w.map, ha.map, "the room is not on the square's form");
  assert.equal(w.N, SIEGE_SEATS);
  assert.equal(w.mode, "conquest");
  assert.equal(w.owned, undefined, "a grey square is owned");
  const d = await debugRoom(ha.code, PORT);
  assert.equal(d.kind, "conquest");
  assert.equal(d.owner, undefined);
  await closeC(b);
  // an owned square whose room sleeps: the entry wakes it, as today
  const hc = await homeOf("cd-c", PORT);
  const o = await openStarter("cd-c", hc, PORT);
  assert.ok(await waitT(o, "welcome"));
  o.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });
  await sleep(60);
  o.send({ t: "O", tick: 5, r: { k: "conquered" }, h: 7 });
  assert.ok(await waitT(o, "owned"), "the win was not accepted");
  o.send({ t: "leave" });
  await closeC(o);
  await sleep(300);
  const ds = await debugRoom(hc.code, PORT);
  assert.ok(ds && ds.sleeping, "the owned square's room does not sleep");
  const a2 = await enter("cd-b", hc.code, PORT, "attack");
  const bw = await bundleOf(a2);
  assert.ok(bw, "the sleeping owned square did not wake: " + JSON.stringify(a2.msgs.slice(-2)));
  assert.equal(bw.N, SIEGE_SEATS);
  assert.equal(bw.seed >>> 0, hc.seed >>> 0);
  await closeC(a2);
});

// owner 2026-12-05 ("refused" on the way into another maze): an owner's
// entry to a cold neighbour is that square's grey maze, not the owner's
// own maze built on it (its record, base and pinned ghosts)
test("owner enters a cold square: the square's grey maze", async () => {
  const PORT = 8958;
  await startRelay(PORT, { PAC_RESUME_MS: "60000" });
  const ho = await homeOf("oc-o", PORT);
  const o = await openStarter("oc-o", ho, PORT);
  assert.ok(await waitT(o, "welcome"));
  o.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });
  await sleep(60);
  o.send({ t: "O", tick: 5, r: { k: "conquered" }, h: 7 });
  assert.ok(await waitT(o, "owned"), "the win was not accepted");
  o.send({ t: "leave" });
  await closeC(o);
  await sleep(300);
  const hn = await homeOf("oc-n", PORT);   // placed next to it, never opened
  const c = await enter("oc-o", hn.code, PORT, "enter");
  const w = await seatOf(c);
  assert.ok(w && w.t === "welcome", "the owner's entry was not a fresh room: " + JSON.stringify(w));
  assert.equal(w.seed >>> 0, hn.seed >>> 0, "the room is not on the square's seed");
  assert.equal(w.map, hn.map);
  assert.equal(w.owned, undefined, "the owner's own maze was built on the cold square");
  const d = await debugRoom(hn.code, PORT);
  assert.equal(d.owner, undefined, "the cold square has the entrant as its owner");
  await closeC(c);
});

test("vacated square is open", async () => {
  const PORT = 8953;
  await startRelay(PORT, { PAC_RESUME_MS: "300", PAC_VACATE_MS: "300" });
  const ha = await homeOf("vc-a", PORT);   // a is gone at once (no socket)
  await homeOf("vc-b", PORT);
  // a grey square of an offline player frees RESUME_MS after it went
  let sq = null;
  for (let i = 0; i < 40 && !sq; i++) {
    await sleep(100);
    const hc = await homeOf("vc-c" + i, PORT);
    if (hc.x === ha.x && hc.y === ha.y) sq = hc;
  }
  assert.ok(sq, "a's square was never vacated");
  assert.notEqual(sq.code, ha.code);
  // the square's new holder never opened it: b enters it cold (a plain
  // join by code — every neighbour here is an offline, freed square, and a
  // non-attack mode needs a live portal neighbour since Task 8 fix round 1)
  const b = await enter("vc-b", sq.code, PORT, null);
  const w = await seatOf(b);
  assert.ok(w && w.t === "welcome", "the vacated square did not open: " + JSON.stringify(w));
  assert.equal(w.seed >>> 0, sq.seed >>> 0, "the room is not on the new seed");
  assert.notEqual(w.seed >>> 0, ha.seed >>> 0);
  await closeC(b);
});

test("stranger takes a grey starter; owner conquers as today", async () => {
  const PORT = 8954;
  // the store's file shows the square's and the record's owner directly
  const DATA = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pac-open-")), "world.json");
  await startRelay(PORT, { PAC_RESUME_MS: "60000", PAC_DATA: DATA, PAC_WORLD_FLUSH_MS: "100" });
  const ha = await homeOf("tk-a", PORT);
  const hb = await homeOf("tk-b", PORT);
  const lobby = await client("tk-a", PORT);     // a, online elsewhere
  lobby.send({ t: "home" });
  assert.ok(await waitT(lobby, "home"));
  const o = await openStarter("tk-a", ha, PORT);
  assert.ok(await waitT(o, "welcome"));
  o.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });
  await sleep(60);
  const b = await enter("tk-b", ha.code, PORT, "enter");
  const sb = await bundleOf(b);
  assert.ok(sb, "the stranger got no seat");
  assert.equal(sb.seat, 1);
  // a leaves its starter; b plays on and finishes it
  await closeC(o);
  await sleep(100);
  const t0 = await firstTick(b, sb);
  b.send({ t: "I", tick: t0, codes: new Array(10).fill(0) });
  await sleep(60);
  b.send({ t: "O", tick: t0 + 5, r: { k: "conquered", seat: 1 }, h: 7 });
  assert.ok(await waitT(b, "owned"), "the stranger's win was not accepted");
  assert.deepEqual(await waitT(lobby, "lost"), { t: "lost", code: ha.code }, "a got no lost");
  const d = await debugRoom(ha.code, PORT);
  assert.equal(d.ownerSeat, 1, "the room's owner seat is not the finisher's");
  // the maze's record and the square go to b (R5), not to a
  const tag = (cid) => crypto.createHash("sha256").update(cid).digest("hex").slice(0, 8);
  assert.equal(d.owner, tag("tk-b"), "the room's owner is not b");
  await sleep(400);   // past the store flush
  const data = JSON.parse(fs.readFileSync(DATA, "utf8"));
  assert.equal(data.squares[ha.x + "," + ha.y].owner, "tk-b", "the square is not b's");
  assert.equal(data.records[ha.code] && data.records[ha.code].cid, "tk-b", "the record is not b's");
  // a has a new home
  const a2 = await homeOf("tk-a", PORT);
  assert.ok(!(a2.x === ha.x && a2.y === ha.y), "a still has its old square");
  assert.equal(a2.owned, undefined);
  const b2 = await homeOf("tk-b", PORT);
  assert.deepEqual([b2.x, b2.y], [hb.x, hb.y], "b's home moved");
  // the owner's own win on its own square: no seat, then seat 0
  const hc = await homeOf("tk-c", PORT);
  const c = await openStarter("tk-c", hc, PORT);
  assert.ok(await waitT(c, "welcome"));
  c.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });
  await sleep(60);
  c.send({ t: "O", tick: 5, r: { k: "conquered" }, h: 7 });
  assert.ok(await waitT(c, "owned"), "the owner's win with no seat was not accepted");
  assert.equal((await homeOf("tk-c", PORT)).owned, true);
  const hd = await homeOf("tk-d", PORT);
  const dd = await openStarter("tk-d", hd, PORT);
  assert.ok(await waitT(dd, "welcome"));
  dd.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });
  await sleep(60);
  dd.send({ t: "O", tick: 5, r: { k: "conquered", seat: 0 }, h: 7 });
  assert.ok(await waitT(dd, "owned"), "the owner's win at seat 0 was not accepted");
  const hd2 = await homeOf("tk-d", PORT);
  assert.equal(hd2.owned, true);
  assert.equal(hd2.code, hd.code);
  for (const x of [lobby, b, c, dd]) await closeC(x);
});

test("stranger death changes nothing", async () => {
  const PORT = 8955;
  await startRelay(PORT, { PAC_RESUME_MS: "60000" });
  const ha = await homeOf("sd-a", PORT);
  await homeOf("sd-b", PORT);
  const o = await openStarter("sd-a", ha, PORT);
  assert.ok(await waitT(o, "welcome"));
  o.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });
  await sleep(60);
  const b = await enter("sd-b", ha.code, PORT, "enter");
  const sb = await bundleOf(b);
  assert.ok(sb);
  // b goes out (a death is a seat out for the relay); a siege owner outcome
  // in a grey maze moves nothing either
  await closeC(o);
  await sleep(100);
  const t0 = await firstTick(b, sb);
  b.send({ t: "I", tick: t0, codes: new Array(10).fill(0) });
  await sleep(60);
  b.send({ t: "O", tick: t0 + 5, r: { k: "owner", seat: sb.seat }, h: 7 });
  await sleep(200);
  b.send({ t: "leave" });
  await sleep(200);
  const d = await debugRoom(ha.code, PORT);
  assert.equal(d ? d.owner : undefined, undefined, "a death or an owner outcome took the grey maze");
  assert.equal(b.msgs.some((m) => m.t === "owned"), false);
  assert.equal(b.msgs.some((m) => m.t === "COOL"), false);
  const a2 = await homeOf("sd-a", PORT);
  assert.deepEqual([a2.x, a2.y, a2.code], [ha.x, ha.y, ha.code], "a lost its square");
  assert.equal(a2.owned, undefined, "a record was made");
  assert.equal((await homeOf("sd-b", PORT)).owned, undefined, "b got a record");
  await closeC(b);
});

test("transit cannot take an owned maze; an attack can", async () => {
  const PORT = 8956;
  await startRelay(PORT, { PAC_RESUME_MS: "60000" });
  // c owns its square (won, left: the room sleeps)
  const hc = await homeOf("tr-c", PORT);
  const o = await openStarter("tr-c", hc, PORT);
  assert.ok(await waitT(o, "welcome"));
  o.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });
  await sleep(60);
  o.send({ t: "O", tick: 5, r: { k: "conquered" }, h: 7 });
  assert.ok(await waitT(o, "owned"));
  o.send({ t: "leave" });
  await closeC(o);
  await sleep(300);
  // a transit seat's owner outcome changes nothing (t comes from its own
  // square, a neighbour of c's: a transit needs a portal)
  const ht = await homeOf("tr-t", PORT);
  await fund("tr-t", ht, PORT, FEE);
  const t = await enter("tr-t", hc.code, PORT, "transit",
                        { via: { ...viaOf(hc.code, "transit", PORT), fee: FEE } });
  const bt = await bundleOf(t);
  assert.ok(bt, "the transit got no seat: " + JSON.stringify(t.msgs.slice(-2)));
  const t0 = await firstTick(t, bt);
  t.send({ t: "I", tick: t0, codes: new Array(10).fill(0) });
  await sleep(60);
  t.send({ t: "O", tick: t0 + 5, r: { k: "owner", seat: bt.seat }, h: 7 });
  await sleep(300);
  assert.equal(t.msgs.some((m) => m.t === "owned"), false, "a transit took the maze");
  assert.equal((await homeOf("tr-c", PORT)).owned, true, "the owner lost the maze to a transit");
  t.send({ t: "leave" });
  await closeC(t);
  await sleep(300);
  // the same for an attack seat moves the owner, as today
  const k = await enter("tr-k", hc.code, PORT, "attack");
  const bk = await bundleOf(k);
  assert.ok(bk, "the attacker got no seat");
  const k0 = await firstTick(k, bk);
  k.send({ t: "I", tick: k0, codes: new Array(10).fill(0) });
  await sleep(60);
  k.send({ t: "O", tick: k0 + 5, r: { k: "owner", seat: bk.seat }, h: 9 });
  assert.ok(await waitFor(k, (m) => m.t === "owned" && m.code === hc.code), "the attack did not take it");
  assert.equal((await homeOf("tr-c", PORT)).owned, undefined, "the old owner still owns");
  await closeC(k);
});

test("initiator gone, strangers stay (R13)", async () => {
  const PORT = 8957;
  await startRelay(PORT, { PAC_RESUME_MS: "300", PAC_VACATE_MS: "300" });
  const ha = await homeOf("ig-a", PORT);
  await homeOf("ig-b", PORT);
  const lobby = await client("ig-a", PORT);     // a stays online elsewhere
  lobby.send({ t: "home" });
  assert.ok(await waitT(lobby, "home"));
  const o = await openStarter("ig-a", ha, PORT);
  assert.ok(await waitT(o, "welcome"));
  o.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });
  await sleep(60);
  const b = await enter("ig-b", ha.code, PORT, "enter");
  const sb = await bundleOf(b);
  assert.ok(sb);
  o.send({ t: "leave" });
  await closeC(o);
  // b keeps playing: the square stays well past RESUME_MS
  const t0 = await firstTick(b, sb);
  for (let i = 0; i < 8; i++) {
    b.send({ t: "I", tick: t0 + i * 10, codes: new Array(10).fill(0) });
    await sleep(120);
  }
  assert.ok(await debugRoom(ha.code, PORT), "the room went while b was inside");
  const probe = await homeOf("ig-p", PORT);
  assert.ok(!(probe.x === ha.x && probe.y === ha.y), "the square was freed while b was inside");
  // b leaves: RESUME_MS later the square is free
  b.send({ t: "leave" });
  await closeC(b);
  let sq = null;
  for (let i = 0; i < 30 && !sq; i++) {
    await sleep(100);
    const hq = await homeOf("ig-q" + i, PORT);
    if (hq.x === ha.x && hq.y === ha.y) sq = hq;
  }
  assert.ok(sq, "the square was not freed after everyone left");
  assert.notEqual(sq.code, ha.code);
  await closeC(lobby);
});
