// udp-link.test.mjs — UDP plan §7: the pages' frame channel end to end.
//  1. a relay with PAC_UDP_PORT and PAC_UDP_LOSS 0.15: a page with an
//     RTCPeerConnection (node-datachannel's polyfill) plays over the
//     channel against a socket-only page; the same frames on both, no cut,
//     no death; the channel saw loss and still nobody stalled;
//  2. the same relay with the page's ?udp=0 (no RTCPeerConnection): socket;
//  3. a relay without PAC_UDP_PORT: the page offers, hears rtc-off, plays
//     on its socket;
//  4. 30% loss both ways, and a burst of 1 s of the page's datagrams lost
//     (12 ticks, over the batch tail of 8; 1 s would be LAG_CUT itself): the ack tail heals it;
//  5. the channel dies mid-game (the relay closes it): the page goes back
//     to its socket and plays on, same frames.
// Own relays on PORT 8857 (UDP 8858), 8859 and 8860 (UDP 8866), killed by PID.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import { createRelayNet } from "../src/adapters/net-relay/relay-net.js";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { WebSocket } = require("ws");
const { RTCPeerConnection } = require("node-datachannel/polyfill");
const Core = await import("./fixtures/core.mjs");

const PORT_U = 8857, UDP = 8858, PORT_W = 8859, PORT_H = 8860, UDP_H = 8866;
const urlOf = (p) => "ws://127.0.0.1:" + p + "/room";
const RULES_HEX = (Core.sessionHash(Core.loadPlugins(Core.STD_PLUGINS)) >>> 0)
  .toString(16).padStart(8, "0");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const relays = [], nets = [];
