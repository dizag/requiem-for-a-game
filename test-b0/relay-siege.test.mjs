// relay-siege.test.mjs — siege Task 18: the relay's rooms of conquered
// mazes (siege spec §7.2, net §6.3а, §6.5, §6.8).
//  1. an owned room is never wiped when empty: it sleeps on its last snap
//     with SIEGE_SEATS seats, an attacker wakes it, the owner's MY MAZE
//     reopens it;
//  2. /rooms lists it as {code, kind:"owned", owner, attackers};
//  3. a non-owner seat entry sends {t:"alert", code, n} to every socket of
//     the owner's CID (lobby and another room);
//  4. an accepted owner outcome moves the maze: {t:"lost", code} to the
//     old CID, {t:"owned", code} to the new one, the old owner with no maze
//     left gets a new starter (new seed, new code, phase A);
//  5. ATTACK_COOL: a dead (exited) attacker is refused with refused.cool
//     for 30 s, keyed by CID; after it a normal entry.
// Own relays on PORT 8861 (ATTACK_COOL as coded), 8862 (PAC_ATTACK_COOL
// 600 ms) and 8863 (a dropped seat is cut after PAC_LAG_CUT 400 ms and
// expires PAC_AWAY_MS 1500 ms later), killed by PID.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { splitBundle, replayBundle } from "../src/adapters/net-relay/catchup.js";
import { createRelayNet } from "../src/adapters/net-relay/relay-net.js";
import { t as tr } from "../src/lang/index.js";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { WebSocket } = require("ws");
const PacCore = require(path.join(ROOT, "pacman-core.js"));
const Core = await import("./fixtures/core.mjs");
const { SIEGE_SEATS, ATTACK_COOL: COOL_DEFAULT } = await import("../src/plugins/siege/index.js");
// owner 2026-11-29: the wait is off by default (siege.attackCool 0, the
// spawn shield instead); these relays set it to the old 30 s by
// PAC_ATTACK_COOL so the mechanism stays pinned
const ATTACK_COOL = 30000;

const PORT = 8861, PORT_C = 8862, PORT_X = 8863;
const RULES_HEX = (Core.sessionHash(Core.loadPlugins(Core.STD_PLUGINS)) >>> 0)
  .toString(16).padStart(8, "0");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CQ = { mode: "conquest" };
const SHORT_COOL = 600;
const X_CUT = 400, X_AWAY = 1500;

const relays = [];
function startRelay(port, env) {
  const p = spawn(process.execPath, ["net-server.js"], {
    cwd: ROOT, env: { ...process.env, PAC_DEBUG_OPEN: "1", PAC_PORT: String(port), ...env },
    stdio: ["ignore", "pipe", "pipe"] });
  relays.push(p);
  return new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error("relay did not start")), 8000);
    p.stdout.on("data", (b) => {
      if (String(b).includes("HOST SERVER")) { clearTimeout(to); res(p); }
    });
    p.on("exit", (c) => { clearTimeout(to); rej(new Error("relay exited " + c)); });
  });
}
const socks = [];
before(async () => {
  await startRelay(PORT, { PAC_ATTACK_COOL: String(ATTACK_COOL) });
  await startRelay(PORT_C, { PAC_ATTACK_COOL: String(SHORT_COOL) });
  await startRelay(PORT_X, { PAC_LAG_CUT: String(X_CUT), PAC_AWAY_MS: String(X_AWAY),
                             PAC_ATTACK_COOL: String(ATTACK_COOL) });
});
after(() => {
  for (const c of socks) { try { c.ws.terminate(); } catch (e) {} }
  for (const p of relays) { p.removeAllListeners("exit"); p.kill("SIGKILL"); }
});

