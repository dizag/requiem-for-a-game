// net-link.test.mjs — UDP plan §7: the frame channel's pure parts.
//  codec: round trip, the 1200 B cap, malformed datagrams refused;
//  fence: a frame that counts a socket message not yet here waits for it,
//         then goes in order; a hold too long or too many is dropped;
//  stats: loss from the gaps in q, reordering is not loss;
//  select: the first open link, else the socket;
//  server: SeatAck (contiguous archive, under top, gives up an old hole),
//          DatagramIngress (offset of the counts, fence, rate limit),
//          FrameOut (the channel, else the socket), RtcHost's public address.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { wrapFrame, encodeEnv, decodeEnv, DGRAM_MAX } from "../src/adapters/net-link/link-codec.js";
import { createFence } from "../src/adapters/net-link/link-fence.js";
import { createLinkStats } from "../src/adapters/net-link/link-stats.js";
import { selectLink } from "../src/adapters/net-link/link-select.js";
import { countSends, noteRx, txOf, rxOf } from "../src/adapters/net-link/ws-count.js";

const require = createRequire(import.meta.url);
const { SeatAck, GIVE_UP } = require("../server/link/seat-ack.cjs");
const { DatagramIngress } = require("../server/link/datagram-ingress.cjs");
const { FrameOut } = require("../server/link/frame-out.cjs");
const { publicCandidate, publicSdp } = require("../server/link/rtc-host.cjs");

test("codec: round trip, cap, refusals", () => {
  const m = { t: "I", tick: 40, codes: [1, 2, 3], src: 0 };
  const d = wrapFrame(7, 12, 39, JSON.stringify(m));
  assert.deepEqual(decodeEnv(d), { q: 7, f: 12, a: 39, m });
  assert.deepEqual(decodeEnv(encodeEnv({ q: 1, f: 0 })), { q: 1, f: 0 });
  assert.deepEqual(decodeEnv(Buffer.from(d)), { q: 7, f: 12, a: 39, m });
  assert.equal(wrapFrame(1, 1, null, JSON.stringify({ t: "I", codes: new Array(400).fill(1234) })), null);
  assert.ok(wrapFrame(1, 1, null, JSON.stringify({ t: "I", tick: 1, codes: new Array(40).fill(1023) })).length < DGRAM_MAX);
  for (const bad of ["", "x", "{}", '{"q":-1,"f":0}', '{"q":1,"f":1.5}', '{"q":1,"f":1,"a":"x"}',
                     '{"q":1,"f":1,"m":{"t":"X"}}', '{"q":1,"f":1,"m":{"t":"admin"}}', '{"q":1,"f":1,"m":3}',
                     '{"q":1,"f":1,"m":{"t":"I","pad":"' + "z".repeat(1300) + '"}}'])
    assert.equal(decodeEnv(bad), null, bad.slice(0, 40));
});

test("fence: held until the socket brings its count, then in order", () => {
  let seen = 3, t = 0;
  const got = [];
  const f = createFence({ deliver: (e) => got.push(e.m), seen: () => seen, now: () => t });
  assert.equal(f.offer({ f: 3, m: "a" }), true);
  assert.equal(f.offer({ f: 5, m: "c" }), false);     // an X (count 4, 5) is still on the socket
  assert.equal(f.offer({ f: 4, m: "b" }), false);
  assert.equal(f.held(), 2);
  seen = 4; f.drain();
  assert.deepEqual(got, ["a", "b"]);
  seen = 5; f.drain();
  assert.deepEqual(got, ["a", "b", "c"]);
  // a hold past holdMs is dropped, never delivered out of order
  f.offer({ f: 9, m: "late" });
  t = 2500; f.drain();
  assert.equal(f.held(), 0); assert.equal(f.dropped(), 1);
  seen = 9; f.drain();
  assert.deepEqual(got, ["a", "b", "c"]);
  // more than max held: the oldest goes
  const g = createFence({ deliver: () => {}, seen: () => 0, now: () => 0, max: 3 });
  for (let i = 1; i <= 5; i++) g.offer({ f: i, m: i });
  assert.equal(g.held(), 3); assert.equal(g.dropped(), 2);
});

test("stats: loss from gaps, reordering is not loss", () => {
  const s = createLinkStats();
  for (const q of [1, 2, 4, 3, 5, 8, 9, 10]) s.noteRx(q);
  const o = s.snapshot();
  assert.equal(o.rx, 8); assert.equal(o.lost, 2); assert.ok(o.late >= 1);
  assert.ok(Math.abs(o.loss - 0.2) < 1e-9, "loss " + o.loss);
  s.noteTx(); assert.equal(s.snapshot().tx, 1);
});

test("select: the first open link, else the last", () => {
  const rtc = { isOpen: () => false }, ws = { isOpen: () => true };
  assert.equal(selectLink([rtc, ws]), ws);
  rtc.isOpen = () => true;
  assert.equal(selectLink([rtc, ws]), rtc);
  ws.isOpen = () => false; rtc.isOpen = () => false;
  assert.equal(selectLink([rtc, ws]), ws);
});

test("ws-count: sends counted once, open sockets only", () => {
  const sent = [];
  const ws = { readyState: 1, send: (s) => sent.push(s) };
  countSends(ws); countSends(ws);
  ws.send("a"); ws.send("b");
  ws.readyState = 3; ws.send("c");
  assert.equal(txOf(ws), 2); assert.equal(sent.length, 3);
  noteRx(ws); noteRx(ws);
  assert.equal(rxOf(ws), 2);
});

