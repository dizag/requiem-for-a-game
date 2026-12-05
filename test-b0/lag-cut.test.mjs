// lag-cut.test.mjs — siege Task 10 (net §6.7): the clock deadline, the cut,
// zero in every hole, and the seat-event kinds on the wire.
//  1. a seat whose codes are LAG_CUT (1 s) late on the relay's clock is cut:
//     the room hears V {seat, from, kind:"away"}, the seat hears
//     {t:"cut", from}; the others stall no longer than LAG_CUT;
//  2. the code of a seat inside any hole (open or closed) is 0 for everyone:
//     live (what the relay forwards), archive (a later bundle's tail) and
//     bundle;
//  3. a cut seat comes back on the same socket through resume: BACK and the
//     scene line say kind "back";
//  4. an away seat whose AWAY_MS runs out is "out" (V kind "out"); a later
//     BACK is "in"; the last seat away -> out -> the room sleeps (Task 9);
//  5. the bundle's scene line tl is [seat, tick, kind] and replayBundle
//     hands those kinds to w.applySys;
//  6. carried from Task 8: a forger cut by LAG_CUT never gets its O
//     accepted.
// Own relays on PORT 8851 (AWAY_MS 20 s) and 8852 (AWAY_MS 1.5 s), killed
// by PID.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRelayNet } from "../src/adapters/net-relay/relay-net.js";
import { replayBundle } from "../src/adapters/net-relay/catchup.js";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { WebSocket } = require("ws");
const Core = await import("./fixtures/core.mjs");

const PORT_A = 8851, PORT_B = 8852;
const urlOf = (p) => "ws://127.0.0.1:" + p + "/room";
const RULES_HEX = (Core.sessionHash(Core.loadPlugins(Core.STD_PLUGINS)) >>> 0)
  .toString(16).padStart(8, "0");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const relays = [];
const socks = [], nets = [];
function startRelay(port, env) {
  const p = spawn(process.execPath, ["net-server.js"], {
    cwd: ROOT, env: { ...process.env, PAC_DEBUG_OPEN: "1", PAC_PORT: String(port), PAC_LOBBY: "30000", ...env },
    stdio: ["ignore", "pipe", "pipe"] });
  relays.push(p);
  return new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error("relay did not start")), 8000);
    p.stdout.on("data", (b) => {
      if (String(b).includes("HOST SERVER")) { clearTimeout(to); res(); }
    });
    p.on("exit", (c) => { clearTimeout(to); rej(new Error("relay exited " + c)); });
  });
}
before(async () => {
  await startRelay(PORT_A, { PAC_LAG_CUT: "1000", PAC_AWAY_MS: "20000", PAC_PAUSE_HOLD: "1500" });
  await startRelay(PORT_B, { PAC_LAG_CUT: "1000", PAC_AWAY_MS: "1500", PAC_PAUSE_HOLD: "1500" });
});
after(async () => {
  for (const c of socks) { try { c.ws.terminate(); } catch (e) {} }
  for (const n of nets) { try { await n.close(); } catch (e) {} }
  for (const p of relays) { p.removeAllListeners("exit"); p.kill("SIGKILL"); }
});

function client(id, port) {
  return new Promise((res, rej) => {
    const c = { msgs: [], ws: new WebSocket(urlOf(port || PORT_A)) };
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
    await sleep(10);
  }
  return null;
}
const waitT = (c, t, ms) => waitFor(c, (m) => m.t === t, ms);
const debugRoom = async (code, port) => {
  const d = await (await fetch("http://127.0.0.1:" + (port || PORT_A) + "/debug?room=" + code + "&n=0")).json();
  return d.стаи[0];
};
async function until(pred, ms, what) {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error("timeout: " + what);
    await sleep(5);
  }
}
// a hot rules room of n seats (seat order = ids order), all seats welcomed
async function hotRoom(code, ids, port) {
  const cs = [];
  for (const id of ids) cs.push(await client(id, port));
  cs[0].send({ t: "create", room: code, N: ids.length, proto: 1, rules: RULES_HEX });
  await sleep(100);
  for (const c of cs.slice(1)) c.send({ t: "join", room: code, proto: 1, rules: RULES_HEX });
  if (cs.length === 1) cs[0].send({ t: "start", now: 1 });   // a lone seat starts by hand
  for (const c of cs) assert.ok(await waitT(c, "welcome"), "no welcome");
  return cs;
}
// seat c commits its codes for ticks tick..tick+n-1 (all zero unless code)
const commit = (c, seat, tick, n, code) =>
  c.send({ t: "I", tick, codes: new Array(n).fill(code || 0), src: seat });
