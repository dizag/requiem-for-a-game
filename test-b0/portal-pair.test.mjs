// portal-pair.test.mjs — the two ends of a passage light up together
// (owner 2027-01-01): the relay's PortalPair, the page's relay-gates.js and
// the app's gates/pair.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createGatePair, parkedSide } from "../src/app/gates/pair.js";
import { installGates } from "../src/adapters/net-relay/relay-gates.js";

const require = createRequire(import.meta.url);
const { PortalPair } = require("../server/portal/portal-pair.cjs");
const { createGrid } = require("../relay-world.cjs");
const WORLD = require("../src/config/world.json");

const KEEP = 3000, GAP = 100;
// a clock moved by hand, with its timers
function handClock(){
  let at = 0, seq = 0; const timers = new Map();
  return {
    now: () => at,
    setTimeout: (f, ms) => { timers.set(++seq, { f, at: at + ms }); return seq; },
    clearTimeout: (id) => timers.delete(id),
    go(ms){ at += ms; for (const [id, x] of [...timers]) if (x.at <= at){ timers.delete(id); x.f(); } },
  };
}
const sock = () => { const s = { readyState: 1, sent: [] }; s.send = (m) => s.sent.push(JSON.parse(m)); return s; };
const seat = (room, ws) => { ws.room = room; ws.idx = room.players.push(ws) - 1; return ws; };

// maze a and its neighbour b through a's `side`; one player in each
function setup(){
  let n = 0;
  const grid = createGrid({ world: WORLD, rnd: () => ++n });
  const a = grid.place("o"), b = grid.place("x");
  const side = Object.keys(WORLD.sides).find((s) => grid.neighbour(a.x, a.y, s)?.code === b.code);
  const rooms = new Map([a, b].map((sq) => [sq.code, { sq: { x: sq.x, y: sq.y, gen: sq.gen }, players: [], watch: [] }]));
  const clock = handClock();
  const pair = new PortalPair({ homes: { grid }, rooms, world: WORLD, clock, keepMs: KEEP, gapMs: GAP });
  const ra = rooms.get(a.code), rb = rooms.get(b.code);
  const near = (ws, ...sides) => { clock.go(GAP); pair.onNear(ws, { t: "near", sides }); };
  return { clock, pair, ra, rb, side, back: WORLD.opposite[side], near, flyer: seat(ra, sock()), other: seat(rb, sock()) };
}
const told = (...sides) => ({ t: "gateNear", sides });

test("a ship near a portal lights its other end in the neighbour maze, once", () => {
  const s = setup(), watcher = sock(); s.rb.watch.push(watcher);
  s.near(s.flyer, s.side); s.near(s.flyer, s.side);
  assert.deepEqual(s.other.sent, [told(s.back)]);      // the sides only: nobody is named
  assert.deepEqual(watcher.sent, [told(s.back)]);
  assert.deepEqual(s.flyer.sent, []);
});

test("it goes off when the ship flies away, and by itself when the ship is not heard of", () => {
  const s = setup();
  s.near(s.flyer, s.side); s.near(s.flyer);
  assert.deepEqual(s.other.sent, [told(s.back), told()]);
  s.near(s.flyer, s.side); s.clock.go(KEEP);
  assert.deepEqual(s.other.sent.slice(2), [told(s.back), told()]);
});

test("a second ship keeps it on; the one that joins later hears it on the next beat", () => {
  const s = setup(), second = seat(s.ra, sock());
  s.near(s.flyer, s.side); s.near(second, s.side); s.near(s.flyer);
  assert.deepEqual(s.other.sent, [told(s.back)]);
  const late = seat(s.rb, sock());
  s.near(second, s.side);
  assert.deepEqual(late.sent, [told(s.back)]);
});

