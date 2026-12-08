// owner-fees.test.mjs — economy Task 12: OwnerFees, the owner's transit fee
// of a maze ({t:"fee", code, fee}, pre-flight F12).
//  1. the owner sets a fee: it lands on the square, the grid is saved, the
//     owner hears {t:"fee", code, fee};
//  2. a fee is rounded and clamped to transit.feeMin..feeMax (10..1000);
//  3. a fee that is not a finite number is refused.feeValue, nothing saved;
//  4. a CID that does not own the maze at `code` is refused.feeOwner;
//  5. a freed square forgets its fee;
//  6. on a relay: a transit that confirms the old fee gets refused.fee, the
//     new one gets a seat (port 8974; the helpers are world-fee.test.mjs's).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SERVER = path.join(ROOT, "net-server.js");
const { WebSocket } = require("ws");
const { OwnerFees } = require("../server/world/owner-fees.cjs");
const { createGrid } = require("../relay-world.cjs");
const Wallet = require("../relay-wallet.cjs");
const WORLD = require("../src/config/world.json");
const { DEFAULTS } = await import("../src/config/numbers.js");
const Core = await import("./fixtures/core.mjs");
const RULES_HEX = (Core.sessionHash(Core.loadPlugins(Core.STD_PLUGINS)) >>> 0)
  .toString(16).padStart(8, "0");
const JOIN = { proto: 1, rules: RULES_HEX };
const CQ = { mode: "conquest" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- fakes
// a grid with two squares: "own" owned by cid "o" (its record), "other" by "x"
function setup() {
  let n = 0;
  const grid = createGrid({ world: WORLD, rnd: () => ++n });
  const a = grid.place("o"), b = grid.place("x");
  const recs = new Map([[a.code, { code: a.code, cid: "o" }], [b.code, { code: b.code, cid: "x" }]]);
  const saved = [];
  const homes = { grid, saveGrid: () => { saved.push(...grid.changed()); } };
  grid.changed();   // the places are not this test's saves
  const records = { recAt: (sq) => (sq ? recs.get(sq.code) || null : null),
                    ownedBy: (cid) => [...recs.values()].find((r) => r.cid === cid) || null };
  const sent = [];
  const fees = new OwnerFees({ records, homes, feeOf: (v) => Wallet.feeOf(v, DEFAULTS),
                               send: (ws, m) => sent.push(m) });
  return { grid, a, b, saved, sent, fees };
}
const ws = (cid) => ({ cid });

test("owner sets 50: saved, replied", () => {
  const { grid, a, saved, sent, fees } = setup();
  fees.onFee(ws("o"), { t: "fee", code: a.code, fee: 50 });
  assert.equal(grid.byCode(a.code).fee, 50);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].code, a.code);
  assert.equal(saved[0].fee, 50);
  assert.deepEqual(sent, [{ t: "fee", code: a.code, fee: 50 }]);
});

test("owner 2026-12-08: {t:fee, code} with no fee reads it — 10 by default, no save", () => {
  const { grid, a, b, saved, sent, fees } = setup();
  fees.onFee(ws("o"), { t: "fee", code: a.code });
  assert.deepEqual(sent.pop(), { t: "fee", code: a.code, fee: 10, read: true });
  fees.onFee(ws("o"), { t: "fee", code: a.code, fee: 40 });
  sent.pop();
  fees.onFee(ws("o"), { t: "fee", code: a.code });
  assert.deepEqual(sent.pop(), { t: "fee", code: a.code, fee: 40, read: true });
  assert.equal(saved.length, 1, "a read saves nothing");
  // another's maze: no read
  fees.onFee(ws("o"), { t: "fee", code: b.code });
  assert.equal(sent.pop().refused, "refused.feeOwner");
  assert.equal(grid.byCode(a.code).fee, 40);
});

test("5 → 10, 5000 → 100, 99.6 → 100, -3 → 10", () => {
  const { grid, a, sent, fees } = setup();
  for (const [v, want] of [[5, 10], [5000, 100], [99.6, 100], [-3, 10]]) {
    fees.onFee(ws("o"), { t: "fee", code: a.code, fee: v });
    assert.equal(grid.byCode(a.code).fee, want, v + " was not clamped to " + want);
    assert.deepEqual(sent.pop(), { t: "fee", code: a.code, fee: want });
  }
});