function client(id, port) {
  return new Promise((res, rej) => {
    const c = { msgs: [], ws: new WebSocket("ws://127.0.0.1:" + (port || PORT) + "/room") };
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
const debugRoom = async (code, port) => {
  const d = await (await fetch("http://127.0.0.1:" + (port || PORT) + "/debug?room=" + code + "&n=0")).json();
  return d.стаи[0];
};
const roomsList = async (port) =>
  (await fetch("http://127.0.0.1:" + (port || PORT) + "/rooms")).json();
const closeC = (c) => new Promise((res) => {
  if (c.ws.readyState !== 1) { res(); return; }
  c.ws.once("close", res); c.ws.close();
});
const mazeCode = (cid) =>
  "MAZE-" + PacCore.fnv1a(String(cid)).toString(16).padStart(8, "0").toUpperCase();
const JOIN = { proto: 1, rules: RULES_HEX };

async function homeOf(cid, port) {
  const h = await client(cid, port);
  h.send({ t: "home" });
  const m = await waitT(h, "home");
  await closeC(h);
  return m;
}
// the owned world's snap (1 seat, as the conquest room is): what the
// steward of a won MY MAZE sends
function ownedSnap(seed) {
  const w = Core.createWorld({ seed, nHeroes: 1, mode: "conquest", owned: true });
  for (let t = 0; t < 5; t++) w.stepTick([0]);
  return { data: JSON.parse(w.serialize()), hash: w.wireHash() >>> 0 };
}
/* A CID wins its MY MAZE (conquest create on its own code, the win as O),
   its steward sends the owned snap, then it leaves: the maze is owned and
   its room is empty. */
async function ownMaze(cid, nick, port) {
  const { seed } = await homeOf(cid, port);
  const code = mazeCode(cid);
  const o = await client(cid, port);
  o.send({ t: "create", room: code, conquest: true, nick, ...JOIN, worldOpts: CQ });
  assert.ok(await waitT(o, "welcome"), "no welcome for MY MAZE");
  o.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });
  await sleep(60);
  o.send({ t: "O", tick: 5, r: { k: "conquered" }, h: 7 });
  assert.ok(await waitT(o, "owned"), "the win was not accepted");
  const s = ownedSnap(seed);
  o.send({ t: "snap", tick: 5, h: s.hash, data: s.data });
  await sleep(200);
  assert.equal(o.msgs.some((m) => m.t === "snapRefused"), false, "the owned snap was refused");
  o.send({ t: "leave" });
  await sleep(250);
  return { code, seed, snap: s };
}
// an attacker's join: its seat bundle
async function attack(cid, code, port, nick) {
  const a = await client(cid, port);
  a.send({ t: "join", room: code, ...(nick ? { nick } : {}), ...JOIN });
  const b = await bundleOf(a);
  return { a, b };
}

test("owned room survives empty", async () => {
  const A = "cid-sg-alpha", B = "cid-sg-bravo";
  const { code } = await ownMaze(A, "ALPHA");
  let d = await debugRoom(code);
  assert.ok(d, "the owned room was wiped when empty");
  assert.equal(d.sleeping, true, "the empty owned room does not sleep");
  assert.equal(d.N, SIEGE_SEATS, "an owned room has SIEGE_SEATS seats");
  assert.ok(d.owner, "the sleeping room lost its owner");
  // an attacker wakes it on a seat that is not the owner's
  const { a, b } = await attack(B, code);
  assert.ok(b, "the attacker got no seat bundle: " + JSON.stringify(a.msgs.slice(-3)));
  assert.equal(b.N, SIEGE_SEATS);
  assert.notEqual(b.seat, 0, "the attacker got the owner's seat");
  // the bundle is a world the page can build: the owned maze, every seat
  const rw = Core.createWorld({ ...(b.worldOpts || {}), seed: b.seed, nHeroes: b.N,
                                plugins: Core.pluginsFor(b.plugins, Core.REGISTRY) });
  const rr = replayBundle(rw, splitBundle(b).bundle);
  assert.ok(rr.ok, rr.why);
  assert.equal(rw.mode, "owned");
  assert.equal(rw.heroes.length, SIEGE_SEATS);
  a.send({ t: "I", tick: 0, codes: new Array(6).fill(0) });
  await sleep(60);
  a.send({ t: "leave" });
  await sleep(250);
  d = await debugRoom(code);
  assert.ok(d && d.sleeping, "the owned room was wiped after the attacker left");
  // the owner's MY MAZE opens it again: a welcome of SIEGE_SEATS, no refusal
  const o = await client(A);
  o.send({ t: "create", room: code, conquest: true, ...JOIN, worldOpts: CQ });
  const w = await waitT(o, "welcome");
  assert.ok(w, "MY MAZE did not reopen: " + JSON.stringify(o.msgs.slice(-3)));
  assert.equal(w.N, SIEGE_SEATS);
  assert.equal(w.role, 0);
  assert.equal(o.msgs.some((m) => m.t === "refused" || m.t === "roomGone"), false);
  await closeC(o);
});

test("listed with attackers count", async () => {
  const C = "cid-sg-charlie", E = "cid-sg-echo";
  const { code } = await ownMaze(C, "CARA");
  const entry = async () => (await roomsList()).find((e) => e.code === code);
  assert.deepEqual(await entry(), { code, kind: "owned", owner: "CARA", attackers: 0 },
                   "the sleeping owned room is not listed");
  const { a, b } = await attack(E, code);
  assert.ok(b);
  assert.deepEqual(await entry(), { code, kind: "owned", owner: "CARA", attackers: 1 });
  // the owner inside is not an attacker
  const o = await client(C);
  o.send({ t: "join", room: code, ...JOIN });
  assert.ok(await bundleOf(o), "the owner did not get its seat");
  await sleep(100);
  assert.deepEqual(await entry(), { code, kind: "owned", owner: "CARA", attackers: 1 });
  // an unowned (phase A) MY MAZE stays private: not listed
  const P = "cid-sg-papa";
  const p = await client(P);
  p.send({ t: "create", room: mazeCode(P), conquest: true, ...JOIN, worldOpts: CQ });
  assert.ok(await waitT(p, "welcome"));
  assert.equal((await roomsList()).some((e) => e.code === mazeCode(P)), false);
  for (const c of [a, o, p]) await closeC(c);
});

test("alert reaches owner in lobby and other room", async () => {
  const D = "cid-sg-delta", F = "cid-sg-fox";
  const { code } = await ownMaze(D, "DORA");
  // the owner's tab in the lobby (home only) and another tab in a classic room
  const lobby = await client(D);
  lobby.send({ t: "home" });
  assert.ok(await waitT(lobby, "home"));
  const other = await client(D);
  other.send({ t: "create", room: "SGALRT", N: 2, ...JOIN });
  await sleep(150);
  const { a, b } = await attack(F, code);
  assert.ok(b);
  for (const [name, c] of [["lobby", lobby], ["other room", other]]) {
    const m = await waitT(c, "alert");
    assert.deepEqual(m, { t: "alert", code, n: 1 }, "no alert in the " + name);
  }
  assert.equal(a.msgs.some((m) => m.t === "alert"), false, "the attacker got the alert");
  // the owner's own entry is not an attack
  lobby.msgs.length = 0;
  const o = await client(D);
  o.send({ t: "join", room: code, ...JOIN });
  assert.ok(await bundleOf(o));
  await sleep(200);
  assert.equal(lobby.msgs.some((m) => m.t === "alert"), false, "the owner's entry alerted");
  for (const c of [a, o, lobby, other]) await closeC(c);
});

test("handover moves ownership, loser gets starter", async () => {
  const L = "cid-sg-lima", G = "cid-sg-golf";
  const { code } = await ownMaze(L, "LIMA");
  await ownMaze(G, "GOLF");                    // G owns its own maze already
  const homeL = await homeOf(L);
  assert.equal(homeL.owned, true);
  const lobby = await client(L);
  lobby.send({ t: "home" });
  assert.ok(await waitT(lobby, "home"));
  // G attacks L's maze and the core gives it the maze: owner -> G's seat
  const { a, b } = await attack(G, code, PORT, "GOLF");
  assert.ok(b);
  a.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });
  await sleep(60);
  a.send({ t: "O", tick: 5, r: { k: "owner", seat: b.seat }, h: 9 });
  const own = await waitFor(a, (m) => m.t === "owned" && m.code === code);
  assert.ok(own, "the new owner got no owned with the code");
  assert.deepEqual(await waitT(lobby, "lost"), { t: "lost", code }, "the old owner got no lost");
  const d = await debugRoom(code);
  assert.equal(d.ownerSeat, b.seat, "the owner seat did not move");
  assert.ok(d.owner);
  const e = (await roomsList()).find((x) => x.code === code);
  assert.equal(e && e.owner, "GOLF");
  // the loser had no other maze: a new starter (new seed and code, phase A)
  const after = await homeOf(L);
  assert.equal(after.owned, undefined, "the loser still owns");
  assert.equal("snap" in after, false);
  assert.notEqual(after.seed, homeL.seed, "the starter seed is the old one");
  assert.ok(/^MAZE-/.test(after.code) && after.code !== code, "no new starter code");
  // its new starter is a phase A maze of one seat, private
  const n = await client(L);
  n.send({ t: "create", room: after.code, conquest: true, ...JOIN, worldOpts: CQ });
  const wn = await waitT(n, "welcome");
  assert.ok(wn, "the new starter did not open");
  // world-map R4 (rulings.md): a starter room has SIEGE_SEATS seats from creation
  assert.equal(wn.N, SIEGE_SEATS);
  assert.equal(wn.owned, undefined);
  await closeC(n);
  // G owns two mazes now: its own MY MAZE is still owned
  assert.equal((await homeOf(G)).owned, true);
  // the maze keeps G as owner when empty; L may attack it, not on G's seat
  a.send({ t: "leave" });
  await sleep(250);
  const dd = await debugRoom(code);
  assert.ok(dd && dd.sleeping);
  assert.equal(dd.ownerSeat, b.seat);
  const back = await attack(L, code);
  assert.ok(back.b, "the old owner cannot attack its lost maze");
  assert.notEqual(back.b.seat, b.seat, "the old owner got the new owner's seat");
  for (const c of [lobby, back.a]) await closeC(c);
});

