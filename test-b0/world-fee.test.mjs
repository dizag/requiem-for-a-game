// world-fee.test.mjs — world-map Task 9: the wallet, the transit fee and
// the owner's ghost command (rulings R12, R14).
//  1. earned: a seat's score goes to its wallet once, only for a room it sat in;
//  2. a transit pays the fee to the maze's owner (fee / feeIn), in one turn;
//  3. short funds or a changed fee are refused, nothing moves;
//  4. a seat that fails after the payment gives the fee back (refund);
//  5. beyond shows the fee and the balance;
//  6. the owner hears a transit come and go (no CID), and commands its
//     ghosts from outside the room (truceOff with code);
//  7. the wallets outlive a restart (PAC_DATA);
//  8. feeOf stays in sane bounds for any numbers (an inverted min/max);
//  9. final review: one stay's earned is capped at WALLET_EARN_MAX, and a
//     balance never leaves the safe integers;
// 10. final review: the target seat of an owner's command never carries it;
// 11. re-review: a truceOff queued for a transit dies with that transit
//     (owner: ok:false) — never stamped on the seat's next occupant; one
//     for a seat with no transit now is refused at once.
// Every relay test runs its own relay on its own port (8981–8990).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SERVER = path.join(ROOT, "net-server.js");
const { WebSocket } = require("ws");
const { openStore } = require("../relay-store.cjs");
const { feeOf, earnOf, createWallets } = require("../relay-wallet.cjs");
const { targetOf, aimedAt, aimOk } = require("../relay-xc.cjs");
const { DEFAULTS, mergeNumbers } = await import("../src/config/numbers.js");
const Core = await import("./fixtures/core.mjs");
const RULES_HEX = (Core.sessionHash(Core.loadPlugins(Core.STD_PLUGINS)) >>> 0)
  .toString(16).padStart(8, "0");
const JOIN = { proto: 1, rules: RULES_HEX };
const CQ = { mode: "conquest" };
const FEE = 100;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const procs = [], socks = [];
after(() => {
  for (const c of socks) { try { c.ws.terminate(); } catch (e) {} }
  for (const p of procs) { p.removeAllListeners("exit"); p.kill("SIGKILL"); }
});