const watchBundle = async (code, id, port) => {
  const w = await client(id, port);
  w.send({ t: "join", room: code, proto: 1, rules: RULES_HEX, watch: true });
  const b = await waitFor(w, (m) => m.t === "C", 3000);
  assert.ok(b && !b.refused, "no watcher bundle: " + JSON.stringify(b && b.key));
  return b;
};
const vOf = (c, seat, kind) => waitFor(c, (m) => m.t === "V" && m.seat === seat && m.kind === kind, 3500);
const tailAt = (b, s, t) => ((b.tail || [])[s] || [])[t - b.T0];

let kindsBundle = null;     // test 3's bundle, replayed by test 5

test("late codes in open hole are zero (live, archive and bundle)", async () => {
  const [a, b, c] = await hotRoom("LZERO", ["cid-lz-a", "cid-lz-b", "cid-lz-c"]);
  commit(a, 0, 0, 10); commit(b, 1, 0, 10); commit(c, 2, 0, 10);
  await sleep(50);
  const t0 = Date.now();
  commit(a, 0, 10, 10); commit(b, 1, 10, 10);      // c is silent from tick 10
  const v = await vOf(a, 2, "away");
  assert.ok(v, "the silent seat was not cut");
  assert.equal(v.from, 10);
  assert.ok(Date.now() - t0 >= 900, "cut before LAG_CUT (" + (Date.now() - t0) + " ms)");
  const cut = await waitT(c, "cut");
  assert.deepEqual(cut, { t: "cut", from: 10 });
  // the cut seat's late codes (its socket is still open) are 0 for the room
  a.msgs.length = 0;
  commit(c, 2, 10, 4, 3);
  const fwd = await waitFor(a, (m) => m.t === "I" && m.src === 2 && m.tick === 10, 1500);
  assert.ok(fwd, "the late codes were not forwarded");
  assert.deepEqual(fwd.codes, [0, 0, 0, 0], "a code in the open hole reached the room");
  // the bundle of the open hole: zeros, and the scene line says away
  const b1 = await watchBundle("LZERO", "cid-lz-w1");
  for (let t = 10; t < b1.C; t++) assert.equal(tailAt(b1, 2, t) | 0, 0, "bundle tail @" + t);
  assert.ok(b1.tl.some((e) => e[0] === 2 && e[1] === 10 && e[2] === "away"),
            "tl: " + JSON.stringify(b1.tl));
  // the cut seat comes back: its hole closes, and the archive under it is 0
  c.send({ t: "resume", room: "LZERO", seat: 2, rules: RULES_HEX });
  const cb = await waitFor(c, (m) => m.t === "C" && m.seat === 2, 3000);
  assert.ok(cb && !cb.refused, "no resume bundle");
  const R = cb.resumeAt;
  assert.ok(R > 20, "resumeAt " + R);
  commit(c, 2, cb.C, R + 12 - cb.C);
  for (let t = 20; t < R + 12; t += 30) {
    const n = Math.min(30, R + 12 - t);
    commit(a, 0, t, n); commit(b, 1, t, n);
  }
  await sleep(150);
  const b2 = await watchBundle("LZERO", "cid-lz-w2");
  assert.ok(b2.C >= R + 10 && b2.T0 <= 10, "C " + b2.C + " T0 " + b2.T0);
  for (let t = 10; t < 14; t++) assert.equal(tailAt(b2, 2, t) | 0, 0, "archived code @" + t);
});