test("cool refuses re-entry for 30 s", async () => {
  assert.equal(COOL_DEFAULT, 0, "off by default (owner 2026-11-29)");
  const H = "cid-sg-hotel", K = "cid-sg-kilo", M = "cid-sg-mike";
  const { code } = await ownMaze(H, "HOTEL");
  const k1 = await attack(K, code);
  assert.ok(k1.b);
  k1.a.send({ t: "I", tick: 0, codes: new Array(6).fill(0) });
  await sleep(60);
  k1.a.send({ t: "leave" });                   // a voluntary exit counts as death
  await sleep(200);
  const k2 = await client(K);
  k2.send({ t: "join", room: code, ...JOIN });
  const ref = await refusalOf(k2);
  assert.ok(ref, "the dead attacker was let in again");
  assert.equal(ref.t, "refused");
  assert.equal(ref.key, "refused.cool");
  assert.ok(ref.args && ref.args.ms > ATTACK_COOL - 5000 && ref.args.ms <= ATTACK_COOL,
            "the cool is not 30 s: " + JSON.stringify(ref.args));
  assert.equal(k2.msgs.some((m) => m.t === "C" && !m.refused), false);
  // keyed by CID: another attacker enters; the owner's peaceful exit was no death
  const m1 = await attack(M, code);
  assert.ok(m1.b, "another CID was refused");
  m1.a.send({ t: "I", tick: 0, codes: new Array(6).fill(0) });
  const o = await client(H);
  o.send({ t: "join", room: code, ...JOIN });
  const ob = await bundleOf(o);
  assert.ok(ob, "the owner was cooled after a peaceful exit");
  assert.equal(ob.seat, 0);
  o.send({ t: "I", tick: ob.C | 0, codes: new Array(4).fill(0) });   // the owner plays
  await sleep(150);
  // the owner leaves while an attacker is in (eaten): the same 30 s (spec §2.2)
  o.send({ t: "leave" });
  await sleep(200);
  const o2 = await client(H);
  o2.send({ t: "join", room: code, ...JOIN });
  const oref = await refusalOf(o2);
  assert.equal(oref && oref.key, "refused.cool", "the owner who left under attack was let in");
  for (const c of [m1.a, k2, o2]) await closeC(c);

  // after the cool: a normal entry (relay with a short cool)
  const H2 = "cid-sg-hotel2", K2 = "cid-sg-kilo2", M2 = "cid-sg-mike2";
  const { code: code2 } = await ownMaze(H2, "HOTEL2", PORT_C);
  const keep = await attack(M2, code2, PORT_C);          // keeps the room live
  assert.ok(keep.b);
  keep.a.send({ t: "I", tick: 0, codes: new Array(30).fill(0) });
  const kk = await attack(K2, code2, PORT_C);
  assert.ok(kk.b);
  await sleep(100);
  kk.a.send({ t: "I", tick: (kk.b.C | 0), codes: new Array(10).fill(0) });
  await sleep(100);
  kk.a.send({ t: "leave" });
  await sleep(80);
  const r1 = await client(K2, PORT_C);
  r1.send({ t: "join", room: code2, ...JOIN });
  assert.equal((await refusalOf(r1)).key, "refused.cool");
  await sleep(SHORT_COOL + 100);
  const again = await attack(K2, code2, PORT_C);
  assert.ok(again.b, "no entry after the cool: " + JSON.stringify(again.a.msgs.slice(-3)));
  assert.notEqual(again.b.seat, 0);
  for (const c of [keep.a, r1, again.a]) await closeC(c);
});