const NETLOG = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "udp-netlog-")), "net.jsonl");
const logs = new Map();
function startRelay(port, env) {
  const p = spawn(process.execPath, ["net-server.js"], {
    cwd: ROOT, env: { ...process.env, PAC_DEBUG_OPEN: "1", PAC_PORT: String(port), PAC_LOBBY: "30000",
                      PAC_LAG_CUT: "1000", ...env },
    stdio: ["ignore", "pipe", "pipe"] });
  relays.push(p);
  logs.set(port, []);
  p.stdout.on("data", (b) => logs.get(port).push(String(b)));
  p.stderr.on("data", (b) => logs.get(port).push(String(b)));
  return new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error("relay did not start")), 8000);
    p.stdout.on("data", (b) => { if (String(b).includes("HOST SERVER")) { clearTimeout(to); res(); } });
    p.on("exit", (c) => { clearTimeout(to); rej(new Error("relay exited " + c)); });
  });
}
before(async () => {
  await startRelay(PORT_U, { PAC_UDP_PORT: String(UDP), PAC_UDP_BIND: "127.0.0.1",
                             PAC_UDP_PUBLIC_IP: "127.0.0.1", PAC_UDP_LOSS: "0.15", PAC_NETLOG: NETLOG });
  await startRelay(PORT_W, {});
  await startRelay(PORT_H, { PAC_UDP_PORT: String(UDP_H), PAC_UDP_BIND: "127.0.0.1",
                             PAC_UDP_PUBLIC_IP: "127.0.0.1", PAC_UDP_LOSS: "0.3" });
});
after(async () => {
  for (const n of nets) { try { await n.close(); } catch (e) {} }
  for (const p of relays) { p.removeAllListeners("exit"); p.kill("SIGKILL"); }
});
async function until(pred, ms, what) {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error("timeout: " + what);
    await sleep(5);
  }
}
function fnv(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}
// the page's RTCPeerConnection, kept so a test can kill the channel
const pcs = [];
const burst = { until: 0 };                  // the page's datagrams up are lost until then
class SpyRTC extends RTCPeerConnection {
  constructor(...a) { super(...a); pcs.push(this); }
  createDataChannel(...a) {
    const ch = super.createDataChannel(...a), send = ch.send.bind(ch);
    ch.send = (d) => { if (Date.now() < burst.until) return; send(d); };
    return ch;
  }
}
function makeNet(id, port, udp) {
  const net = createRelayNet({ url: urlOf(port), id, rulesHex: RULES_HEX, WebSocket, wireMax: 100000,
                               ...(udp ? { udp: true, RTCPeerConnection: SpyRTC } : {}) });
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
// two pages in room code: a (udp?) and b (socket); runs body while both advance
async function play(code, port, aUdp, body) {
  const a = makeNet("cid-" + code + "-a", port, aUdp), b = makeNet("cid-" + code + "-b", port, false);
  a.script = (t) => { if (t % 3 === 0) a.net.sendCode(1 + (t % 5)); };
  b.script = (t) => { if (t % 4 === 1) b.net.sendCode(1 + (t % 3)); };
  const pa = a.net.open(code + "@2", { create: true });
  await sleep(150);
  const [oa, ob] = await Promise.all([pa, b.net.open(code, {})]);
  assert.deepEqual([oa.seat, ob.seat], [0, 1]);
  let last = Date.now();
  const iv = setInterval(() => {
    const now = Date.now(), dt = now - last; last = now;
    a.net.advance(dt); b.net.advance(dt);
  }, 10);
  try { await body(a, b); } finally { clearInterval(iv); }
  return [a, b];
}
function sameFrames(a, b, min) {
  let common = 0;
  for (const [t, h] of a.hs) {
    if (!b.hs.has(t)) continue;
    common++;
    assert.equal(b.hs.get(t), h, "a vs b @" + t);
  }
  assert.ok(common >= min, "only " + common + " common ticks");
}
const cuts = (r) => r.stages.filter((e) => e[1].some((x) => x[1] === "away")).length;
function maxGap(r, from) {
  let gap = 0;
  const ts = r.times.filter((e) => e[1] >= from);
  for (let i = 1; i < ts.length; i++) gap = Math.max(gap, ts[i][1] - ts[i - 1][1]);
  return gap;
}

test("a page plays over the UDP channel at 15% loss", async () => {
  await play("UDPA", PORT_U, true, async (a, b) => {
    await until(() => a.net.link().kind === "rtc", 6000, "the channel did not open: " +
                JSON.stringify(a.net.link()) + " " + logs.get(PORT_U).join(""));
    const t0 = Date.now();
    await sleep(6000);
    const l = a.net.link();
    assert.equal(l.kind, "rtc", "the channel closed: " + JSON.stringify(l));
    assert.ok(l.rx > 50, "few datagrams in: " + JSON.stringify(l));
    assert.ok(l.framesOut > 50, "my frames did not go by the channel: " + JSON.stringify(l));
    assert.ok(l.framesIn > 50, "the relay's frames did not come by the channel: " + JSON.stringify(l));
    console.log("# link " + JSON.stringify(l));
    assert.ok(l.lost > 0, "the test's loss did not show: " + JSON.stringify(l));
    assert.ok(l.ackTop > 50, "no ack: " + JSON.stringify(l));
    assert.equal(cuts(a) + cuts(b), 0, "a seat was cut");
    for (const r of [a, b]) assert.equal(r.net.status().dead, false, r.net.status().msg);
    for (const r of [a, b]) assert.ok(maxGap(r, t0) < 800, "a page stalled " + maxGap(r, t0) + " ms");
    assert.ok(a.hs.size > 100, "ticks " + a.hs.size);
    sameFrames(a, b, 100);
  });
});

test("a page without RTCPeerConnection stays on its socket", async () => {
  await play("UDPB", PORT_U, false, async (a, b) => {
    await sleep(1500);
    assert.equal(a.net.link().kind, "ws");
    assert.equal(a.net.link().offered, false);
    sameFrames(a, b, 15);
  });
});

test("a relay without PAC_UDP_PORT: rtc-off, the socket plays", async () => {
  await play("UDPC", PORT_W, true, async (a, b) => {
    await sleep(2000);
    assert.equal(a.net.link().kind, "ws");
    for (const r of [a, b]) assert.equal(r.net.status().dead, false, r.net.status().msg);
    sameFrames(a, b, 20);
  });
});

test("the channel dies mid-game: back to the socket, same frames", async () => {
  await play("UDPD", PORT_U, true, async (a, b) => {
    await until(() => a.net.link().kind === "rtc", 6000, "the channel did not open");
    await sleep(1000);
    pcs[pcs.length - 1].close();              // the channel drops
    await until(() => a.net.link().kind === "ws", 5000, "the page did not go back to its socket");
    const tB = Date.now();
    await sleep(2500);
    for (const r of [a, b]) assert.equal(r.net.status().dead, false, r.net.status().msg);
    for (const r of [a, b]) assert.ok(maxGap(r, tB) < 1100, "a page stalled " + maxGap(r, tB) + " ms");
    assert.equal(cuts(a) + cuts(b), 0, "a seat was cut");
    sameFrames(a, b, 60);
  });
  // the network log saw seat 0 go to the channel and back (seat.tr)
  const rows = fs.readFileSync(NETLOG, "utf8").split("\n").filter(Boolean).map((x) => JSON.parse(x));
  const tr = rows.filter((r) => r.kind === "seat.tr" && r.room === "UDPD").map((r) => r.tr);
  assert.deepEqual(tr.slice(0, 2), ["udp", "ws"], "seat.tr rows: " + JSON.stringify(tr) +
                   " first row " + JSON.stringify(rows[0]));
});

test("30% loss and a 600 ms burst: the ack tail heals, no cut", async () => {
  await play("UDPE", PORT_H, true, async (a, b) => {
    await until(() => a.net.link().kind === "rtc", 8000, "the channel did not open");
    const t0 = Date.now();
    await sleep(2500);
    if (!process.env.NOBURST) burst.until = Date.now() + 600;
    const tBurst = Date.now();
    await sleep(4000);
    const l = a.net.link();
    console.log("# link " + JSON.stringify(l));
    assert.equal(l.kind, "rtc", "the channel closed: " + JSON.stringify(l));
    assert.ok(l.loss > 0.2, "loss " + l.loss);
    const cutAt = a.stages.concat(b.stages).find((e) => e[1].some((x) => x[1] === "away"));
    assert.equal(cuts(a) + cuts(b), 0, "a seat was cut " + JSON.stringify(cutAt) + " burst at tick ~" +
                 (a.times.find((e) => e[1] >= tBurst) || [])[0]);
    for (const r of [a, b]) assert.equal(r.net.status().dead, false, r.net.status().msg);
    for (const r of [a, b]) assert.ok(maxGap(r, t0) < 1000, "a page stalled " + maxGap(r, t0) + " ms");
    sameFrames(a, b, 100);
  });
});