// a WebSocket whose both directions are delayed by link.delay ms, in order
function delayWS(link) {
  const fifo = () => {
    const q = []; let timer = 0;
    const run = () => {
      timer = 0;
      while (q.length && q[0].at <= Date.now()) q.shift().fn();
      if (q.length) timer = setTimeout(run, Math.max(0, q[0].at - Date.now()));
    };
    return (fn) => {
      const last = q.length ? q[q.length - 1].at : 0;
      q.push({ at: Math.max(Date.now() + link.delay, last), fn });
      if (!timer) timer = setTimeout(run, Math.max(0, q[0].at - Date.now()));
    };
  };
  return class {
    constructor(url) {
      this.readyState = 0;
      this.onopen = this.onmessage = this.onclose = this.onerror = null;
      this.up = fifo(); this.down = fifo();
      const ws = this.ws = new WebSocket(url);
      socks.push({ ws });
      ws.on("open", () => { this.readyState = 1; if (this.onopen) this.onopen(); });
      ws.on("message", (b) => {
        const d = b.toString();
        this.down(() => { if (this.onmessage) this.onmessage({ data: d }); });
      });
      ws.on("close", () => this.down(() => { this.readyState = 3; if (this.onclose) this.onclose(); }));
      ws.on("error", () => { if (this.onerror) this.onerror(); });
    }
    send(d) { this.up(() => { if (this.ws.readyState === 1) this.ws.send(d); }); }
    close() { this.readyState = 2; try { this.ws.close(); } catch (e) {} }
  };
}
function fnv(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}
function makeNet(id, WS, port) {
  const net = createRelayNet({ url: urlOf(port || PORT_A), id, rulesHex: RULES_HEX,
                               WebSocket: WS || WebSocket, wireMax: 100000 });
  nets.push(net);
  const rec = { net, hs: new Map(), times: [], stages: [], script: null };
  net.onTick((tick, codes, cmds, stage, needHash) => {
    rec.times.push([tick, Date.now()]);
    const h = fnv(JSON.stringify([tick, codes, cmds, stage]));
    rec.hs.set(tick, h);
    if (stage.length) rec.stages.push([tick, stage.map((e) => e.slice())]);
    if (rec.script) rec.script(tick);
    return needHash ? h : undefined;
  });
  return rec;
}

test("slow seat cut after LAG_CUT", async () => {
  const link = { delay: 0 };
  const a = makeNet("cid-lcs-a"), b = makeNet("cid-lcs-b"), c = makeNet("cid-lcs-c", delayWS(link));
  let resumed = 0;
  c.net.onResume(() => { resumed++; c.hs = new Map(); });   // c's world restarts from the bundle
  a.script = (t) => { if (t % 7 === 0) a.net.sendCode(1 + (t % 4)); };
  b.script = (t) => { if (t % 9 === 1) b.net.sendCode(1 + (t % 3)); };
  const pa = a.net.open("LCS@3", { create: true });
  await sleep(150);
  const pb = b.net.open("LCS", {});
  await sleep(150);
  const pc = c.net.open("LCS", {});
  const [oa, ob, oc] = await Promise.all([pa, pb, pc]);
  assert.deepEqual([oa.seat, ob.seat, oc.seat], [0, 1, 2]);
  const recs = [a, b, c];
  let last = Date.now();
  const iv = setInterval(() => {
    const now = Date.now(), dt = now - last; last = now;
    for (const r of recs) r.net.advance(dt);
  }, 10);
  try {
    await sleep(1500);
    const tD = Date.now();
    link.delay = 2000;                       // c's link: 2 s each way
    const sawAway = (r) => r.stages.some((e) => e[1].some((x) => x[0] === 2 && x[1] === "away"));
    await until(() => sawAway(a) && sawAway(b), 4000, "the slow seat was not cut");
    link.delay = 0;
    for (const r of [a, b]) {
      let gap = 0;
      const ts = r.times.filter((e) => e[1] >= tD - 200);
      for (let i = 1; i < ts.length; i++) gap = Math.max(gap, ts[i][1] - ts[i - 1][1]);
      assert.ok(gap <= 1100, "a live seat stalled " + gap + " ms");
    }
    // c hears the cut (late), runs BACK on the same socket
    await until(() => resumed > 0, 6000, "the cut seat did not resume");
    const backOf = (r) => r.stages.find((e) => e[1].some((x) => x[0] === 2 && x[1] === "back"));
    await until(() => backOf(a) && backOf(b) && backOf(c), 6000, "no back stage");
    const R = backOf(a)[0];
    assert.equal(backOf(b)[0], R);
    assert.equal(backOf(c)[0], R);
    await sleep(1200);
    assert.equal(c.net.status().dead, false, "c died: " + c.net.status().msg);
    let common = 0;
    for (const [t, h] of c.hs) {
      if (!a.hs.has(t) || !b.hs.has(t)) continue;
      common++;
      assert.equal(a.hs.get(t), h, "a vs c @" + t);
      assert.equal(b.hs.get(t), h, "b vs c @" + t);
    }
    assert.ok(common > 15, "only " + common + " common ticks");
    for (const r of recs) assert.equal(r.net.status().dead, false, r.net.status().msg);
  } finally { clearInterval(iv); }
});