/* Siege answers В4 (spec): the cool counts from the death. A page that
   leaves after its hero died says how long ago: {t:"leave", dead: ms}; the
   relay counts ATTACK_COOL from now − min(dead, DEAD_MAX_MS). A bogus dead
   (not a finite number >= 0) is ignored; a huge one is clamped. */
const DEAD_MAX = 10000;         // net-server.js DEAD_MAX_MS
// an attacker of `code` plays a little, then leaves with `extra`; its
// re-entry is refused: the refusal and the ms the cool should have left
async function leaveAndRetry(cid, code, extra) {
  const k = await attack(cid, code);
  assert.ok(k.b, "the attacker got no seat");
  k.a.send({ t: "I", tick: k.b.C | 0, codes: new Array(6).fill(0) });
  await sleep(60);
  const t0 = Date.now();
  k.a.send({ t: "leave", ...extra });
  await sleep(200);
  const k2 = await client(cid);
  k2.send({ t: "join", room: code, ...JOIN });
  const ref = await refusalOf(k2);
  const spent = Date.now() - t0;
  await closeC(k2);
  return { ref, spent };
}
function coolNear(ref, want, what) {
  assert.ok(ref, what + ": the attacker was let in again");
  assert.equal(ref.key, "refused.cool", what);
  const ms = ref.args && ref.args.ms;
  assert.ok(Math.abs(ms - want) <= 300, what + ": ms " + ms + ", want ≈ " + want);
}

/* The relay's cap and the page's auto-exit are one contract kept in two
   files: the page leaves DEATH_EXIT_MS after the death and says dead ≈
   that; the relay clamps dead to DEAD_MAX_MS. The cap must be above the
   exit (else a real death is cut short), and this test's DEAD_MAX must be
   the relay's. Read from the sources (net-server.js is a script). */
test("DEAD_MAX_MS stays above the page's DEATH_EXIT_MS", () => {
  const fs = require("node:fs");
  const num = (file, name) => {
    const m = fs.readFileSync(path.join(ROOT, file), "utf8").match(new RegExp("const " + name + " = (\\d+);"));
    assert.ok(m, name + " not found in " + file);
    return +m[1];
  };
  const cap = num("net-server.js", "DEAD_MAX_MS"), exit = num("src/app/loop.js", "DEATH_EXIT_MS");
  assert.ok(cap > exit, "DEAD_MAX_MS " + cap + " is not above DEATH_EXIT_MS " + exit);
  assert.equal(DEAD_MAX, cap, "the test's DEAD_MAX is not net-server.js DEAD_MAX_MS");
});

test("cool counts from the death: leave with dead", async () => {
  const H = "cid-sg-oscar", K = "cid-sg-papa", M = "cid-sg-quebec";
  const { code } = await ownMaze(H, "OSCAR");
  const keep = await attack(M, code);                    // keeps the room live
  keep.a.send({ t: "I", tick: keep.b.C | 0, codes: new Array(30).fill(0) });
  const D = 6000;
  const { ref, spent } = await leaveAndRetry(K, code, { dead: D });
  coolNear(ref, ATTACK_COOL - D - spent, "dead " + D);
  await closeC(keep.a);
});

test("a bogus dead does not shorten the wait past DEAD_MAX_MS", async () => {
  const H = "cid-sg-romeo", M = "cid-sg-sierra";
  const { code } = await ownMaze(H, "ROMEO");
  const keep = await attack(M, code);
  keep.a.send({ t: "I", tick: keep.b.C | 0, codes: new Array(60).fill(0) });
  const cases = [["cid-sg-tango", 1e9, ATTACK_COOL - DEAD_MAX],
                 ["cid-sg-uniform", -5, ATTACK_COOL],
                 ["cid-sg-victor", "x", ATTACK_COOL]];
  for (const [cid, dead, want] of cases) {
    const { ref, spent } = await leaveAndRetry(cid, code, { dead });
    coolNear(ref, want - spent, "dead " + JSON.stringify(dead));
  }
  // the relay still serves: a fresh CID enters
  const w = await attack("cid-sg-whiskey", code);
  assert.ok(w.b, "the relay stopped serving after a bogus dead");
  for (const c of [keep.a, w.a]) await closeC(c);
});

test("an attacker leaving alive is cooled from the leave", async () => {
  const H = "cid-sg-xray", K = "cid-sg-yankee", M = "cid-sg-zulu";
  const { code } = await ownMaze(H, "XRAY");
  const keep = await attack(M, code);
  keep.a.send({ t: "I", tick: keep.b.C | 0, codes: new Array(30).fill(0) });
  const { ref, spent } = await leaveAndRetry(K, code, {});
  coolNear(ref, ATTACK_COOL - spent, "no dead");
  await closeC(keep.a);
});

