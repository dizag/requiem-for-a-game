// tempo-relay.test.mjs — maze tempo Task 10: the parts meet on a real relay
// (a spawned net-server.js on its own port, 8931; helpers as
// world-fee.test.mjs). The owner b sits in its conquered maze, a passes
// through it (a paid transit):
//  1. b sets 120: the answer carries the wait, and every seat gets one
//     relay-stamped X {k:"tempo", pct:120, at} with the countdown;
//  2. a (not the owner) is refused, nothing is stamped;
//  3. b at once again: refused.tempoWait with the seconds left;
//  4. a seat's own X {k:"tempo"} is dropped (relay-only);
//  5. a's map shows b's square with tempo 120.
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
const { DEFAULTS } = await import("../src/config/numbers.js");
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

const PORT = 8931;
const isTempoX = (m) => m.t === "X" && m.c && m.c.k === "tempo";
const tempoXs = (c) => c.msgs.filter(isTempoX);
const answers = (c, n) => waitFor(c, (m) => c.msgs.indexOf(m) >= n && m.t === "tempo");

test("the owner's slider reaches the maze; only the owner, only after the wait", async () => {
  await startRelay(PORT, {});
  const ha = await homeOf("tr-a", PORT);
  const hb = await ownMaze("tr-b", PORT);
  await fund("tr-a", ha, PORT, 150);

  // b sits in its own maze, a passes through it
  const b = await client("tr-b", PORT);
  b.send({ t: "join", room: hb.code, ...JOIN });
  const sb = await seatOf(b);
  assert.equal(refusalKey(sb), null, "the owner got no seat: " + JSON.stringify(sb));
  const a = await transit("tr-a", ha, hb, PORT, FEE);
  const sa = await seatOf(a);
  assert.equal(refusalKey(sa), null, "the transit was refused: " + JSON.stringify(sa));
  assert.ok(Number.isInteger(sa.seat) && Number.isInteger(sb.seat) && sa.seat !== sb.seat);
  const tb = await firstTick(b, sb), ta = await firstTick(a, sa);
  b.send({ t: "I", tick: tb, codes: new Array(30).fill(0) });
  a.send({ t: "I", tick: ta, codes: new Array(30).fill(0) });
  await sleep(150);
  assert.equal(tempoXs(a).length + tempoXs(b).length, 0, "a maze at the normal speed got a tempo command");

  // 1. the owner sets 120
  let n = b.msgs.length;
  b.send({ t: "tempo", code: hb.code, v: 120 });
  assert.deepEqual(await answers(b, n), { t: "tempo", code: hb.code, v: 120, pct: 120,
                                          wait: DEFAULTS.TEMPO_COOLDOWN / 1000 });
  for (const c of [a, b]){
    const x = await waitFor(c, isTempoX);
    assert.ok(x, "a seat did not get the tempo command");
    assert.equal(x.c.pct, 120);
    assert.equal(x.c.at, x.tick + DEFAULTS.TEMPO_COUNTDOWN, "the countdown starts at the command's tick");
  }
  assert.deepEqual(tempoXs(a)[0], tempoXs(b)[0], "both seats got the same command");

  // 2. a is not the owner
  n = a.msgs.length;
  a.send({ t: "tempo", code: hb.code, v: 90 });
  const no = await answers(a, n);
  assert.equal(no.refused, "refused.tempoOwner");
  assert.equal(no.v, 120);

  // 3. the owner again, at once
  n = b.msgs.length;
  b.send({ t: "tempo", code: hb.code, v: 90 });
  const wait = await answers(b, n);
  assert.equal(wait.refused, "refused.tempoWait");
  assert.ok(wait.n >= 15 && wait.n <= 20, "the seconds left: " + wait.n);
  assert.equal(wait.v, 120);

  // 4. a seat cannot send the command itself
  const bk = await waitFor(a, (m) => m.t === "BACK" && m.seat === sa.seat, 300);
  const tick = Math.max(ta + 29, bk ? bk.from - 1 : -1) + 1;
  a.send({ t: "X", tick, c: { k: "tempo", pct: 150, at: 0 } });
  await sleep(250);
  for (const c of [a, b]){
    assert.equal(tempoXs(c).length, 1, "more than the one tempo command reached a seat");
    assert.equal(c.msgs.some((m) => JSON.stringify(m).includes('"pct":150')), false, "a seat's own tempo command went through");
  }

  // 5. the map shows the maze's tempo
  n = a.msgs.length;
  a.send({ t: "map" });
  const map = await waitFor(a, (m) => a.msgs.indexOf(m) >= n && m.t === "map");
  assert.ok(map, "no map answer");
  assert.equal(map.squares.find((q) => q.x === hb.x && q.y === hb.y).tempo, 120);
  assert.equal(map.squares.find((q) => q.x === ha.x && q.y === ha.y).tempo, 100);
  for (const c of [a, b]) await closeC(c);
});