test("'abc', null, NaN, Infinity refused, no save", () => {
  const { grid, a, saved, sent, fees } = setup();
  for (const v of ["abc", null, NaN, Infinity, -Infinity, undefined, "250", [250], { v: 250 }]) {
    fees.onFee(ws("o"), { t: "fee", code: a.code, fee: v });
    assert.deepEqual(sent.pop(), { t: "fee", code: a.code, fee: DEFAULTS.TRANSIT_FEE, refused: "refused.feeValue" },
                     JSON.stringify(v) + " was not refused.feeValue");
  }
  assert.equal(grid.byCode(a.code).fee, undefined);
  assert.equal(saved.length, 0);
});

test("non-owner refused", () => {
  const { grid, a, b, saved, sent, fees } = setup();
  // another's maze, an unknown code, no code, no CID
  fees.onFee(ws("o"), { t: "fee", code: b.code, fee: 250 });
  assert.deepEqual(sent.pop(), { t: "fee", code: b.code, fee: DEFAULTS.TRANSIT_FEE, refused: "refused.feeOwner" });
  fees.onFee(ws("o"), { t: "fee", code: "MAZE-NOPE", fee: 250 });
  assert.deepEqual(sent.pop(), { t: "fee", code: "MAZE-NOPE", fee: null, refused: "refused.feeOwner" });
  fees.onFee(ws("o"), { t: "fee", fee: 250 });
  assert.equal(sent.pop().refused, "refused.feeOwner");
  fees.onFee(ws(null), { t: "fee", code: a.code, fee: 250 });
  assert.equal(sent.length, 0, "a socket without a CID got an answer");
  // a square with no record (owned on the grid, never conquered) is no one's maze to price
  const c = grid.place("y");
  fees.onFee(ws("y"), { t: "fee", code: c.code, fee: 250 });
  assert.equal(sent.pop().refused, "refused.feeOwner");
  assert.equal(grid.byCode(a.code).fee, undefined);
  assert.equal(grid.byCode(b.code).fee, undefined);
  assert.equal(saved.length, 0);
});

test("a freed square forgets its fee", () => {
  const { grid, a, fees } = setup();
  fees.onFee(ws("o"), { t: "fee", code: a.code, fee: 250 });
  const [freed] = grid.vacate("o");
  assert.equal(freed.fee, null);
  assert.equal(grid.at(a.x, a.y).fee, null);
});

// ---------------------------------------------------------------- on a relay
const procs = [], socks = [];
after(() => {
  for (const c of socks) { try { c.ws.terminate(); } catch (e) {} }
  for (const p of procs) { p.removeAllListeners("exit"); p.kill("SIGKILL"); }
});
function startRelay(port, env) {
  const p = spawn(process.execPath, [SERVER], {
    cwd: ROOT,
    env: { ...process.env, PAC_DEBUG_OPEN: "1", PAC_PORT: String(port), PAC_RESUME_MS: "60000",
           PAC_TRANSIT_FEE: "100", ...env },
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
async function fund(cid, home, port, score) {
  const o = await openStarter(cid, home, port);
  assert.ok(await waitT(o, "welcome"), "the starter of " + cid + " did not open");
  o.send({ t: "earned", code: home.code, score });
  await sleep(80);
  return o;
}
async function transit(cid, ha, hb, port, fee) {
  const c = await client(cid, port);
  c.send({ t: "join", room: hb.code, ...JOIN, via: { from: ha.code, side: "W", how: "transit", fee } });
  return c;
}

test("a join with the old fee still gets refused.fee", async () => {
  const PORT = 8974;
  await startRelay(PORT, {});
  const ha = await homeOf("of-a", PORT);
  const hb = await ownMaze("of-b", PORT);
  await fund("of-a", ha, PORT, 400);
  const b = await client("of-b", PORT);
  b.send({ t: "fee", code: hb.code, fee: 50 });
  assert.deepEqual(await waitT(b, "fee"), { t: "fee", code: hb.code, fee: 50 });
  // a's page saw 10 (the default) before the change: refused, nothing paid
  const a1 = await transit("of-a", ha, hb, PORT, 10);
  assert.equal(refusalKey(await seatOf(a1)), "refused.fee");
  await closeC(a1);
  // the new fee is what beyond shows and what a transit pays
  const a2 = await transit("of-a", ha, hb, PORT, 50);
  const s = await seatOf(a2);
  assert.equal(refusalKey(s), null, "the transit at the new fee was refused: " + JSON.stringify(s));
  // the other way round: a cannot price b's maze
  const n = a2.msgs.length;
  a2.send({ t: "fee", code: hb.code, fee: 10 });
  const no = await waitFor(a2, (m) => a2.msgs.indexOf(m) >= n && m.t === "fee");
  assert.equal(no.refused, "refused.feeOwner");
  assert.equal(no.fee, 50);
  await closeC(a2);
  await closeC(b);
});