test("an eaten owner waits even after the attackers left", async () => {
  // owner and attacker in; the attacker leaves first, then the owner leaves
  // with dead: it was eaten, so it is cooled though nobody attacks now
  const run = async (H, K, nick, extra) => {
    const { code } = await ownMaze(H, nick);
    const k = await attack(K, code);
    assert.ok(k.b);
    k.a.send({ t: "I", tick: k.b.C | 0, codes: new Array(30).fill(0) });
    const o = await client(H);
    o.send({ t: "join", room: code, ...JOIN });
    const ob = await bundleOf(o);
    assert.ok(ob, "the owner did not get in");
    assert.equal(ob.seat, 0);
    o.send({ t: "I", tick: ob.C | 0, codes: new Array(10).fill(0) });
    await sleep(100);
    k.a.send({ t: "leave" });
    await sleep(150);
    const t0 = Date.now();
    o.send({ t: "leave", ...extra });
    await sleep(200);
    const o2 = await client(H);
    o2.send({ t: "join", room: code, ...JOIN });
    const got = await waitFor(o2, (m) => m.t === "refused" || m.t === "C");
    const spent = Date.now() - t0;
    for (const c of [k.a, o2]) await closeC(c);
    return { got, spent };
  };
  const { got: eaten, spent } = await run("cid-sg-amber", "cid-sg-beryl", "AMBER", { dead: 3000 });
  assert.equal(eaten && eaten.key, "refused.cool", "the eaten owner was let in: " + JSON.stringify(eaten && [eaten.t, eaten.key]));
  coolNear(eaten, ATTACK_COOL - 3000 - spent, "eaten owner");
  // the peaceful owner leave (no dead, no attackers in) is still no cool
  const { got: calm } = await run("cid-sg-coral", "cid-sg-delta", "CORAL", {});
  assert.ok(calm && calm.t === "C" && !calm.refused,
            "the owner was cooled after a peaceful exit: " + JSON.stringify(calm && [calm.t, calm.key]));
  // owner 2026-11-29: killed by its own bomb (self), nobody attacking: no cool
  const { got: own } = await run("cid-sg-ember", "cid-sg-flint", "EMBER", { dead: 3000, self: true });
  assert.ok(own && own.t === "C" && !own.refused,
            "the owner was cooled after its own bomb: " + JSON.stringify(own && [own.t, own.key]));
});

/* Siege answers В4, fix round 1: a seat whose connection drops is cut
   after LAG_CUT and goes out AWAY_MS later (expireAway). An attacker's
   cool counts from that expiry (the hero dies then), not from the cut; an
   owner whose seat expires with no attackers in is not cooled (no death
   by an attacker). */
test("an expired attacker is cooled from the expiry; a peaceful owner is not", async () => {
  const H = "cid-sg-echo", K = "cid-sg-fox", M = "cid-sg-golf";
  const { code } = await ownMaze(H, "ECHO", PORT_X);
  const keep = await attack(M, code, PORT_X);              // keeps the room live
  assert.ok(keep.b);
  keep.a.send({ t: "I", tick: keep.b.C | 0, codes: new Array(200).fill(0) });
  const k = await attack(K, code, PORT_X);
  assert.ok(k.b);
  k.a.send({ t: "I", tick: k.b.C | 0, codes: new Array(10).fill(0) });
  await sleep(100);
  const tDrop = Date.now();
  k.a.ws.terminate();                                      // a drop, not a leave
  await sleep(X_CUT + X_AWAY + 400);
  const tExp = tDrop + X_CUT + X_AWAY;                     // the expiry moment
  const k2 = await client(K, PORT_X);
  k2.send({ t: "join", room: code, ...JOIN });
  const ref = await refusalOf(k2);
  coolNear(ref, ATTACK_COOL - (Date.now() - tExp), "expired attacker");
  for (const c of [keep.a, k2]) await closeC(c);

  // the owner alone in its maze drops and its seat expires: no cool
  const H2 = "cid-sg-hazel";
  const { code: code2 } = await ownMaze(H2, "HAZEL", PORT_X);
  const o = await client(H2, PORT_X);
  o.send({ t: "join", room: code2, ...JOIN });
  const ob = await bundleOf(o);
  assert.ok(ob, "the owner did not get in");
  o.send({ t: "I", tick: ob.C | 0, codes: new Array(10).fill(0) });
  await sleep(100);
  o.ws.terminate();
  await sleep(X_CUT + X_AWAY + 400);
  const o2 = await client(H2, PORT_X);
  o2.send({ t: "join", room: code2, ...JOIN });
  const got = await waitFor(o2, (m) => m.t === "refused" || m.t === "C");
  assert.ok(got && got.t === "C" && !got.refused,
            "the owner was cooled after its seat expired in peace: " + JSON.stringify(got && [got.t, got.key]));
  await closeC(o2);
});

/* Final review (17 Nov), open nit: a seat already cut (pending, cut) that
   leaves with dead goes out through expireAway — the dead must still count.
   The owner is cut while the attacker plays, the attacker leaves alive,
   then the eaten owner leaves from its death screen with dead: it waits,
   though nobody attacks now, counted from the death. */
test("a cut seat that leaves with dead is cooled from the death", async () => {
  const H = "cid-sg-mango", K = "cid-sg-nectar";
  const { code } = await ownMaze(H, "MANGO", PORT_X);
  const o = await client(H, PORT_X);
  o.send({ t: "join", room: code, ...JOIN });
  const ob = await bundleOf(o);
  assert.ok(ob, "the owner did not get in");
  o.send({ t: "I", tick: ob.C | 0, codes: new Array(4).fill(0) });
  const k = await attack(K, code, PORT_X);
  assert.ok(k.b, "the attacker got no seat");
  let t = k.b.C | 0;
  const iv = setInterval(() => { k.a.send({ t: "I", tick: t, codes: new Array(4).fill(0) }); t += 4; }, 100);
  try {
    assert.ok(await waitT(o, "cut", 4000), "the silent owner was not cut");
  } finally { clearInterval(iv); }
  k.a.send({ t: "leave" });
  await sleep(150);
  const D = 3000, t0 = Date.now();
  o.send({ t: "leave", dead: D });
  await sleep(200);
  const o2 = await client(H, PORT_X);
  o2.send({ t: "join", room: code, ...JOIN });
  const got = await waitFor(o2, (m) => m.t === "refused" || m.t === "C");
  const spent = Date.now() - t0;
  assert.equal(got && got.key, "refused.cool",
               "the eaten, cut owner was let in: " + JSON.stringify(got && [got.t, got.key]));
  coolNear(got, ATTACK_COOL - D - spent, "cut owner with dead");
  for (const c of [k.a, o2]) await closeC(c);
});