function seatRoom() {
  const ws = { idx: 0, readyState: 1 };
  const r = { players: [ws], top: new Map([[0, 10]]), arch: new Map([[0, new Map()]]) };
  ws.room = r;
  for (let t = 0; t <= 10; t++) r.arch.get(0).set(t, 0);
  const ack = new SeatAck({ topOf: (rr, i) => rr.top.get(i), archOf: (rr, i) => rr.arch.get(i) });
  return { ws, r, ack };
}
test("SeatAck: contiguous archive under top; an old hole given up", () => {
  const { ws, r, ack } = seatRoom();
  ack.open(ws);
  assert.equal(ack.ackOf(ws), 10);
  // ticks 11 and 13..20 came, 12 did not: top 20, ack stays 11
  r.arch.get(0).set(11, 0);
  for (let t = 13; t <= 20; t++) r.arch.get(0).set(t, 0);
  r.top.set(0, 20);
  assert.equal(ack.ackOf(ws), 11);
  r.arch.get(0).set(12, 0);                   // the tail healed it
  assert.equal(ack.ackOf(ws), 20);
  // a hole older than GIVE_UP is no longer waited for
  r.top.set(0, 21 + GIVE_UP + 5);
  for (let t = 22; t <= r.top.get(0); t++) r.arch.get(0).set(t, 0);
  assert.equal(ack.ackOf(ws), r.top.get(0));
  // a watcher, a socket off its seat: no ack
  ws.watch = true; assert.equal(ack.ackOf(ws), null); ws.watch = false;
  r.players[0] = {}; assert.equal(ack.ackOf(ws), null);
  // no archive: top
  const s2 = seatRoom(); s2.r.arch = new Map(); assert.equal(s2.ack.ackOf(s2.ws), 10);
});

test("DatagramIngress: counts offset, fence, rate limit, only frames", () => {
  let t = 0;
  const got = [];
  const ws = { readyState: 1, send() {} };
  countSends(ws);
  const ing = new DatagramIngress({ deliver: (w, s) => got.push(JSON.parse(s)), now: () => t, rate: 10 });
  // the page had sent 4 socket messages with its offer (n=4); here 5 came
  // (one more counted here than the page counts: the offset)
  for (let i = 0; i < 5; i++) noteRx(ws);
  ing.open(ws, 4);
  const m = (tick) => JSON.stringify({ t: "I", tick, codes: [0], src: 0 });
  ing.onDatagram(ws, wrapFrame(1, 4, null, m(1)));
  assert.equal(got.length, 1);
  ing.onDatagram(ws, wrapFrame(2, 5, null, m(2)));    // waits for the page's 5th socket message
  assert.equal(got.length, 1);
  noteRx(ws); ing.drain(ws);
  assert.deepEqual(got.map((x) => x.tick), [1, 2]);
  ing.onDatagram(ws, '{"q":3,"f":0,"m":{"t":"admin"}}');   // not a frame
  ing.onDatagram(ws, "garbage");
  assert.equal(got.length, 2);
  // burst 2x rate, then refused until time refills it
  for (let i = 0; i < 40; i++) ing.onDatagram(ws, wrapFrame(10 + i, 0, null, m(10 + i)));
  assert.ok(got.length < 25, "rate limit let " + got.length + " through");
  assert.ok(ing.stats(ws).limited > 0);
  const n = got.length; t += 1000;
  ing.onDatagram(ws, wrapFrame(99, 0, null, m(99)));
  assert.equal(got.length, n + 1);
  ing.close(ws);
  ing.onDatagram(ws, wrapFrame(100, 0, null, m(100)));
  assert.equal(got.length, n + 1);
});

test("FrameOut: the open channel, else the socket", () => {
  const sent = [], dg = [];
  const ws = { send: (s) => sent.push(s) };
  let link = null;
  const fo = new FrameOut({ linkOf: () => link });
  assert.equal(fo.send(ws, "a"), "ws");
  link = { sendFrame: (s) => { dg.push(s); return true; } };
  assert.equal(fo.send(ws, "b"), "udp");
  link = { sendFrame: () => false };          // too big for a datagram
  assert.equal(fo.send(ws, "c"), "ws");
  assert.deepEqual(sent, ["a", "c"]); assert.deepEqual(dg, ["b"]);
  assert.equal(new FrameOut().send(ws, "d"), "ws");
});

test("RtcHost: host candidates get the public address", () => {
  const c = "candidate:1 1 UDP 2122317823 172.18.0.2 8790 typ host";
  assert.equal(publicCandidate(c, "203.0.113.7"), "candidate:1 1 UDP 2122317823 203.0.113.7 8790 typ host");
  assert.equal(publicCandidate(c, null), c);
  assert.equal(publicCandidate("candidate:2 1 UDP 1 fe80::1 8790 typ host", "203.0.113.7"), null);
  const sdp = "v=0\r\na=candidate:1 1 UDP 5 172.18.0.2 8790 typ host\r\na=candidate:2 1 UDP 5 10.0.0.3 8790 typ host\r\na=end";
  const out = publicSdp(sdp, "203.0.113.7");
  assert.equal(out.split("a=candidate:").length - 1, 2);
  assert.ok(!out.includes("172.18.0.2"));
});