function startRelay(port, env) {
  const p = spawn(process.execPath, [SERVER], {
    cwd: ROOT,
    env: { ...process.env, PAC_DEBUG_OPEN: "1", PAC_PORT: String(port), PAC_RESUME_MS: "60000",
           PAC_TRANSIT_FEE: String(FEE), ...env },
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
const after0 = (c, n, pred, ms) => waitFor(c, (m) => c.msgs.indexOf(m) >= n && pred(m), ms);
const seatOf = (c, ms) => waitFor(c, (m) => m.t === "welcome" || m.t === "C" || m.t === "refused" ||
                                           m.t === "full", ms);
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
async function firstTick(c, b) {
  if (b.t === "welcome") return 0;
  const bk = await waitFor(c, (m) => m.t === "BACK" && m.seat === b.seat, 3000);
  return bk ? bk.from : 0;
}
// the CID's balance, asked on a fresh socket
async function wallet(cid, port) {
  const c = await client(cid, port);
  c.send({ t: "wallet" });
  const m = await waitT(c, "wallet");
  await closeC(c);
  assert.ok(m, "no wallet answer for " + cid);
  return m.points;
}
// cid sits in its starter and reports `score` for it: the socket stays seated
async function fund(cid, home, port, score) {
  const o = await openStarter(cid, home, port);
  assert.ok(await waitT(o, "welcome"), "the starter of " + cid + " did not open");
  o.send({ t: "earned", code: home.code, score });
  await sleep(80);
  return o;
}
// a's transit into b's maze through b's W portal (a is b's W neighbour)
async function transit(cid, ha, hb, port, fee) {
  const c = await client(cid, port);
  c.send({ t: "join", room: hb.code, ...JOIN, via: { from: ha.code, side: "W", how: "transit", fee } });
  return c;
}
// the ledger as the store holds it (the relay flushed it to PAC_DATA)
async function ledgerOf(file, cid) {
  const s = openStore({ path: file });
  try { return await s.getLedger(cid); } finally { await s.close(); }
}
const tmpFile = (tag) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pac-fee-" + tag + "-")), "world.json");

// ---------------------------------------------------------------- earned
test("earned adds points", async () => {
  const PORT = 8981;
  await startRelay(PORT, {});
  const ha = await homeOf("ea-a", PORT);
  const hb = await homeOf("ea-b", PORT);
  const o = await openStarter("ea-a", ha, PORT);
  assert.ok(await waitT(o, "welcome"));
  // no seat in b's code, a bad score: nothing
  for (const bad of [{ code: hb.code, score: 150 }, { code: ha.code, score: -5 },
                     { code: ha.code, score: 1.5 }, { code: ha.code, score: "150" },
                     { code: ha.code }]) o.send({ t: "earned", ...bad });
  await sleep(100);
  assert.equal(await wallet("ea-a", PORT), 0, "a bad earned changed the wallet");
  o.send({ t: "earned", code: ha.code, score: 150 });
  await sleep(100);
  const n = o.msgs.length;
  o.send({ t: "wallet" });
  assert.equal((await after0(o, n, (m) => m.t === "wallet")).points, 150);
  assert.equal(await wallet("ea-a", PORT), 150);
  assert.equal(await wallet("ea-b", PORT), 0);
  await closeC(o);
});

// ---------------------------------------------------------------- payment
test("transit pays the owner", async () => {
  const PORT = 8982;
  const DATA = tmpFile("pay");
  await startRelay(PORT, { PAC_DATA: DATA, PAC_WORLD_FLUSH_MS: "50" });
  const ha = await homeOf("tp-a", PORT);
  const hb = await ownMaze("tp-b", PORT);
  await fund("tp-a", ha, PORT, 150);
  assert.equal(await wallet("tp-a", PORT), 150);
  const a = await transit("tp-a", ha, hb, PORT, FEE);
  const s = await seatOf(a);
  assert.equal(refusalKey(s), null, "the transit was refused: " + JSON.stringify(s));
  assert.ok(s.t === "welcome" || (s.t === "C" && Number.isInteger(s.seat)), "a got no seat: " + JSON.stringify(s));
  assert.equal(await wallet("tp-a", PORT), 50);
  assert.equal(await wallet("tp-b", PORT), 100);
  await sleep(300);
  const la = (await ledgerOf(DATA, "tp-a")).map((e) => [e.delta, e.why, e.ref]);
  const lb = (await ledgerOf(DATA, "tp-b")).map((e) => [e.delta, e.why, e.ref]);
  assert.deepEqual(la, [[150, "earned", ha.code], [-100, "fee", hb.code]]);
  assert.deepEqual(lb, [[100, "feeIn", hb.code]]);
  await closeC(a);
});

test("short funds refused", async () => {
  const PORT = 8983;
  await startRelay(PORT, {});
  const ha = await homeOf("sf-a", PORT);
  const hb = await ownMaze("sf-b", PORT);
  await fund("sf-a", ha, PORT, 50);
  const a = await transit("sf-a", ha, hb, PORT, FEE);
  assert.equal(refusalKey(await seatOf(a)), "refused.funds");
  await sleep(100);
  assert.equal(a.msgs.some((m) => m.t === "welcome" || (m.t === "C" && !m.refused)), false, "a got a seat");
  assert.equal(await wallet("sf-a", PORT), 50);
  assert.equal(await wallet("sf-b", PORT), 0);
  await closeC(a);
});

test("fee changed refused", async () => {
  const PORT = 8984;
  await startRelay(PORT, {});
  const ha = await homeOf("fc-a", PORT);
  const hb = await ownMaze("fc-b", PORT);
  await fund("fc-a", ha, PORT, 150);
  for (const fee of [90, undefined, "100"]) {
    const a = await transit("fc-a", ha, hb, PORT, fee);
    assert.equal(refusalKey(await seatOf(a)), "refused.fee", "fee " + JSON.stringify(fee) + " was not refused.fee");
    await closeC(a);
  }
  assert.equal(await wallet("fc-a", PORT), 150);
  assert.equal(await wallet("fc-b", PORT), 0);
});

test("refund on failed seat", async () => {
  const PORT = 8985;
  const DATA = tmpFile("refund");
  await startRelay(PORT, { PAC_DATA: DATA, PAC_WORLD_FLUSH_MS: "50" });
  const ha = await homeOf("rf-a", PORT);
  const hb = await ownMaze("rf-b", PORT);
  await fund("rf-a", ha, PORT, 150);
  // attackers take every seat but the owner's (reserved for b): the room is full
  const ks = [];
  for (let i = 0; i < 7; i++) {
    const k = await client("rf-k" + i, PORT);
    k.send({ t: "join", room: hb.code, ...JOIN, via: { how: "attack" } });
    const sk = await seatOf(k);
    assert.equal(refusalKey(sk), null, "attacker " + i + " was refused: " + JSON.stringify(sk));
    assert.ok(Number.isInteger(sk.seat), "attacker " + i + " got no seat: " + JSON.stringify(sk));
    ks.push(k);
  }
  await sleep(150);
  const a = await transit("rf-a", ha, hb, PORT, FEE);
  const s = await seatOf(a);
  assert.ok(s, "no answer to the transit");
  await sleep(150);
  assert.equal(a.msgs.some((m) => m.t === "welcome" || (m.t === "C" && Number.isInteger(m.seat))), false,
               "a got a seat in a full room: " + JSON.stringify(s));
  assert.equal(await wallet("rf-a", PORT), 150, "a's fee was not given back");
  assert.equal(await wallet("rf-b", PORT), 0, "b kept the fee");
  await sleep(300);
  const la = (await ledgerOf(DATA, "rf-a")).map((e) => [e.delta, e.why]);
  const lb = (await ledgerOf(DATA, "rf-b")).map((e) => [e.delta, e.why]);
  assert.deepEqual(la, [[150, "earned"], [-100, "fee"], [100, "refund"]]);
  assert.deepEqual(lb, [[100, "feeIn"], [-100, "refund"]]);
  for (const c of [a, ...ks]) await closeC(c);
});

// ---------------------------------------------------------------- beyond
test("beyond shows fee and balance", async () => {
  const PORT = 8986;
  await startRelay(PORT, {});
  const ha = await homeOf("bf-a", PORT);
  const hb = await ownMaze("bf-b", PORT);
  assert.deepEqual([hb.x - ha.x, hb.y - ha.y], [1, 0], "b is not a's E neighbour");
  const o = await fund("bf-a", ha, PORT, 150);
  const n = o.msgs.length;
  o.send({ t: "beyond", side: "E" });
  const e = await after0(o, n, (m) => m.t === "beyond" && m.side === "E");
  assert.ok(e && e.to, "no beyond E: " + JSON.stringify(e));
  assert.equal(e.to.fee, FEE);
  assert.equal(e.to.you, 150);
  await closeC(o);
});

// ---------------------------------------------------------------- R14
test("owner hears the transit", async () => {
  const PORT = 8987;
  const A = "oh-a-77c1d0", B = "oh-b-secret-3e4f";
  await startRelay(PORT, {});
  const ha = await homeOf(A, PORT);
  const hb = await ownMaze(B, PORT);
  const lobby = await client(B, PORT);          // b, online in the lobby
  lobby.send({ t: "home" });
  assert.ok(await waitT(lobby, "home"));
  await fund(A, ha, PORT, 150);
  const a = await transit(A, ha, hb, PORT, FEE);
  const s = await seatOf(a);
  assert.equal(refusalKey(s), null);
  const tr = await waitT(lobby, "transit");
  assert.ok(tr, "b heard no transit");
  assert.equal(tr.code, hb.code);
  assert.equal(tr.seat, s.seat);
  assert.equal(typeof tr.label, "string");
  assert.ok(tr.label.length > 0);
  assert.ok(!lobby.raw.some((x) => x.includes(A)), "a's CID reached b");
  a.send({ t: "leave" });
  await closeC(a);
  const te = await waitT(lobby, "transitEnd");
  assert.ok(te, "b heard no transitEnd");
  assert.deepEqual(te, { t: "transitEnd", code: hb.code, seat: s.seat });
  await closeC(lobby);
});

// fix round (review I1, R14): a drop is not a leave — the seat waits for
// its resume and the transit plays on; transitEnd comes only on the leave
test("transit notice survives a socket drop and resume", async () => {
  const PORT = 8991;
  const A = "od-a", B = "od-b";
  await startRelay(PORT, {});
  const ha = await homeOf(A, PORT);
  const hb = await ownMaze(B, PORT);
  const lobby = await client(B, PORT);
  lobby.send({ t: "home" });
  assert.ok(await waitT(lobby, "home"));
  await fund(A, ha, PORT, FEE);
  const a = await transit(A, ha, hb, PORT, FEE);
  const s = await seatOf(a);
  assert.equal(refusalKey(s), null);
  const t0 = await firstTick(a, s);
  a.send({ t: "I", tick: t0, codes: new Array(10).fill(0) });
  assert.ok(await waitT(lobby, "transit"), "b heard no transit");
  await sleep(150);
  lobby.msgs.length = 0;
  a.ws.terminate();                              // a drop, no leave
  await sleep(300);
  const a2 = await client(A, PORT);
  a2.send({ t: "resume", room: hb.code, seat: s.seat, rules: RULES_HEX });
  const back = await waitFor(a2, (m) => (m.t === "C" && m.seat === s.seat) || m.t === "refused", 3000);
  assert.ok(back && back.t === "C" && !back.refused, "a did not resume: " + JSON.stringify(a2.msgs.slice(-2)));
  const again = await waitT(lobby, "transit", 1000);
  assert.ok(again, "b was not told the transit is (still) there after the resume");
  assert.deepEqual([again.code, again.seat], [hb.code, s.seat]);
  assert.equal(lobby.msgs.some((m) => m.t === "transitEnd"), false, "a drop ended the transit");
  a2.send({ t: "leave" });
  await closeC(a2);
  const te = await waitT(lobby, "transitEnd");
  assert.deepEqual(te, { t: "transitEnd", code: hb.code, seat: s.seat });
  await closeC(lobby);
});

test("owner commands from outside", async () => {
  const PORT = 8988;
  await startRelay(PORT, {});
  const ha = await homeOf("oc-a", PORT);
  const hb = await ownMaze("oc-b", PORT);
  await homeOf("oc-c", PORT);
  await fund("oc-a", ha, PORT, 150);
  const a = await transit("oc-a", ha, hb, PORT, FEE);
  const sa = await seatOf(a);
  assert.equal(refusalKey(sa), null);
  const t0 = await firstTick(a, sa);
  a.send({ t: "I", tick: t0, codes: new Array(30).fill(0) });
  await sleep(100);
  const b = await client("oc-b", PORT);         // in no room
  b.send({ t: "home" });
  assert.ok(await waitT(b, "home"));
  b.send({ t: "XC", code: hb.code, c: { k: "truceOff", seat: sa.seat } });
  /* final review: a is the truceOff's target and the only live seat — it
     never carries its own truceOff (it could drop it); the relay stamps
     it itself, as it stamps a portalIn, and tells the owner it landed */
  const x = await waitFor(a, (m) => m.t === "X" && m.c && m.c.k === "truceOff");
  assert.ok(x, "the relay did not stamp the owner's truceOff");
  assert.deepEqual(x.c, { k: "truceOff", seat: sa.seat });
  assert.notEqual(x.seat, sa.seat, "the truceOff is stamped with the owner's seat");
  assert.ok(Number.isInteger(x.tick) && x.tick >= t0 + 30, "stamped at " + x.tick + ", not past a's codes");
  assert.equal(a.msgs.some((m) => m.t === "XR"), false, "the target seat got its own truceOff to carry");
  const off = await waitT(b, "transitOff");
  assert.deepEqual(off, { t: "transitOff", code: hb.code, seat: sa.seat, tick: x.tick });
  const c = await client("oc-c", PORT);
  c.send({ t: "XC", code: hb.code, c: { k: "truceOff", seat: sa.seat } });
  const no = await waitFor(c, (m) => m.t === "XC");
  assert.equal(no && no.ok, false, "a stranger's XC with code was taken");
  for (const x of [a, b, c]) await closeC(x);
});

// ---------------------------------------------------------------- restart
test("wallet survives restart", async () => {
  const DATA = tmpFile("restart");
  const env = { PAC_DATA: DATA, PAC_WORLD_FLUSH_MS: "50" };
  const r1 = await startRelay(8989, env);
  const ha = await homeOf("wr-a", 8989);
  const hb = await ownMaze("wr-b", 8989);
  await fund("wr-a", ha, 8989, 150);
  const a = await transit("wr-a", ha, hb, 8989, FEE);
  assert.equal(refusalKey(await seatOf(a)), null);
  assert.equal(await wallet("wr-a", 8989), 50);
  await sleep(400);
  await kill(r1);
  await startRelay(8990, env);
  assert.equal(await wallet("wr-a", 8990), 50);
  assert.equal(await wallet("wr-b", 8990), 100);
});

// ---------------------------------------------------------------- feeOf
test("feeOf clamps, also for inverted or broken numbers", () => {
  const n = DEFAULTS;
  assert.equal(feeOf(null, n), n.TRANSIT_FEE);
  assert.equal(feeOf(5000, n), n.TRANSIT_FEE_MAX);
  assert.equal(feeOf(0, n), n.TRANSIT_FEE_MIN, "no free transit");
  assert.equal(feeOf(50, n), 50);
  assert.equal(feeOf(NaN, n), n.TRANSIT_FEE, "a broken slot falls back to the default");
  assert.equal(feeOf("x", n), n.TRANSIT_FEE);
  assert.ok(Number.isInteger(feeOf(12.5, n)));
  // an admin override with min above max: no throw, a fee between the two
  const inv = mergeNumbers({ TRANSIT_FEE_MIN: 500, TRANSIT_FEE_MAX: 50 });
  for (const slot of [null, 0, 20, 300, 9999, NaN]) {
    const f = feeOf(slot, inv);
    assert.ok(Number.isInteger(f) && f >= 50 && f <= 500, "inverted bounds gave " + f + " for " + slot);
  }
  // a broken default (PAC_TRANSIT_FEE=abc) still gives a fee in bounds
  const f = feeOf(null, { ...n, TRANSIT_FEE: NaN });
  assert.ok(Number.isInteger(f) && f >= n.TRANSIT_FEE_MIN && f <= n.TRANSIT_FEE_MAX);
});

// ---------------------------------------------------------------- caps
// final review: a page reports its own score — one stay brings at most
// WALLET_EARN_MAX, and no add may leave the safe integers
test("earnOf caps one stay at WALLET_EARN_MAX", () => {
  const n = DEFAULTS, max = n.WALLET_EARN_MAX;
  assert.ok(Number.isSafeInteger(max) && max > 0, "WALLET_EARN_MAX is a positive integer");
  assert.equal(earnOf(150, undefined, n), 150);
  assert.equal(earnOf(0, undefined, n), 0);
  assert.equal(earnOf(max, undefined, n), max);
  assert.equal(earnOf(max + 1, undefined, n), max);
  assert.equal(earnOf(Number.MAX_SAFE_INTEGER, undefined, n), max);
  for (const bad of [-5, 1.5, "150", NaN, Infinity, null, undefined, 2 ** 60])
    assert.equal(earnOf(bad, undefined, n), null, "a bad score " + String(bad) + " is no gain");
  assert.equal(earnOf(500, undefined, { ...n, WALLET_EARN_MAX: 200 }), 200, "the cap comes from the numbers");
});

test("wallet add refuses a balance past the safe integers", () => {
  const moves = [];
  const store = { addPoints: (...a) => { moves.push(a); return Promise.resolve(); } };
  const w = createWallets(store, () => () => {});
  w.load({ rich: Number.MAX_SAFE_INTEGER - 10 });
  assert.equal(w.add("rich", 10, "earned", "X"), true, "up to the last safe integer");
  assert.equal(w.points("rich"), Number.MAX_SAFE_INTEGER);
  assert.equal(w.add("rich", 1, "earned", "X"), false, "one past the safe integers");
  assert.equal(w.points("rich"), Number.MAX_SAFE_INTEGER, "the refused add moved nothing");
  assert.equal(moves.length, 1, "the refused add never reached the store");
  w.load({ odd: 2 ** 60 });                 // a stored balance already unsafe
  assert.equal(w.add("odd", 1, "earned", "X"), false);
  assert.equal(w.points("odd"), 2 ** 60);
});

test("earned is capped at WALLET_EARN_MAX on the relay", async () => {
  const PORT = 8992;
  await startRelay(PORT, {});
  const ha = await homeOf("ec-a", PORT);
  const o = await openStarter("ec-a", ha, PORT);
  assert.ok(await waitT(o, "welcome"));
  o.send({ t: "earned", code: ha.code, score: DEFAULTS.WALLET_EARN_MAX * 50 });
  await sleep(100);
  assert.equal(await wallet("ec-a", PORT), DEFAULTS.WALLET_EARN_MAX);
  await closeC(o);
});

// final review: with another live seat in the maze, that seat carries the
// owner's truceOff — never the transit it targets (a lower seat)
test("the target seat never carries the owner's command", async () => {
  const PORT = 8993;
  await startRelay(PORT, {});
  const ha = await homeOf("tc-a", PORT);
  const hb = await ownMaze("tc-b", PORT);
  await homeOf("tc-d", PORT);
  await fund("tc-a", ha, PORT, 150);
  const a = await transit("tc-a", ha, hb, PORT, FEE);
  const sa = await seatOf(a);
  assert.equal(refusalKey(sa), null);
  const ta = await firstTick(a, sa);
  a.send({ t: "I", tick: ta, codes: new Array(30).fill(0) });
  const d = await client("tc-d", PORT);          // a second player, a plain join
  d.send({ t: "join", room: hb.code, ...JOIN });
  const sd = await seatOf(d);
  assert.equal(refusalKey(sd), null, "d did not get a seat: " + JSON.stringify(sd));
  assert.ok(sa.seat < sd.seat, "the transit is the lower seat (" + sa.seat + " < " + sd.seat + ")");
  const td = await firstTick(d, sd);
  d.send({ t: "I", tick: td, codes: new Array(30).fill(0) });
  await sleep(150);
  const b = await client("tc-b", PORT);
  b.send({ t: "XC", code: hb.code, c: { k: "truceOff", seat: sa.seat } });
  const xr = await waitFor(d, (m) => m.t === "XR");
  assert.ok(xr, "the other live seat got no XR");
  assert.deepEqual(xr.c, { k: "truceOff", seat: sa.seat });
  assert.equal(a.msgs.some((m) => m.t === "XR"), false, "the target seat got its own truceOff to carry");
  // d stamps it: the owner hears it landed at that tick
  const bk = await waitFor(d, (m) => m.t === "BACK" && m.seat === sd.seat, 1000);
  const tick = Math.max(td + 29, bk ? bk.from - 1 : -1) + 1;    // past d's frontier
  d.send({ t: "X", tick, ref: xr.id });
  const off = await waitT(b, "transitOff");
  assert.deepEqual(off, { t: "transitOff", code: hb.code, seat: sa.seat, tick });
  for (const x of [a, b, d]) await closeC(x);
});

test("targetOf: the seat an owner command acts on", () => {
  assert.equal(targetOf({ k: "truceOff", seat: 2 }), 2);
  assert.equal(targetOf({ k: "truceOff", seat: 0 }), 0);
  for (const c of [{ k: "truceOff" }, { k: "truceOff", seat: -1 }, { k: "truceOff", seat: 1.5 },
                   { k: "truceOff", seat: "2" }, { k: "tpl", seat: 2 }, { k: "toString" }, null, 3, "x"])
    assert.equal(targetOf(c), null, "no target for " + JSON.stringify(c));
});

test("aimedAt: the queued commands that act on a seat", () => {
  const q = [{ id: 1, target: 2 }, { id: 2, target: null }, { id: 3, target: 0 }, { id: 4, target: 2 }];
  assert.deepEqual(aimedAt(q, 2).map((e) => e.id), [1, 4]);
  assert.deepEqual(aimedAt(q, 0).map((e) => e.id), [3]);
  assert.deepEqual(aimedAt(q, 5), []);
  assert.deepEqual(aimedAt(null, 2), []);
  assert.deepEqual(aimedAt(new Map(q.map((e) => [e.id, e])).values(), 2).map((e) => e.id), [1, 4]);
});

test("aimOk: a command that names a seat needs a transit there now", () => {
  const tr = new Map([[1, { cid: "x" }]]);
  assert.equal(aimOk({ k: "truceOff", seat: 1 }, tr), true);
  assert.equal(aimOk({ k: "truceOff", seat: 2 }, tr), false);
  assert.equal(aimOk({ k: "truceOff", seat: 1 }, undefined), false);
  assert.equal(aimOk({ k: "tpl", seat: 2 }, undefined), true, "a command that names no seat");
  assert.equal(aimOk({ k: "truceOff" }, tr), true, "no valid seat = names none");
});

// re-review: a truceOff queued for a transit dies with that transit — the
// owner hears ok:false, and whoever takes the seat next keeps its truce.
// a (transit, lower seat) and d sit in b's maze; d carries the owner's
// truceOff aimed at a and never stamps it. Returns what the cases need.
async function staleSetup(tag, port) {
  const box = await startRelay(port, { PAC_XC_HOLD: "60000" });
  const ha = await homeOf(tag + "-a", port);
  const hb = await ownMaze(tag + "-b", port);
  await homeOf(tag + "-d", port);
  await fund(tag + "-a", ha, port, 2 * FEE);    // a pays twice: two transits
  const a = await transit(tag + "-a", ha, hb, port, FEE);
  const sa = await seatOf(a);
  assert.equal(refusalKey(sa), null);
  a.send({ t: "I", tick: await firstTick(a, sa), codes: new Array(30).fill(0) });
  const d = await client(tag + "-d", port);
  d.send({ t: "join", room: hb.code, ...JOIN });
  const sd = await seatOf(d);
  assert.equal(refusalKey(sd), null, "d did not get a seat: " + JSON.stringify(sd));
  assert.ok(sa.seat < sd.seat, "the transit is the lower seat");
  d.send({ t: "I", tick: await firstTick(d, sd), codes: new Array(30).fill(0) });
  await sleep(150);
  const b = await client(tag + "-b", port);
  b.send({ t: "XC", code: hb.code, c: { k: "truceOff", seat: sa.seat } });
  const xr = await waitFor(d, (m) => m.t === "XR");
  assert.ok(xr, "d got no XR to carry");
  // a leaves with the truceOff still queued: the owner hears it dropped
  a.send({ t: "leave" });
  await closeC(a);
  assert.ok(await waitT(b, "transitEnd"), "b heard no transitEnd");
  const no = await waitFor(b, (m) => m.t === "XC" && m.id === xr.id, 1000);
  assert.ok(no && no.ok === false, "the owner got no ok:false for the dropped truceOff");
  return { box, ha, hb, a, sa, d, sd, b, xr };
}

test("a stale truceOff never reaches the seat's next transit", async () => {
  const PORT = 8996;
  const { ha, hb, sa, d, b } = await staleSetup("st", PORT);
  d.ws.terminate();                              // no carrier left
  await sleep(150);
  const e = await transit("st-a", ha, hb, PORT, FEE);    // a new transit, paid again
  const se = await seatOf(e);
  assert.equal(refusalKey(se), null, "e got no seat: " + JSON.stringify(se));
  assert.equal(se.seat, sa.seat, "e takes a's old seat");
  assert.ok(await waitFor(b, (m) => m.t === "transit" && m.seat === se.seat), "b heard no transit for e");
  await sleep(300);
  assert.equal(e.raw.some((s) => s.includes("truceOff")), false, "the stale truceOff reached e");
  assert.equal(b.msgs.some((m) => m.t === "transitOff"), false, "the owner was told e's truce is off");
  for (const x of [b, e]) await closeC(x);
});

test("a stale truceOff never rides a wake to the seat's next transit", async () => {
  const PORT = 8997;
  const { box, ha, hb, sa, d, b } = await staleSetup("sw", PORT);
  d.send({ t: "leave" });
  await closeC(d);                               // the maze is empty: it sleeps
  await sleep(250);
  assert.ok(box.out.includes("спи на снимката"), "the maze did not sleep");
  const e = await transit("sw-a", ha, hb, PORT, FEE);    // a new transit, paid again: wakes it
  const se = await seatOf(e);
  assert.equal(refusalKey(se), null, "e got no seat: " + JSON.stringify(se));
  assert.equal(se.seat, sa.seat, "e wakes the maze on a's old seat");
  assert.ok(await waitFor(b, (m) => m.t === "transit" && m.seat === se.seat), "b heard no transit for e");
  await sleep(300);
  assert.equal(e.raw.some((s) => s.includes("truceOff")), false, "the stale truceOff rode the wake to e");
  assert.equal(b.msgs.some((m) => m.t === "transitOff"), false, "the owner was told e's truce is off");
  for (const x of [b, e]) await closeC(x);
});

// re-review: a truceOff for a seat that holds no transit now (the maze
// sleeps) is refused at once — nothing is queued for a later entrant
test("a truceOff for a seat with no transit is refused", async () => {
  const PORT = 8998;
  await startRelay(PORT, { PAC_XC_HOLD: "60000" });
  const ha = await homeOf("nt-a", PORT);
  const hb = await ownMaze("nt-b", PORT);          // it sleeps on its record
  await fund("nt-a", ha, PORT, FEE);
  const b = await client("nt-b", PORT);
  b.send({ t: "home" });
  assert.ok(await waitT(b, "home"));
  for (let s = 0; s < 4; s++) b.send({ t: "XC", code: hb.code, c: { k: "truceOff", seat: s } });
  await sleep(200);
  const answers = b.msgs.filter((m) => m.t === "XC");
  assert.equal(answers.length, 4, "not every truceOff was answered: " + JSON.stringify(answers));
  assert.ok(answers.every((m) => m.ok === false), "a truceOff for no transit was taken");
  const a = await transit("nt-a", ha, hb, PORT, FEE);   // wakes it, paid
  const sa = await seatOf(a);
  assert.equal(refusalKey(sa), null, "a got no seat: " + JSON.stringify(sa));
  assert.ok(await waitFor(b, (m) => m.t === "transit" && m.seat === sa.seat), "b heard no transit for a");
  await sleep(300);
  assert.equal(a.raw.some((s) => s.includes("truceOff")), false, "a refused truceOff reached a");
  assert.equal(b.msgs.some((m) => m.t === "transitOff"), false, "the owner was told a's truce is off");
  for (const x of [a, b]) await closeC(x);
});
