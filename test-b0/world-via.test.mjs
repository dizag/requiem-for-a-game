// world-via.test.mjs — world-map Task 8: what is beyond a portal, the entry
// by portal with a mode (own / enter / transit / attack), the player's map
// (rulings R3, R6, R12, R14).
//  1. beyond: the neighbour on a side (whose, label, fee, you), or null;
//  2. a transit is no attack: no alert, no attacker count, no ATTACK_COOL;
//     the same entry as an attack raises them as today;
//  3. a transit enters a sieged maze;
//  4. a mode that does not fit the target, or a bad via (a non-attack mode
//     with no portal too), is refused.via;
//  5. R3: the entrant's hero is first seen on the floor cell just inside
//     the portal it came by, on every peer (a running room, a woken one);
//  6. portalIn is the relay's: a client's portalIn (X or XC) is dropped,
//     the relay's carries the mode it validated;
//  7. the map: the known squares and the fog around them, never a CID;
//     pushed again when a known square changes owner;
//  8. R14: the owner's truceOff with `code` from outside the room, stamped
//     with the room's owner seat.
// Every relay test runs its own relay on its own port (8961–8971).
import { test, after } from "node:test";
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
const SERVER = path.join(ROOT, "net-server.js");
const WORLD = require("../src/config/world.json");
const { DEFAULTS } = require("../src/config/numbers.js");
// world-map Task 9: there is no free transit — PAC_TRANSIT_FEE "0" clamps
// to TRANSIT_FEE_MIN, and an entrant pays it from its wallet
const FEE = DEFAULTS.TRANSIT_FEE_MIN;
const { WebSocket } = require("ws");
const Core = await import("./fixtures/core.mjs");
const RULES_HEX = (Core.sessionHash(Core.loadPlugins(Core.STD_PLUGINS)) >>> 0)
  .toString(16).padStart(8, "0");