/* Final review I2 (spec §2.2): the cool holds on {t:"resume"} too. A seat
   that went out (left) is a hole in r.free; a resume onto it is a BACK
   that would make a fresh entry with a shield — while its identity's
   ATTACK_COOL runs it is refused with refused.cool, as a join is. */
test("cool refuses a resume onto the seat that went out", async () => {
  const H = "cid-sg-india", K = "cid-sg-juliet", M = "cid-sg-lima";
  const { code } = await ownMaze(H, "INDIA");
  const keep = await attack(M, code);                    // keeps the room live
  assert.ok(keep.b);
  keep.a.send({ t: "I", tick: keep.b.C | 0, codes: new Array(30).fill(0) });
  const k1 = await attack(K, code);
  assert.ok(k1.b);
  const seat = k1.b.seat;
  k1.a.send({ t: "I", tick: k1.b.C | 0, codes: new Array(10).fill(0) });
  await sleep(100);
  k1.a.send({ t: "leave" });                             // out: the cool starts
  await sleep(200);
  const k2 = await client(K);
  k2.send({ t: "resume", room: code, seat, rules: RULES_HEX });
  const ref = await refusalOf(k2);
  assert.ok(ref, "no refusal of the resume: " + JSON.stringify(k2.msgs.map((m) => [m.t, m.seat, m.key])));
  assert.equal(ref.key, "refused.cool", "the cooled seat came back by resume: " +
               JSON.stringify(k2.msgs.slice(-2)));
  assert.ok(ref.args && ref.args.ms > ATTACK_COOL - 5000 && ref.args.ms <= ATTACK_COOL);
  assert.equal(k2.msgs.some((m) => m.t === "C" && !m.refused), false, "a bundle was sent");
  // the page shows the same line as for a refused join
  assert.equal(tr("refused.cool", ref.args), tr("refused.cool"));
  for (const c of [keep.a, k2]) await closeC(c);
});

/* Final review m3: the cool is keyed by CID, so a socket with no identity
   could attack and leave uncooled. A seat entry into an owned maze (join,
   or a BACK resume) without an id is refused with refused.noId, as home
   is; watching it needs no id. */
test("an owned maze refuses a seat entry with no id", async () => {
  const H = "cid-sg-oscar";
  const { code } = await ownMaze(H, "OSCAR");
  const n = await client(null);
  n.send({ t: "join", room: code, ...JOIN });
  const ref = await refusalOf(n);
  assert.equal(ref && ref.key, "refused.noId", "an id-less socket got a seat: " +
               JSON.stringify(n.msgs.slice(-2)));
  assert.equal(n.msgs.some((m) => m.t === "C" && !m.refused), false);
  const w = await client(null);
  w.send({ t: "join", room: code, watch: true, ...JOIN });
  assert.ok(await bundleOf(w, 2000), "an id-less watcher was refused");
  for (const c of [n, w]) await closeC(c);
});

/* Fix round 1 (I1): a won maze is an owned maze at once, while its owner
   still holds the tab. The steward's win snap (a conquest world, 1 hero)
   turns the live 1-seat room into the maze's room: the owner gets a fresh
   seat bundle of SIEGE_SEATS at the snap's net tick, seat 0, the same win
   world grown (clock kept); /rooms lists it as owned; an attacker enters
   and the owner is alerted. */
test("won room becomes owned while the owner stays", async () => {
  const W = "cid-sg-whiskey", X = "cid-sg-xray";
  const { seed } = await homeOf(W);
  const code = mazeCode(W);
  const o = await client(W);
  o.send({ t: "create", room: code, conquest: true, nick: "WHISKEY", ...JOIN, worldOpts: CQ });
  assert.ok(await waitT(o, "welcome"), "no welcome for MY MAZE");
  o.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });
  await sleep(60);
  o.send({ t: "O", tick: 5, r: { k: "conquered" }, h: 7 });
  assert.ok(await waitT(o, "owned"), "the win was not accepted");
  // still private before the win snap
  assert.equal((await roomsList()).some((e) => e.code === code), false);
  const w1 = Core.createWorld({ seed, nHeroes: 1, mode: "conquest" });
  for (let t = 0; t < 5; t++) w1.stepTick([0]);
  o.send({ t: "snap", tick: 5, h: w1.wireHash() >>> 0, data: JSON.parse(w1.serialize()) });
  const b = await waitFor(o, (m) => m.t === "C" && !m.refused && m.N === SIEGE_SEATS);
  assert.ok(b, "no owned bundle: " + JSON.stringify(o.msgs.slice(-3)));
  assert.equal(o.msgs.some((m) => m.t === "snapRefused"), false);
  assert.equal(b.seat, 0, "the owner left its seat");
  assert.equal(b.resumeAt, 6);
  assert.equal(b.fresh, 1);
  // the page's world from the bundle: the same win world, every seat, clock kept
  const rw = Core.createWorld({ ...(b.worldOpts || {}), seed: b.seed, nHeroes: b.N,
                                plugins: Core.pluginsFor(b.plugins, Core.REGISTRY) });
  const rr = replayBundle(rw, splitBundle(b).bundle);
  assert.ok(rr.ok, rr.why);
  assert.equal(rw.mode, "conquest");
  assert.equal(rw.tick, w1.tick, "the world's clock was reset");
  assert.equal(rw.heroes.length, SIEGE_SEATS);
  assert.deepEqual(rw.heroes.map((h) => h.alive),
                   [w1.heroes[0].alive, ...new Array(SIEGE_SEATS - 1).fill(false)]);
  // the old lock's late frame is dropped, the new lock's preload goes on
  o.send({ t: "I", tick: 9, codes: [0, 0, 0] });
  o.send({ t: "I", tick: b.C, codes: [0, 0, 0] });
  await sleep(100);
  const d = await debugRoom(code);
  assert.equal(d.N, SIEGE_SEATS);
  assert.equal(d.sleeping, false);
  // the one value the relay checks: its snap's hash is the page world's wireHash
  assert.ok(d.snap && Number.isInteger(d.snap.h), "no snap on the owned room");
  assert.equal(rw.wireHash() >>> 0, d.snap.h >>> 0,
               "the relay's snap hash is not the bundle world's wireHash");
  assert.deepEqual((await roomsList()).find((e) => e.code === code),
                   { code, kind: "owned", owner: "WHISKEY", attackers: 0 });
  const { a, b: ab } = await attack(X, code);
  assert.ok(ab, "the attacker got no seat: " + JSON.stringify(a.msgs.slice(-3)));
  assert.notEqual(ab.seat, 0);
  assert.deepEqual(await waitT(o, "alert"), { t: "alert", code, n: 1 }, "no alert");
  assert.deepEqual((await roomsList()).find((e) => e.code === code),
                   { code, kind: "owned", owner: "WHISKEY", attackers: 1 });
  for (const c of [a, o]) await closeC(c);
});