// owner 2026-12-05: a kid locked the phone in their maze and the visitor's
// game died. A hidden seat is cut after the pause hold, the others play on,
// and the hidden one resumes only once it is shown again.
test("hidden seat is cut after the hold and resumes only when shown", async () => {
  const a = makeNet("cid-hid-a"), c = makeNet("cid-hid-c");
  let resumed = 0;
  c.net.onResume(() => { resumed++; c.hs = new Map(); });
  a.script = (t) => { if (t % 7 === 0) a.net.sendCode(1 + (t % 4)); };
  const pa = a.net.open("HID@2", { create: true });
  await sleep(150);
  const [oa, oc] = await Promise.all([pa, c.net.open("HID", {})]);
  assert.deepEqual([oa.seat, oc.seat], [0, 1]);
  let last = Date.now(), cRuns = true;
  const iv = setInterval(() => {
    const now = Date.now(), dt = now - last; last = now;
    a.net.advance(dt);
    if (cRuns) c.net.advance(dt);
  }, 10);
  try {
    await sleep(800);
    c.net.setHidden(true); cRuns = false;    // the phone is locked
    const sawAway = (r) => r.stages.some((e) => e[1].some((x) => x[0] === 1 && x[1] === "away"));
    await until(() => sawAway(a), 5000, "the hidden seat was not cut");
    const tA = a.net.status().tick;
    await sleep(1500);
    assert.ok(a.net.status().tick > tA + 15, "the visitor stood still");
    assert.equal(resumed, 0, "the hidden seat resumed while hidden");
    assert.equal(a.net.status().dead, false, "a died: " + a.net.status().msg);
    cRuns = true; c.net.setHidden(false);    // the phone is back
    await until(() => resumed > 0, 6000, "the shown seat did not resume");
    await sleep(800);
    for (const r of [a, c]) assert.equal(r.net.status().dead, false, r.net.status().msg);
  } finally { clearInterval(iv); }
});