const JOIN = { proto: 1, rules: RULES_HEX };
const CQ = { mode: "conquest" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const procs = [], socks = [], nets = [];
after(async () => {
  for (const c of socks) { try { c.ws.terminate(); } catch (e) {} }
  for (const n of nets) { try { await n.close(); } catch (e) {} }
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
// a raw socket; raw keeps every frame as it came (the CID scan)
function client(id, port) {
  return new Promise((res, rej) => {
    const c = { msgs: [], raw: [], ws: new WebSocket("ws://127.0.0.1:" + port + "/room") };
    socks.push(c);
    c.ws.on("error", rej);
    c.ws.on("message", (b) => {
      const s = b.toString();
      c.raw.push(s);
      try { c.msgs.push(JSON.parse(s)); } catch (e) {}
    });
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
const seatOf = (c, ms) => waitFor(c, (m) => m.t === "welcome" || m.t === "C" || m.t === "refused", ms);
const refusalKey = (m) => (m && (m.t === "refused" || (m.t === "C" && m.refused))) ? m.key : null;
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
const roomsList = async (port) => (await fetch("http://127.0.0.1:" + port + "/rooms")).json();
async function openStarter(cid, home, port) {
  const o = await client(cid, port);
  o.send({ t: "create", room: home.code, conquest: true, map: home.map, ...JOIN, worldOpts: CQ });
  return o;
}
// cid wins its own starter and leaves it: the owned maze sleeps on its record
async function ownMaze(cid, port) {
  const h = await homeOf(cid, port);
  const o = await openStarter(cid, h, port);
  assert.ok(await waitT(o, "welcome"), "the starter of " + cid + " did not open");
  o.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });
  await sleep(60);
  o.send({ t: "O", tick: 5, r: { k: "conquered" }, h: 7 });
  assert.ok(await waitT(o, "owned"), "the win of " + cid + " was not accepted");
  o.send({ t: "leave" });
  await closeC(o);
  await sleep(250);
  return h;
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
// a join on a square code with a via
async function enter(cid, code, port, via, extra) {
  const c = await client(cid, port);
  c.send({ t: "join", room: code, ...JOIN, ...(via ? { via } : {}), ...(extra || {}) });
  return c;
}
async function firstTick(c, b) {
  if (b.t === "welcome") return 0;
  const bk = await waitFor(c, (m) => m.t === "BACK" && m.seat === b.seat, 3000);
  return bk ? bk.from : 0;
}
// the floor cell just inside the portal on `side` of form `map` (world.json)
function insideOf(map, side) {
  const p = WORLD.forms.find((f) => f.map === map).portals[side], s = WORLD.sides[side];
  return { x: p[0] - s[0], y: p[1] - s[1], portal: p };
}
// a's beyond reply on a side
async function beyond(c, side) {
  const n = c.msgs.length;
  c.send({ t: "beyond", side });
  return waitFor(c, (m) => m.t === "beyond" && m.side === side && c.msgs.indexOf(m) >= n);
}

// ---------------------------------------------------------------- beyond
test("beyond answers the neighbour", async () => {
  const PORT = 8961;
  await startRelay(PORT, { PAC_RESUME_MS: "60000", PAC_TRANSIT_FEE: "0", PAC_ATTACK_COOL: "30000" });
  const ha = await homeOf("bz-a", PORT);
  assert.deepEqual([ha.x, ha.y], [0, 0]);
  const hb = await ownMaze("bz-b", PORT);
  assert.deepEqual([hb.x, hb.y], [1, 0], "b is not a's E neighbour");
  const a = await openStarter("bz-a", ha, PORT);
  assert.ok(await waitT(a, "welcome"));
  const e = await beyond(a, "E");
  assert.ok(e, "no beyond answer");
  assert.ok(e.to, "E is empty: " + JSON.stringify(e));
  assert.equal(e.to.code, hb.code);
  assert.equal(e.to.whose, "foreign");
  assert.equal(e.to.map, hb.map);
  assert.deepEqual([e.to.x, e.to.y], [1, 0]);
  assert.equal(typeof e.to.label, "string");
  assert.ok(e.to.label.length > 0, "an owned maze has its owner's label");
  assert.equal(typeof e.to.fee, "number", "a foreign maze carries its fee");
  assert.equal(e.to.you, 0, "a's balance");
  const n = await beyond(a, "N");
  assert.ok(n, "no beyond answer for N");
  // Market T4: the grid grew to the market spot, so (0,-1) exists, empty
  assert.equal(n.to && n.to.whose, "empty", "(0,-1) is empty");
  const bad = await beyond(a, "Q");
  assert.equal(bad && bad.to, null, "a bad side has nothing beyond");
  assert.ok(!a.raw.some((s) => s.includes("bz-b")), "b's CID reached a");
  await closeC(a);
});

// ---------------------------------------------------------------- transit
test("transit is not an attack", async () => {
  const PORT = 8962;
  await startRelay(PORT, { PAC_RESUME_MS: "60000", PAC_TRANSIT_FEE: "0", PAC_ATTACK_COOL: "30000" });
  const ha = await homeOf("ta-a", PORT);
  const hb = await ownMaze("ta-b", PORT);
  const lobby = await client("ta-b", PORT);     // b, online in the lobby
  lobby.send({ t: "home" });
  assert.ok(await waitT(lobby, "home"));
  await fund("ta-a", ha, PORT, 2 * FEE);
  const via = (how) => ({ from: ha.code, side: "W", how, fee: FEE });
  for (let i = 0; i < 2; i++) {
    const a = await enter("ta-a", hb.code, PORT, via("transit"));
    const s = await seatOf(a);
    assert.equal(refusalKey(s), null, "transit " + i + " refused: " + JSON.stringify(s));
    assert.equal(s.t, "C");
    await sleep(150);
    const row = (await roomsList(PORT)).find((x) => x.code === hb.code);
    assert.ok(row, "the owned maze is not listed");
    assert.equal(row.attackers, 0, "a transit is counted as an attacker");
    a.send({ t: "leave" });
    await closeC(a);
    await sleep(250);
  }
  assert.equal(lobby.msgs.some((m) => m.t === "alert"), false, "a transit raised an alert");
  // the same entry as an attack: the alert and the cool, as today
  const k = await enter("ta-a", hb.code, PORT, via("attack"));
  const sk = await seatOf(k);
  assert.equal(refusalKey(sk), null, "the attack was refused: " + JSON.stringify(sk));
  assert.ok(await waitT(lobby, "alert"), "the attack raised no alert");
  await sleep(100);
  assert.equal((await roomsList(PORT)).find((x) => x.code === hb.code).attackers, 1);
  k.send({ t: "leave" });
  await closeC(k);
  await sleep(250);
  const k2 = await enter("ta-a", hb.code, PORT, via("attack"));
  assert.equal(refusalKey(await seatOf(k2)), "refused.cool", "the attack started no cool");
  await closeC(k2);
  await closeC(lobby);
});

test("transit enters a sieged maze", async () => {
  const PORT = 8963;
  await startRelay(PORT, { PAC_RESUME_MS: "60000", PAC_TRANSIT_FEE: "0", PAC_ATTACK_COOL: "30000" });
  const ha = await homeOf("ts-a", PORT);
  const hb = await ownMaze("ts-b", PORT);
  await homeOf("ts-c", PORT);
  // an attacker is in b's maze: it is under siege
  const k = await enter("ts-c", hb.code, PORT, { how: "attack" });
  const sk = await seatOf(k);
  assert.equal(refusalKey(sk), null);
  const t0 = await firstTick(k, sk);
  k.send({ t: "I", tick: t0, codes: new Array(10).fill(0) });
  await sleep(150);
  // the sieged owned maze is the one /rooms lists, awake
  assert.ok((await roomsList(PORT)).some((x) => x.code === hb.code && x.kind === "owned"));
  assert.equal((await debugRoom(hb.code, PORT)).sleeping, false);
  await fund("ts-a", ha, PORT, FEE);
  const a = await enter("ts-a", hb.code, PORT, { from: ha.code, side: "W", how: "transit", fee: FEE });
  const s = await seatOf(a);
  assert.equal(refusalKey(s), null, "the transit was refused in the siege: " + JSON.stringify(s));
  assert.equal(s.t, "C");
  assert.notEqual(s.seat, sk.seat);
  for (const c of [a, k]) await closeC(c);
});

// ---------------------------------------------------------------- refusals
test("wrong mode refused", async () => {
  const PORT = 8964;
  await startRelay(PORT, { PAC_RESUME_MS: "60000", PAC_TRANSIT_FEE: "0", PAC_ATTACK_COOL: "30000" });
  const ha = await homeOf("wm-a", PORT);
  const hb = await ownMaze("wm-b", PORT);
  const hc = await homeOf("wm-c", PORT);       // a grey square, nobody's
  const sideTo = (from, to) => Object.keys(WORLD.sides).find((s) =>
    from.x - WORLD.sides[s][0] === to.x && from.y - WORLD.sides[s][1] === to.y);
  // c's square has a neighbour: a or b
  const nb = [ha, hb].find((h) => sideTo(h, hc));
  assert.ok(nb, "c's square is next to neither a nor b");
  const cases = [
    ["wm-a", hc, { from: nb.code, side: sideTo(nb, hc), how: "transit", fee: 0 }],   // into a nobody's
    ["wm-a", hb, { from: ha.code, side: "W", how: "enter" }],                         // into b's
    ["wm-a", hb, { from: ha.code, side: "W", how: "own" }],                           // b's is not a's
    ["wm-b", hb, { how: "transit" }],                                                  // into its own
    ["wm-a", hb, { from: ha.code, side: "W", how: "fly" }],                           // no such mode
  ];
  for (const [cid, h, via] of cases) {
    const c = await enter(cid, h.code, PORT, via);
    assert.equal(refusalKey(await seatOf(c)), "refused.via", JSON.stringify(via) + " was not refused.via");
    await closeC(c);
  }
  // the fitting ones get a seat: enter into the nobody's, own into one's own
  const e = await enter("wm-a", hc.code, PORT, { from: nb.code, side: sideTo(nb, hc), how: "enter" });
  const se = await seatOf(e);
  assert.equal(se && se.t, "welcome", "enter into a nobody's maze: " + JSON.stringify(se));
  // a fresh room: the portalIn rides in the welcome at tick 0
  const inside = WORLD.forms.find((f) => f.map === hc.map).portals[sideTo(nb, hc)];
  assert.deepEqual((se.cmds || []).map((x) => x.slice(0, 3)),
                   [[0, se.role, { k: "portalIn", x: inside[0], y: inside[1], how: "enter" }]],
                   "the welcome does not carry the entrant's portalIn");
  await closeC(e);
  const o = await enter("wm-b", hb.code, PORT, { from: ha.code, side: "W", how: "own" });
  const so = await seatOf(o);
  assert.equal(refusalKey(so), null, "own into one's own maze: " + JSON.stringify(so));
  await closeC(o);
});

test("bad via refused", async () => {
  const PORT = 8965;
  await startRelay(PORT, { PAC_RESUME_MS: "60000", PAC_TRANSIT_FEE: "0", PAC_ATTACK_COOL: "30000" });
  const ha = await homeOf("bv-a", PORT);
  const hb = await ownMaze("bv-b", PORT);
  const bad = [
    { from: hb.code, side: "W", how: "transit", fee: 0 },     // b is not its own W neighbour
    { from: ha.code, side: "E", how: "transit", fee: 0 },     // a is W of b, not E
    { from: ha.code, side: "Q", how: "transit", fee: 0 },     // no such side
    { from: ha.code, how: "transit", fee: 0 },                 // a from with no side
    { side: "W", how: "transit", fee: 0 },                     // a side with no from
  ];
  for (const via of bad) {
    const c = await enter("bv-a", hb.code, PORT, via);
    assert.equal(refusalKey(await seatOf(c)), "refused.via", JSON.stringify(via) + " was not refused.via");
    await closeC(c);
  }
  await fund("bv-a", ha, PORT, FEE);
  const ok = await enter("bv-a", hb.code, PORT, { from: ha.code, side: "W", how: "transit", fee: FEE });
  assert.equal(refusalKey(await seatOf(ok)), null, "the right via was refused");
  await closeC(ok);
});

// ---------------------------------------------------------------- R3 (real pages)
const fakeRender = () => ({ mount() {}, dispose() {}, frame() {} });
const fakeHud = () => ({ update() {}, dispose() {} });
async function until(pred, ms, what) {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error("timeout: " + (typeof what === "function" ? what() : what));
    await sleep(5);
  }
}
// a real page (createLoop + the relay adapter); records every hero after
// each delivered tick and the world's hash
function realLoop(id, port, map, code, opts) {
  const net = createRelayNet({ url: "ws://127.0.0.1:" + port + "/room", id, rulesHex: RULES_HEX,
                               WebSocket, wireMax: 100000 });
  nets.push(net);
  const rec = { net, loop: null, heroes: new Map(), hs: new Map() };
  const spy = { ...net, onTick(cb) {
    net.onTick((tick, codes, cmds, stage, needHash) => {
      const r = cb(tick, codes, cmds, stage, needHash);
      const w = rec.loop.world();
      rec.heroes.set(tick, w.heroes.map((h) => ({ alive: h.alive, x: h.x / w.SCALE, y: h.y / w.SCALE })));
      rec.hs.set(tick, w.wireHash() >>> 0);
      return r;
    });
  } };
  // the page's own numbers: the relay's reference replay builds with them
  rec.loop = createLoop({ core: Core.onMapLive(map), net: spy, render: fakeRender(), hud: fakeHud(),
                          replay: replayBundle, room: { code, opts: { mode: "conquest", map, ...opts } } });
  return rec;
}
// R3: from its first alive tick, hero `seat` stands on (or moves on from)
// the cell inside the portal — never on another cell first
function firstSeen(rec, seat, inside, who) {
  const ticks = [...rec.heroes.keys()].sort((x, y) => x - y);
  const t = ticks.find((k) => rec.heroes.get(k)[seat] && rec.heroes.get(k)[seat].alive);
  assert.ok(t !== undefined, who + ": the entrant never came in");
  const h = rec.heroes.get(t)[seat];
  assert.ok(Math.abs(h.x - inside.x) < 1 && Math.abs(h.y - inside.y) < 1,
            who + ": the entrant was first seen at (" + h.x + "," + h.y + ") on tick " + t +
            ", not inside the portal (" + inside.x + "," + inside.y + ")");
  return t;
}

test("entrant first seen at the portal (running room)", async () => {
  const PORT = 8966;
  await startRelay(PORT, { PAC_RESUME_MS: "60000", PAC_TRANSIT_FEE: "0", PAC_ATTACK_COOL: "30000" });
  const ha = await homeOf("ep-a", PORT);
  const hb = await ownMaze("ep-b", PORT);
  await homeOf("ep-c", PORT);
  await fund("ep-a", ha, PORT, FEE);
  const inside = insideOf(hb.map, "W");
  const live = [];
  const iv = setInterval(() => { for (const r of live) r.loop.frame(50); }, 20);
  try {
    // b plays its maze (MY MAZE), c attacks it: two pages in the running room
    const B = realLoop("ep-b", PORT, hb.map, hb.code, { create: true, worldOpts: CQ });
    live.push(B);
    assert.equal((await B.loop.start({ frames: false })).seat, 0);
    await until(() => B.heroes.size > 10, 6000, "b's maze runs");
    const C = realLoop("ep-c", PORT, hb.map, hb.code, { via: { how: "attack" } });
    live.push(C);
    const opC = await C.loop.start({ frames: false });
    assert.ok(opC.seat > 0);
    await until(() => C.heroes.size > 10, 6000, "c runs");
    // a comes through b's W portal as a transit
    const A = realLoop("ep-a", PORT, hb.map, hb.code,
                       { via: { from: ha.code, side: "W", how: "transit", fee: FEE } });
    live.push(A);
    const opA = await A.loop.start({ frames: false });
    const sa = opA.seat;
    assert.ok(sa > 0 && sa !== opC.seat);
    const alive = (rec) => [...rec.heroes.values()].some((hs) => hs[sa] && hs[sa].alive);
    await until(() => [A, B, C].every(alive), 8000, "a's hero comes in on every page");
    const tA = firstSeen(A, sa, inside, "a's page");
    assert.equal(firstSeen(B, sa, inside, "b's page"), tA, "b saw a come in on another tick");
    assert.equal(firstSeen(C, sa, inside, "c's page"), tA, "c saw a come in on another tick");
    // a transit hero holds the truce on every page; all three run one world
    assert.deepEqual(A.loop.world().layerState.portals.transit, [sa]);
    const t1 = Math.min(...[A, B, C].map((r) => Math.max(...r.heroes.keys())));
    let common = 0;
    for (const [t, h] of A.hs) {
      if (t > t1) continue;
      for (const R of [B, C]) if (R.hs.has(t)) { assert.equal(R.hs.get(t), h, "hash at tick " + t); common++; }
    }
    assert.ok(common > 5, "too few common ticks: " + common);
    for (const r of live) assert.equal(r.net.status().dead, false, r.net.status().msg);
  } finally {
    clearInterval(iv);
    for (const r of live) r.loop.stop();
  }
});

test("entrant first seen at the portal (cold room)", async () => {
  const PORT = 8967;
  await startRelay(PORT, { PAC_RESUME_MS: "60000", PAC_TRANSIT_FEE: "0", PAC_ATTACK_COOL: "30000" });
  const ha = await homeOf("ec-a", PORT);
  const hb = await ownMaze("ec-b", PORT);       // b away: its maze sleeps
  await homeOf("ec-c", PORT);
  await fund("ec-a", ha, PORT, FEE);
  assert.equal((await debugRoom(hb.code, PORT)).sleeping, true);
  const inside = insideOf(hb.map, "W");
  const live = [];
  const iv = setInterval(() => { for (const r of live) r.loop.frame(50); }, 20);
  try {
    const A = realLoop("ec-a", PORT, hb.map, hb.code,
                       { via: { from: ha.code, side: "W", how: "transit", fee: FEE } });
    // a's page is driven only once the wake's V lines are in: the relay
    // sends them after the bundle, and a page that steps between the two
    // dies on "vacant@tick1 already executed" — a race of the wake path
    // that is there at HEAD without any via (task-8 report, concern 1)
    const sa = (await A.loop.start({ frames: false })).seat;
    await sleep(200);
    live.push(A);
    await until(() => A.heroes.size > 10, 6000,
                () => "a wakes the maze: " + JSON.stringify(A.net.status()) + " ticks " + A.heroes.size);
    const tA = firstSeen(A, sa, inside, "a's page");
    // a later page catches up from the archive: the same world
    const C = realLoop("ec-c", PORT, hb.map, hb.code, { via: { how: "attack" } });
    live.push(C);
    await C.loop.start({ frames: false });
    await until(() => C.heroes.size > 10, 6000, "c runs");
    const cw = C.loop.world();
    assert.equal(cw.heroes[sa].alive, true);
    assert.deepEqual(cw.layerState.portals.transit, [sa], "c's world has no transit a");
    const t1 = Math.max(...A.heroes.keys());
    let common = 0;
    for (const [t, h] of C.hs) if (A.hs.has(t) && t <= t1) { assert.equal(A.hs.get(t), h, "hash at tick " + t); common++; }
    assert.ok(common > 3, "too few common ticks: " + common);
    assert.ok(tA >= 0);
    for (const r of live) assert.equal(r.net.status().dead, false, r.net.status().msg);
  } finally {
    clearInterval(iv);
    for (const r of live) r.loop.stop();
  }
});

// ---------------------------------------------------------------- portalIn is the relay's
test("portalIn only from the relay, with the mode it validated", async () => {
  const PORT = 8968;
  await startRelay(PORT, { PAC_RESUME_MS: "60000", PAC_TRANSIT_FEE: "0", PAC_ATTACK_COOL: "30000" });
  const ha = await homeOf("pg-a", PORT);
  const hb = await ownMaze("pg-b", PORT);
  await homeOf("pg-c", PORT);
  const k = await enter("pg-c", hb.code, PORT, { how: "attack" });
  const sk = await seatOf(k);
  assert.equal(refusalKey(sk), null);
  const t0 = await firstTick(k, sk);
  k.send({ t: "I", tick: t0, codes: new Array(30).fill(0) });
  await sleep(100);
  // a joins as an attack through the W portal: the relay's portalIn says attack
  const a = await enter("pg-a", hb.code, PORT, { from: ha.code, side: "W", how: "attack" });
  const sa = await seatOf(a);
  assert.equal(refusalKey(sa), null);
  a.send({ t: "I", tick: t0 + 1, codes: new Array(30).fill(0) });
  const bk = await waitFor(k, (m) => m.t === "BACK" && m.seat === sa.seat, 3000);
  assert.ok(bk, "no BACK for a");
  const px = await waitFor(k, (m) => m.t === "X" && m.seat === sa.seat);
  const p = insideOf(hb.map, "W").portal;
  assert.ok(px, "the peer got no portalIn for a");
  assert.deepEqual(px.c, { k: "portalIn", x: p[0], y: p[1], how: "attack" });
  assert.equal(px.tick, bk.from, "the portalIn is not on a's in tick");
  const ax = await waitFor(a, (m) => m.t === "X" && m.seat === sa.seat && m.c.k === "portalIn");
  assert.ok(ax && ax.tick === bk.from, "a got no portalIn on its in tick");
  // a client's own portalIn (to grant itself transit) goes nowhere
  const n0 = k.msgs.filter((m) => m.t === "X").length;
  const cmds0 = (await debugRoom(hb.code, PORT)).cmds;
  a.send({ t: "X", tick: bk.from + 2, c: { k: "portalIn", x: p[0], y: p[1], how: "transit" } });
  await sleep(200);
  assert.equal(k.msgs.filter((m) => m.t === "X").length, n0, "a client's portalIn was forwarded");
  assert.deepEqual((await debugRoom(hb.code, PORT)).cmds, cmds0, "a client's portalIn was archived");
  // nor as the owner's command
  const owner = await client("pg-b", PORT);
  owner.send({ t: "XC", code: hb.code, c: { k: "portalIn", x: p[0], y: p[1], how: "transit" } });
  const no = await waitFor(owner, (m) => m.t === "XC");
  assert.equal(no && no.ok, false, "the owner's portalIn was taken");
  // the page cannot stamp one either
  const net = createRelayNet({ url: "ws://127.0.0.1:" + PORT + "/room", id: "pg-x", rulesHex: RULES_HEX, WebSocket });
  nets.push(net);
  assert.equal(net.sendCmd({ k: "portalIn", x: 0, y: 0, how: "transit" }), false);
  for (const c of [a, k, owner]) await closeC(c);
});

// ---------------------------------------------------------------- the map
test("map shows only known", async () => {
  const PORT = 8969;
  await startRelay(PORT, { PAC_RESUME_MS: "60000", PAC_TRANSIT_FEE: "0", PAC_ATTACK_COOL: "30000" });
  const A = "mp-a-0a1b2c", B = "mp-b-secret-9f8e7d";
  const ha = await homeOf(A, PORT);
  const hb = await ownMaze(B, PORT);
  const others = [];
  for (let i = 0; i < 6; i++) others.push(await homeOf("mp-o" + i, PORT));
  await fund(A, ha, PORT, FEE);
  const a = await enter(A, hb.code, PORT, { from: ha.code, side: "W", how: "transit", fee: FEE });
  const s = await seatOf(a);
  assert.equal(refusalKey(s), null);
  // the entry pushes the map
  const pushed = await waitT(a, "map");
  assert.ok(pushed, "no map pushed on the entry");
  const n = a.msgs.length;
  a.send({ t: "map" });
  const m = await waitFor(a, (x) => x.t === "map" && a.msgs.indexOf(x) >= n);
  assert.ok(m, "no map answer");
  assert.deepEqual(m.here, { x: hb.x, y: hb.y });
  const sq = (x, y) => m.squares.find((q) => q.x === x && q.y === y);
  assert.equal(m.squares.length, 3, "a knows more than its own, b's and the market: " + JSON.stringify(m.squares));
  assert.equal(sq(ha.x, ha.y).whose, "mine");
  assert.equal(sq(hb.x, hb.y).whose, "foreign");
  assert.ok(sq(hb.x, hb.y).label.length > 0);
  const near = (h) => [ha, hb].some((k) => Math.abs(k.x - h.x) + Math.abs(k.y - h.y) === 1);
  // Market T4: the grid also holds (1,-1), grown on the way to the market spot;
  // the market's (2,0) existing neighbours are fog too: (1,-1), (2,-1)
  const want = [...others.filter(near).map((h) => h.x + "," + h.y), "1,-1", "2,-1"].sort();
  assert.ok(want.length > 0, "no square next to a or b");
  assert.deepEqual(m.fog.map((f) => f.x + "," + f.y).sort(), want, "the fog is not the unknown neighbours");
  for (const f of m.fog) assert.deepEqual(Object.keys(f).sort(), ["x", "y"], "the fog tells more than a place");
  assert.ok(!a.raw.some((x) => x.includes(B)), "b's CID reached a");
  await closeC(a);
});

test("map pushes on owner change", async () => {
  const PORT = 8970;
  await startRelay(PORT, { PAC_RESUME_MS: "60000", PAC_TRANSIT_FEE: "0", PAC_ATTACK_COOL: "30000" });
  const ha = await homeOf("mo-a", PORT);
  const hb = await ownMaze("mo-b", PORT);
  await homeOf("mo-c", PORT);
  const lobby = await client("mo-a", PORT);     // a, online in the lobby
  lobby.send({ t: "home" });
  assert.ok(await waitT(lobby, "home"));
  await fund("mo-a", ha, PORT, FEE);
  const a = await enter("mo-a", hb.code, PORT, { from: ha.code, side: "W", how: "transit", fee: FEE });
  assert.equal(refusalKey(await seatOf(a)), null);
  assert.ok(await waitT(lobby, "map"), "a's other socket got no map on the entry");
  a.send({ t: "leave" });
  await closeC(a);
  await sleep(250);
  const before = lobby.msgs.filter((m) => m.t === "map").length;
  const label0 = lobby.msgs.filter((m) => m.t === "map").pop().squares
    .find((q) => q.x === hb.x && q.y === hb.y).label;
  // c attacks b's maze and takes it (an owner outcome for its seat)
  const k = await enter("mo-c", hb.code, PORT, { how: "attack" });
  const sk = await bundleOf(k);
  assert.ok(sk);
  const k0 = await firstTick(k, sk);
  k.send({ t: "I", tick: k0, codes: new Array(10).fill(0) });
  await sleep(60);
  k.send({ t: "O", tick: k0 + 5, r: { k: "owner", seat: sk.seat }, h: 9 });
  assert.ok(await waitFor(k, (m) => m.t === "owned" && m.code === hb.code), "c did not take b's maze");
  const m = await waitFor(lobby, (x) => x.t === "map" && lobby.msgs.filter((y) => y.t === "map").indexOf(x) >= before);
  assert.ok(m, "a got no map when a square it knows changed owner");
  const q = m.squares.find((x) => x.x === hb.x && x.y === hb.y);
  assert.equal(q.whose, "foreign");
  assert.notEqual(q.label, label0, "the new map still shows the old owner");
  assert.ok(!lobby.raw.some((x) => x.includes("mo-c") || x.includes("mo-b")), "a CID reached a");
  for (const c of [k, lobby]) await closeC(c);
});

// ---------------------------------------------------------------- R14
test("owner's truceOff with code from outside the room", async () => {
  const PORT = 8971;
  await startRelay(PORT, { PAC_RESUME_MS: "60000", PAC_TRANSIT_FEE: "0", PAC_ATTACK_COOL: "30000" });
  const ha = await homeOf("tc-a", PORT);
  const hb = await ownMaze("tc-b", PORT);
  await homeOf("tc-c", PORT);
  await fund("tc-a", ha, PORT, FEE);
  const a = await enter("tc-a", hb.code, PORT, { from: ha.code, side: "W", how: "transit", fee: FEE });
  const sa = await seatOf(a);
  assert.equal(refusalKey(sa), null);
  const t0 = await firstTick(a, sa);
  a.send({ t: "I", tick: t0, codes: new Array(30).fill(0) });
  await sleep(100);
  const ownerSeat = (await debugRoom(hb.code, PORT)).ownerSeat;
  assert.ok(Number.isInteger(ownerSeat));
  // b is not in its room: its lobby socket names the room by code; a forged
  // seat on the message is not the stamp
  const b = await client("tc-b", PORT);
  b.send({ t: "XC", code: hb.code, seat: sa.seat, c: { k: "truceOff", seat: sa.seat } });
  /* final review (fix 2): a is the truceOff's target and the only live
     seat — it never carries its own truceOff; the relay stamps it itself
     (as a portalIn), still with the owner's seat */
  const xr = await waitFor(a, (m) => m.t === "X" && m.c && m.c.k === "truceOff");
  assert.ok(xr, "the relay did not stamp the owner's truceOff");
  assert.equal(xr.seat, ownerSeat, "the truceOff is not stamped with the owner's seat");
  assert.deepEqual(xr.c, { k: "truceOff", seat: sa.seat });
  assert.equal(a.msgs.some((m) => m.t === "XR"), false, "the target seat got its own truceOff to carry");
  // anyone else naming the code is refused
  const c = await client("tc-c", PORT);
  c.send({ t: "XC", code: hb.code, c: { k: "truceOff", seat: sa.seat } });
  const no = await waitFor(c, (m) => m.t === "XC");
  assert.equal(no && no.ok, false, "a stranger's XC with code was taken");
  const nx = await client("tc-b", PORT);
  nx.send({ t: "XC", code: "MAZE-NOPE", c: { k: "truceOff", seat: 1 } });
  assert.equal((await waitFor(nx, (m) => m.t === "XC")).ok, false, "an XC for no room was taken");
  for (const x of [a, b, c, nx]) await closeC(x);
});

// fix round 1: a non-attack mode needs a portal — a client cannot grant
// itself transit (the relay's mode is always the world's portalIn mode)
test("no self-granted transit: a non-attack via without a portal is refused", async () => {
  const PORT = 8972;
  await startRelay(PORT, { PAC_RESUME_MS: "60000", PAC_TRANSIT_FEE: "0", PAC_ATTACK_COOL: "30000" });
  const ha = await homeOf("sg-a", PORT);
  const hb = await ownMaze("sg-b", PORT);
  const lobby = await client("sg-b", PORT);     // b, online in the lobby
  lobby.send({ t: "home" });
  assert.ok(await waitT(lobby, "home"));
  // a attacks and leaves: its cool runs
  const k = await enter("sg-a", hb.code, PORT, { from: ha.code, side: "W", how: "attack" });
  assert.equal(refusalKey(await seatOf(k)), null);
  assert.ok(await waitT(lobby, "alert"));
  k.send({ t: "leave" });
  await closeC(k);
  await sleep(250);
  assert.equal(refusalKey(await seatOf(await enter("sg-a", hb.code, PORT, { how: "attack" }))),
               "refused.cool", "the attack started no cool");
  const alerts = lobby.msgs.filter((m) => m.t === "alert").length;
  // the cooled attacker claims a non-attack mode with no portal
  for (const via of [{ how: "transit" }, { how: "transit", fee: 0 }, { how: "enter" }, { how: "own" }]) {
    const c = await enter("sg-a", hb.code, PORT, via);
    const s = await seatOf(c);
    assert.equal(refusalKey(s), "refused.via", JSON.stringify(via) + " was not refused.via: " + JSON.stringify(s));
    await sleep(100);
    const d = await debugRoom(hb.code, PORT);
    assert.equal(d.играчи.filter((q) => q.готов).length, 0, "a refused via got a seat: " + JSON.stringify(d.играчи));
    await closeC(c);
  }
  // b into its own maze without a portal: refused the same way
  const o = await enter("sg-b", hb.code, PORT, { how: "own" });
  assert.equal(refusalKey(await seatOf(o)), "refused.via", "a portal-less own was not refused.via");
  await closeC(o);
  assert.equal(lobby.msgs.filter((m) => m.t === "alert").length, alerts, "a refused via raised an alert");
  await closeC(lobby);
});

// Task 12 (fix of concern 1): a square's room is built on the square's
// form, so /rooms names that form — the page enters or watches it by code
// on the room's map, not on the URL's (spec: by code "като днес")
test("rooms list carries the room's map", async () => {
  const PORT = 8973;
  await startRelay(PORT, { PAC_RESUME_MS: "60000", PAC_TRANSIT_FEE: "0", PAC_ATTACK_COOL: "30000" });
  await homeOf("rm-a", PORT);
  const hb = await ownMaze("rm-b", PORT);
  assert.ok(hb.map, "the home square has no form");
  const row = (await roomsList(PORT)).find((x) => x.code === hb.code);
  assert.ok(row, "the owned maze is not listed");
  assert.equal(row.kind, "owned");
  assert.equal(row.map, hb.map, "the row does not carry the square's form");
});

// Final fix 3: a square's room that /rooms does not list (a starter, a
// grey square, a live conquest room) still names its map by code — one
// small request, map name only, never a CID; no map for an unknown code
const roomMap = async (code, port) =>
  (await fetch("http://127.0.0.1:" + port + "/room-map?code=" + encodeURIComponent(code))).json();
test("an unlisted square code answers its map", async () => {
  const PORT = 8994;
  await startRelay(PORT, { PAC_RESUME_MS: "60000", PAC_TRANSIT_FEE: "0", PAC_ATTACK_COOL: "30000" });
  const ha = await homeOf("um-a", PORT);
  assert.ok(ha.map, "the home square has no form");
  assert.equal((await roomsList(PORT)).some((x) => x.code === ha.code), false, "a cold starter is not listed");
  assert.deepEqual(await roomMap(ha.code, PORT), { code: ha.code, map: ha.map }, "a cold starter");
  const o = await openStarter("um-a", ha, PORT);
  assert.ok(await waitT(o, "welcome"));
  assert.equal((await roomsList(PORT)).some((x) => x.code === ha.code), false, "a conquest room is not listed");
  const live = await roomMap(ha.code + "@2", PORT);
  assert.deepEqual(live, { code: ha.code, map: ha.map }, "a live conquest room (the seat tail dropped)");
  assert.equal(JSON.stringify(live).includes("um-a"), false, "never a CID");
  assert.deepEqual(await roomMap("MAZE-NOPE0000", PORT), { code: "MAZE-NOPE0000" }, "unknown: no map");
  assert.deepEqual(await roomMap("", PORT), { code: "" }, "no code: no map");
  await closeC(o);
});