// the owner of a live MY MAZE wins it and its win snap swaps the room
// (siegeNow): the socket, the seat bundle of SIEGE_SEATS and the code
async function winLive(cid, nick, port) {
  const { seed } = await homeOf(cid, port);
  const code = mazeCode(cid);
  const o = await client(cid, port);
  o.send({ t: "create", room: code, conquest: true, nick, ...JOIN, worldOpts: CQ });
  assert.ok(await waitT(o, "welcome"), "no welcome for MY MAZE");
  o.send({ t: "I", tick: 0, codes: new Array(10).fill(0) });
  await sleep(60);
  o.send({ t: "O", tick: 5, r: { k: "conquered" }, h: 7 });
  assert.ok(await waitT(o, "owned"), "the win was not accepted");
  const w1 = Core.createWorld({ seed, nHeroes: 1, mode: "conquest" });
  for (let t = 0; t < 5; t++) w1.stepTick([0]);
  o.send({ t: "snap", tick: 5, h: w1.wireHash() >>> 0, data: JSON.parse(w1.serialize()) });
  const b = await waitFor(o, (m) => m.t === "C" && !m.refused && m.N === SIEGE_SEATS);
  assert.ok(b, "no owned bundle: " + JSON.stringify(o.msgs.slice(-3)));
  return { o, b, code };
}

/* Final review I1 (M-new-1): the old 1-seat lock's batch {tick: T-B+1,
   codes: B+D} starts at the swap tick once ~8 ticks (400 ms) passed from
   the snap to the bundle. It is not the new lock's preload (D codes) and
   must not end the swap: neither it nor the old lock's later batches may
   reach the new room's archive or its peers. */
test("old-lock batch at the swap tick after 400 ms stays dropped", async () => {
  const Q = "cid-sg-quebec";
  const { o, b, code } = await winLive(Q, "QUEBEC");
  const w = await client(Q);
  w.send({ t: "join", room: code, watch: true, ...JOIN });
  assert.ok(await bundleOf(w, 2000), "the watcher got no bundle");
  await sleep(450);                            // the old lock is 8+ ticks on
  const OLD = 5;                               // a code the new lock never sends
  o.send({ t: "I", tick: b.C, codes: new Array(11).fill(OLD) });       // T = C+7
  o.send({ t: "I", tick: b.C + 1, codes: new Array(11).fill(OLD) });   // T = C+8
  await sleep(100);
  o.send({ t: "I", tick: b.C, codes: [0, 0, 0] });                     // the preload
  o.send({ t: "I", tick: b.C, codes: new Array(4).fill(0) });          // after step C
  await sleep(150);
  const seen = w.msgs.filter((m) => m.t === "I");
  assert.ok(seen.length >= 1, "the new lock's frames never reached the watcher");
  assert.equal(seen.some((m) => m.codes.includes(OLD)), false,
               "an old-lock batch reached the new room: " + JSON.stringify(seen));
  const log = (await debugRoom(code)).последниКадри.filter((e) => e.t === "I");
  assert.equal(log.some((e) => e.tk === b.C + 1), false, "the old lock's later batch was archived");
  for (const c of [w, o]) await closeC(c);
});

/* Final review m1 (M-new-2): a socket that gets a new seat bundle on the
   same socket (giveSeat: the BACK after its own cut) starts a new lock at
   the bundle's C — the swap guard of siegeNow (which waited for a preload
   that never came) must not drop that lock's frames for SWAP_MS. */
test("a BACK on the swapped socket ends the swap guard", async () => {
  const P = "cid-sg-papa", R2 = "cid-sg-romeo";
  const { o, b, code } = await winLive(P, "PAPA");
  // the page never sends the preload: the guard stays up; an attacker plays
  const { a, b: ab } = await attack(R2, code);
  assert.ok(ab, "the attacker got no seat: " + JSON.stringify(a.msgs.slice(-3)));
  let t = ab.C | 0;
  const iv = setInterval(() => { a.send({ t: "I", tick: t, codes: new Array(4).fill(0) }); t += 4; }, 100);
  try {
    assert.ok(await waitT(o, "cut", 4000), "the silent owner was not cut");
    o.msgs.length = 0;
    o.send({ t: "resume", room: code, seat: b.seat, rules: RULES_HEX });
    const cb = await waitFor(o, (m) => m.t === "C" && m.seat === b.seat, 3000);
    assert.ok(cb && !cb.refused, "no BACK bundle: " + JSON.stringify(o.msgs.slice(-3)));
    assert.notEqual(cb.C, b.C);
    a.msgs.length = 0;
    o.send({ t: "I", tick: cb.C, codes: [0, 0, 0] });              // the new lock's preload
    const got = await waitFor(a, (m) => m.t === "I" && m.tick === cb.C, 1000);
    assert.ok(got, "the new lock's preload after BACK was dropped by the old swap guard");
  } finally { clearInterval(iv); }
  for (const c of [a, o]) await closeC(c);
});