test("hidden seat sent out waits to be shown before it redials", async () => {
  const a = makeNet("cid-hout-a", null, PORT_B), c = makeNet("cid-hout-c", null, PORT_B);
  let resumed = 0;
  c.net.onResume(() => { resumed++; c.hs = new Map(); });
  a.script = (t) => { if (t % 7 === 0) a.net.sendCode(1 + (t % 4)); };
  const pa = a.net.open("HOUT@2", { create: true });
  await sleep(150);
  const [oa, oc] = await Promise.all([pa, c.net.open("HOUT", {})]);
  assert.deepEqual([oa.seat, oc.seat], [0, 1]);
  let last = Date.now(), cRuns = true;
  const iv = setInterval(() => {
    const now = Date.now(), dt = now - last; last = now;
    a.net.advance(dt);
    if (cRuns) c.net.advance(dt);
  }, 10);
  try {
    await sleep(800);
    c.net.setHidden(true); cRuns = false;    // the phone is locked
    await until(() => c.net.socketState() === 3, 8000, "the hidden seat was never sent out");
    await sleep(1500);                       // a redial would have run by now
    assert.equal(resumed, 0, "the hidden seat came back while hidden");
    assert.equal(c.net.status().dead, false, "c died while hidden: " + c.net.status().msg);
    assert.equal(a.net.status().dead, false, "a died: " + a.net.status().msg);
    cRuns = true; c.net.setHidden(false);    // the phone is back
    await until(() => resumed > 0, 6000, "the shown seat did not come back");
    await sleep(800);
    for (const r of [a, c]) assert.equal(r.net.status().dead, false, r.net.status().msg);
  } finally { clearInterval(iv); }
});

test("cut seat returns via BACK as back", async () => {
  const [a, b] = await hotRoom("LBACK", ["cid-lb-a", "cid-lb-b"]);
  commit(a, 0, 0, 10); commit(b, 1, 0, 10);
  await sleep(50);
  commit(a, 0, 10, 10);
  const v = await vOf(a, 1, "away");
  assert.ok(v, "b was not cut");
  assert.equal(v.from, 10);
  assert.deepEqual(await waitT(b, "cut"), { t: "cut", from: 10 });
  b.send({ t: "resume", room: "LBACK", seat: 1, rules: RULES_HEX });
  const cb = await waitFor(b, (m) => m.t === "C" && m.seat === 1, 3000);
  assert.ok(cb && !cb.refused, "no resume bundle");
  assert.equal(cb.resumeKind, "back");
  const R = cb.resumeAt;
  const back = await waitT(a, "BACK");
  assert.deepEqual(back, { t: "BACK", seat: 1, from: R, kind: "back" });
  commit(b, 1, cb.C, R + 12 - cb.C);
  for (let t = 20; t < R + 12; t += 30) commit(a, 0, t, Math.min(30, R + 12 - t));
  await sleep(150);
  const wb = await watchBundle("LBACK", "cid-lb-w");
  assert.ok(wb.tl.some((e) => e[0] === 1 && e[1] === 10 && e[2] === "away"), JSON.stringify(wb.tl));
  assert.ok(wb.tl.some((e) => e[0] === 1 && e[1] === R && e[2] === "back"), JSON.stringify(wb.tl));
  for (const e of wb.tl) assert.equal(typeof e[2], "string", "a 1/0 kind on the wire");
  kindsBundle = wb;
});

test("bundle replays kinds", () => {
  assert.ok(kindsBundle, "no bundle from the BACK test");
  const b = kindsBundle;
  const w = Core.createWorld({ ...(b.worldOpts || {}), plugins: Core.STD_PLUGINS,
                               seed: b.seed >>> 0, nHeroes: b.N });
  let t = b.T0;
  const seen = [];
  const sys = w.applySys.bind(w), step = w.stepTick.bind(w);
  w.applySys = (s, e) => { seen.push([s, t, e.k]); return sys(s, e); };
  w.stepTick = (f) => { const r = step(f); t++; return r; };
  const r = replayBundle(w, b);
  assert.equal(r.ok, true, r.why);
  const want = b.tl.filter((e) => e[1] < b.C).map((e) => [e[0], e[1], e[2]]);
  assert.ok(want.some((e) => e[2] === "away") && want.some((e) => e[2] === "back"));
  assert.deepEqual(seen, want);
});