test("a watcher, a wrong side, a stale square, a flood and a sleeping maze light nothing", () => {
  const s = setup(), w = sock(); w.room = s.ra; w.idx = -1;
  s.near(w, s.side); s.near(s.flyer, "up", "__proto__", 7); s.clock.go(GAP);
  s.pair.onNear(s.flyer, { t: "near" }); s.pair.onNear(s.flyer, { t: "near", sides: "N" });
  s.pair.onNear(s.flyer, { t: "near", sides: [] }); s.pair.onNear(s.flyer, { t: "near", sides: [s.side] });   // too soon
  s.ra.sq.gen += 1; s.near(s.flyer, s.side); s.ra.sq.gen -= 1;
  s.rb.sleeping = true; s.near(s.flyer, s.side);
  assert.deepEqual(s.other.sent, []);
});

// ---- the page's line ----
function line(){
  const R = { S: { ws: {}, seat: 0, watch: false, dead: false }, net: {}, at: 0, out: [] };
  R.now = () => R.at; R.sendRaw = (m) => { R.out.push(m.sides.join()); return true; };
  installGates(R);
  return R;
}

test("the page tells a change at once and repeats it each second while near", () => {
  const R = line(), frame = (ms, ...sides) => { R.at += ms; R.net.nearGates(sides); };
  frame(0); frame(16, "N"); frame(16, "N"); frame(500, "N"); frame(500, "N"); frame(300); frame(2000);
  assert.deepEqual(R.out, ["N", "N", ""]);
  frame(16, "E"); R.S.ws = {}; frame(16, "E");           // a new socket has heard nothing
  assert.deepEqual(R.out.slice(3), ["E", "E"]);
  R.S.watch = true; frame(2000, "N"); R.S.watch = false; R.S.seat = -1; frame(2000, "N");
  assert.equal(R.out.length, 5);
});

test("what an old socket told does not count after a reconnect", () => {
  const R = line();
  R.onGateNear(R.S.ws, { sides: ["S"] }); assert.deepEqual(R.net.litGates(), ["S"]);
  R.onGateNear(R.S.ws, { sides: "S" });   assert.deepEqual(R.net.litGates(), ["S"]);
  R.S.ws = {};                            assert.deepEqual(R.net.litGates(), []);
});

// ---- the app's part: a corridor 30 long, a portal at each end, one in the middle ----
const NUM = { GATE_NEAR: 4, GATE_FAR: 5, GATE_EDGE_NEAR: 10, GATE_EDGE_FAR: 12 };
const view = (...heroes) => ({ cols: 30, rows: 3, me: 0, heroes,
  maze: Array.from({ length: 90 }, (_, i) => (i >= 30 && i < 60 ? 0 : 1)),
  plugins: { gates: { ships: [], guards: [], gates: [{ x: 0, y: 1 }, { x: 15, y: 1, centre: true }, { x: 29, y: 1 }] } } });
const ship = (id, x) => ({ id, x, y: 1, alive: true });
const OFF = [false, false, false];

test("only my own ship is told about, the centre portal never", () => {
  const sent = [], pair = createGatePair({ net: { nearGates: (s) => sent.push(s.join()), litGates: () => ["E"] } });
  const o = { numbers: NUM };
  assert.deepEqual(pair.join([true, false, false], view(ship(0, 5), ship(1, 25)), o), [true, false, true]);
  pair.join(OFF, view(ship(0, 15)), o);
  pair.join(OFF, view({ ...ship(0, 5), alive: false }), { ...o, parked: "W" });   // parked at the portal
  assert.deepEqual(sent, ["W", "", "W"]);
});

test("alone, or with a line that does not know the pairs, nothing changes", () => {
  for (const net of [null, {}])
    assert.deepEqual(createGatePair({ net }).join([true, false, false], view(ship(0, 5)), { numbers: NUM }), [true, false, false]);
  assert.equal(parkedSide({}, 0), undefined);
  assert.equal(parkedSide({ layerState: { portals: { parked: { 1: "N" } } } }, 1), "N");
});