/* Task 19 fix round 1 (net §6.4.5, §6.8; siege §7.3): a watcher of a
   sleeping owned maze (the commander from the lobby's WATCH) gets a bundle
   built from the stored snap at once: T0 = C = the snap's next tick, no
   tail, no open seat, no line — a frozen world, nothing for its feed to
   run. The room stays asleep. An XC sent then waits in the queue and
   rides the wake bundle of the next entry (carry, stamped at that tick);
   the watcher then gets the wake bundle too. */
test("watcher of sleeping maze gets frozen snap bundle", async () => {
  const A = "cid-sg-sierra", B = "cid-sg-tango";
  const { code } = await ownMaze(A, "SIERRA");
  let d = await debugRoom(code);
  assert.ok(d && d.sleeping, "the owned maze is not asleep");
  const w = await client(A);
  w.send({ t: "join", room: code, watch: true, ...JOIN });
  const b = await bundleOf(w, 2000);
  assert.ok(b, "a watcher of the sleeping maze got no bundle: " + JSON.stringify(w.msgs.slice(-3)));
  assert.equal(b.seat, undefined, "the watcher got a seat");
  assert.equal(b.N, SIEGE_SEATS);
  assert.equal(b.T0, b.C, "the sleep bundle has a tail");
  assert.deepEqual(b.out, [], "the sleep bundle opens a seat (its feed would run)");
  assert.deepEqual(b.tl, [], "the sleep bundle stages a seat event");
  assert.ok(b.tail.every((r) => r.length === 0), "the sleep bundle carries codes");
  const rw = Core.createWorld({ ...(b.worldOpts || {}), seed: b.seed, nHeroes: b.N,
                                plugins: Core.pluginsFor(b.plugins, Core.REGISTRY) });
  const rr = replayBundle(rw, splitBundle(b).bundle);
  assert.ok(rr.ok, rr.why);
  assert.equal(rw.mode, "owned");
  assert.equal(rw.heroes.length, SIEGE_SEATS);
  const st = await waitT(w, "steward");
  assert.deepEqual([st.seat, st.live], [-1, 0], "the watcher was not told the maze is empty");
  await sleep(300);
  d = await debugRoom(code);
  assert.ok(d && d.sleeping, "the watcher woke the sleeping maze");
  // the commander's XC while empty: queued, handed to the next entrant
  w.send({ t: "XC", c: { k: "test", tag: "asleep" } });
  await sleep(100);
  assert.equal(w.msgs.some((m) => m.t === "XC" && m.ok === false), false, "the XC was refused while asleep");
  const { a, b: wb } = await attack(B, code);
  assert.ok(wb, "the attacker got no wake bundle");
  assert.equal(wb.C, b.C, "the wake is not at the sleep bundle's tick");
  assert.ok(Array.isArray(wb.carry) && wb.carry.some((q) => q.c && q.c.tag === "asleep"),
            "the queued XC did not ride the wake bundle: " + JSON.stringify(wb.carry));
  const again = await waitFor(w, (m) => m.t === "C" && !m.refused && m !== b, 2000);
  assert.ok(again, "the watcher did not get the wake bundle");
  for (const c of [a, w]) await closeC(c);
});

/* Task 19 fix round 1 (M1, the page side): the adapter's WATCH on a
   sleeping owned maze resolves at once with the frozen bundle, says the
   maze is asleep (net.asleep, not a silent screen), runs no tick, and its
   commander cmd leaves as XC; the next entry's wake restarts the watcher
   from the wake bundle (onResume) and the cmd rides it. */
test("page watcher of sleeping maze: frozen, asleep line, XC queued", async () => {
  const A = "cid-sg-uniform", B = "cid-sg-victor";
  const { code } = await ownMaze(A, "UNIF");
  const net = createRelayNet({ url: "ws://127.0.0.1:" + PORT + "/room", id: A, rulesHex: RULES_HEX,
                               WebSocket, wireMax: 100000 });
  const ticks = [];
  net.onTick((T) => { ticks.push(T); });
  let resumed = null;
  net.onResume((b) => { resumed = b; });
  try {
    const op = await Promise.race([net.open(code, { watch: true, mode: "conquest" }),
                                   sleep(3000).then(() => null)]);
    assert.ok(op, "WATCH on the sleeping maze hangs");
    assert.equal(op.seat, -1);
    const rw = Core.createWorld({ ...(op.bundle.worldOpts || {}), seed: op.seed, nHeroes: op.N,
                                  plugins: Core.pluginsFor(op.bundle.plugins, Core.REGISTRY) });
    assert.ok(replayBundle(rw, op.bundle).ok);
    assert.equal(rw.mode, "owned");
    await sleep(200);
    assert.equal(net.pump(8), 0, "the sleeping maze ran a tick");
    assert.deepEqual(ticks, []);
    assert.equal(net.status().msg, tr("net.asleep"), "no asleep line: " + net.status().msg);
    assert.equal(net.status().dead, false);
    assert.equal(net.sendCmd({ k: "test", tag: "page-asleep" }), true, "the commander's XC did not leave");
    await sleep(100);
    const { a, b } = await attack(B, code);
    assert.ok(b && Array.isArray(b.carry) && b.carry.some((q) => q.c && q.c.tag === "page-asleep"),
              "the queued XC did not ride the wake bundle");
    const t0 = Date.now();
    while (!resumed && Date.now() - t0 < 3000) await sleep(15);
    assert.ok(resumed, "the watcher did not restart from the wake bundle");
    assert.equal(net.status().dead, false, net.status().msg);
    await closeC(a);
  } finally { try { await net.close(); } catch (e) {} }
});