test("away becomes out after AWAY_MS", async () => {
  const [a, b] = await hotRoom("LAWAY", ["cid-la-a", "cid-la-b"], PORT_B);
  commit(a, 0, 0, 10); commit(b, 1, 0, 10);
  await sleep(50);
  commit(a, 0, 10, 10);
  const v = await vOf(a, 1, "away");
  assert.ok(v, "b was not cut");
  const t1 = Date.now();
  const o = await vOf(a, 1, "out");
  assert.ok(o, "away did not become out");
  assert.ok(Date.now() - t1 >= 1300, "out before AWAY_MS (" + (Date.now() - t1) + " ms)");
  assert.ok(o.from > v.from, "out at " + o.from);
  assert.deepEqual(o.codes, []);
  commit(a, 0, 20, 30);
  await sleep(100);
  const wb = await watchBundle("LAWAY", "cid-la-w", PORT_B);
  assert.ok(wb.tl.some((e) => e[0] === 1 && e[1] === 10 && e[2] === "away"), JSON.stringify(wb.tl));
  assert.ok(wb.tl.some((e) => e[0] === 1 && e[1] === o.from && e[2] === "out"), JSON.stringify(wb.tl));
  // after out, a return is "in"
  const b2 = await client("cid-la-b", PORT_B);
  b2.send({ t: "resume", room: "LAWAY", seat: 1, rules: RULES_HEX });
  const cb = await waitFor(b2, (m) => m.t === "C" && m.seat === 1, 3000);
  assert.ok(cb && !cb.refused, "no resume bundle");
  assert.equal(cb.resumeKind, "in");
  const back = await waitFor(a, (m) => m.t === "BACK" && m.seat === 1, 2000);
  assert.equal(back.kind, "in");
});

test("away -> out -> the empty maze sleeps (Task 9)", async () => {
  const [a] = await hotRoom("LSLP", ["cid-lsl-a"], PORT_B);
  const wel = a.msgs.find((m) => m.t === "welcome");
  commit(a, 0, 0, 10);
  const w = Core.createWorld({ ...(wel.worldOpts || {}), plugins: Core.STD_PLUGINS,
                               seed: wel.seed >>> 0, nHeroes: wel.N });
  w.start();
  for (let t = 0; t <= 5; t++) w.stepTick([0]);
  a.send({ t: "snap", tick: 5, h: w.wireHash() >>> 0, data: JSON.parse(w.serialize()) });
  await sleep(300);
  assert.equal(a.msgs.some((m) => m.t === "snapRefused"), false, "the snap was refused");
  const t0 = Date.now();
  a.ws.close();
  await sleep(1800);
  assert.equal((await debugRoom("LSLP", PORT_B)).sleeping, false, "slept before AWAY_MS");
  await until(() => false || Date.now() - t0 > 3200, 4000, "");
  assert.equal((await debugRoom("LSLP", PORT_B)).sleeping, true, "the room did not sleep after away -> out");
});

test("forger stalls the room, LAG_CUT cuts it, its O is never accepted", async () => {
  const [a, b] = await hotRoom("LFRG", ["cid-lf-a", "cid-lf-b"]);
  commit(a, 0, 0, 10); commit(b, 1, 0, 10);
  await sleep(50);
  a.send({ t: "O", tick: 5, r: { k: "owner", seat: 0 }, h: 5 });   // a forges and goes silent
  commit(b, 1, 10, 4);
  assert.ok(await vOf(b, 0, "away"), "the silent forger was not cut");
  assert.ok(await waitT(a, "cut"));
  a.send({ t: "O", tick: 5, r: { k: "owner", seat: 0 }, h: 5 });   // a zombie's O
  commit(b, 1, 14, 8);
  const m = await waitT(b, "desync", 2000);
  assert.deepEqual(m, { t: "desync", key: "outcome.mismatch" });
  for (const c of [a, b]) assert.equal(c.msgs.some((x) => x.t === "owned"), false, "a forged O was accepted");
});

test("a returning silent seat is cut again; its forged O is not accepted", async () => {
  const [a, b] = await hotRoom("LRET", ["cid-lr-a", "cid-lr-b"]);
  commit(a, 0, 0, 10); commit(b, 1, 0, 10);
  await sleep(50);
  commit(b, 1, 10, 4);
  assert.ok(await vOf(b, 0, "away"), "a was not cut");
  a.send({ t: "resume", room: "LRET", seat: 0, rules: RULES_HEX });
  const cb = await waitFor(a, (m) => m.t === "C" && m.seat === 0, 3000);
  assert.ok(cb && !cb.refused, "no resume bundle");
  const R = cb.resumeAt;
  // b runs to a's top + D = (R - 1) + 3: from there a holds the lead back
  for (let t = 14; t < R + 3; t += 30) commit(b, 1, t, Math.min(30, R + 3 - t));
  await sleep(50);   // (an O far past the lowest frontier is not counted: O_AHEAD)
  a.send({ t: "O", tick: R + 2, r: { k: "owner", seat: 0 }, h: 5 });   // forged, then silent
  const v2 = await waitFor(b, (m) => m.t === "V" && m.seat === 0 && m.kind === "away" && m.from >= R, 3500);
  assert.ok(v2, "the returned silent seat was not cut again");
  for (let t = R + 3; t < R + 23; t += 10) commit(b, 1, t, 10);
  const m = await waitT(b, "desync", 2000);
  assert.deepEqual(m, { t: "desync", key: "outcome.mismatch" });
  for (const c of [a, b]) assert.equal(c.msgs.some((x) => x.t === "owned"), false, "a forged O was accepted");
});

test("LAG_CUT also covers a seat slow at round start", async () => {
  const [a, b] = await hotRoom("LSTART", ["cid-ls-a", "cid-ls-b"]);
  const t0 = Date.now();
  commit(b, 1, 0, 10);                       // a never sends
  const v = await vOf(b, 0, "away");
  assert.ok(v, "the silent seat was not cut");
  assert.equal(v.from, 0);
  assert.ok(Date.now() - t0 >= 900);
  assert.deepEqual(await waitT(a, "cut"), { t: "cut", from: 0 });
});

// net §6.7 (ruling): the cut is gated by the room's proto, not by rules. A
// classic room (no rules) made with proto 1 cuts a silent seat; a legacy
// room (no proto) never sends {t:"cut"} — its clients do not know it.
async function classicRoom(code, ids, proto) {
  const cs = [];
  for (const id of ids) cs.push(await client(id));
  const pr = proto ? { proto: 1 } : {};
  cs[0].send({ t: "create", room: code, N: ids.length, ...pr });
  await sleep(100);
  for (const c of cs.slice(1)) c.send({ t: "join", room: code, ...pr });
  for (const c of cs) assert.ok(await waitT(c, "welcome"), "no welcome");
  return cs;
}
test("a proto-1 classic room (no rules) cuts a silent seat", async () => {
  const [a, b] = await classicRoom("LCPRO", ["cid-lcp-a", "cid-lcp-b"], true);
  assert.equal((await debugRoom("LCPRO")).rules, undefined, "the room has no rules");
  for (let t = 0; t < 20; t += 5) commit(a, 0, t, 5);
  const t0 = Date.now();
  const cut = await waitFor(b, (m) => m.t === "cut", 3000);
  assert.ok(cut, "the silent seat of a proto-1 classic room was not cut");
  assert.ok(Date.now() - t0 >= 900, "cut before LAG_CUT");
  assert.equal(cut.from, 0);
  const v = await vOf(a, 1, "away");
  assert.ok(v && v.from === 0, "no V away for the cut seat: " + JSON.stringify(v));
});
test("a legacy room (no proto) is never cut", async () => {
  const [a, b] = await classicRoom("LCLEG", ["cid-lcl-a", "cid-lcl-b"], false);
  for (let t = 0; t < 20; t += 5) commit(a, 0, t, 5);
  await sleep(1800);
  assert.equal(b.msgs.find((m) => m.t === "cut"), undefined, "a legacy seat got {t:\"cut\"}");
  assert.equal(a.msgs.find((m) => m.t === "V"), undefined, "a legacy seat was released");
});
