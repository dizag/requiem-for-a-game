// map-knowledge.test.mjs — SOLID split Task 4: MapKnowledge (who knows which
// world-map squares, the player's map message). Real relay-world grid via
// HomeSquares, real MazeRecords, fake store and sockets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { MapKnowledge } = require("../server/world/map-knowledge.cjs");
const { HomeSquares, cellOf } = require("../server/world/home-squares.cjs");
const { MazeRecords } = require("../server/world/maze-records.cjs");
const RelayNumbers = require("../src/config/relay-numbers.cjs");
const WORLD = require("../src/config/world.json");
const { RelayEvents } = require("../server/events.cjs");

const fakeStore = (calls) => ({
  putKnown: (cid, l) => { calls.push(["putKnown", cid, l]); return Promise.resolve(); },
  putSquare: () => Promise.resolve(),
  putRecord: () => Promise.resolve(),
  dropRecord: () => Promise.resolve(),
});
const sock = (cid, readyState = 1) => {
  const s = { cid, readyState, sent: [], room: null, idx: -1 };
  s.send = (m) => s.sent.push(JSON.parse(m));
  return s;
};
const make = (calls = [], sockets = [], more = {}) => {
  const store = fakeStore(calls);
  const onStoreErr = (what) => () => calls.push(["err", what]);
  const events = new RelayEvents();
  const homes = new HomeSquares({ store, world: WORLD, rnd: () => 7, onStoreErr,
                                  addKnown: (cid, x, y) => events.emit("homeKnown", cid, x, y) });
  const records = new MazeRecords({ store, homeMax: RelayNumbers.HOME_MAX, onStoreErr,
                                    homeSq: (cid) => homes.homeSq(cid) });
  const knowledge = new MapKnowledge({ homes, records, store, world: WORLD, onStoreErr,
                                 tagOf: (cid) => "tag-" + cid,
                                 socketsOf: (cid) => sockets.filter((s) => s.cid === cid), ...more });
  events.on("homeKnown", (cid, x, y) => knowledge.addKnown(cid, x, y));
  return { homes, records, knowledge };
};
// today's scan of the known lists (the answer before the index)
const scan = (known, x, y) => {
  const c = cellOf(x, y), out = [];
  for (const [cid, l] of known) if (l.includes(c)) out.push(cid);
  return out;
};

test("knowersOf matches a scan of known", () => {
  const { knowledge: k } = make();
  k.load({ "cid-C": ["0,0", "1,0"], "cid-A": ["2,0"] });
  k.addKnown("cid-B", 1, 0);
  k.addKnown("cid-A", 1, 0);     // A learns 1,0 after B: the order stays the list order
  k.addKnown("cid-A", 1, 0);     // twice: no change
  k.addKnown("cid-D", 0, 0);
  k.addKnown("cid-C", 3, 3);
  k.forgetCell(0, 0);
  k.addKnown("cid-D", 0, 0);
  for (const [x, y] of [[0, 0], [1, 0], [2, 0], [3, 3], [9, 9]])
    assert.deepEqual(k.knowersOf(x, y), scan(k.known, x, y), "cell " + x + "," + y);
  assert.deepEqual(k.knowersOf(1, 0), ["cid-C", "cid-A", "cid-B"]);
});

test("addKnown writes the list to the store once per new cell", () => {
  const calls = [];
  const { knowledge: k } = make(calls);
  k.addKnown("cid-A", 1, 2);
  k.addKnown("cid-A", 1, 2);
  k.addKnown("cid-A", 3, 4);
  assert.deepEqual(calls, [["putKnown", "cid-A", ["1,2"]], ["putKnown", "cid-A", ["1,2", "3,4"]]]);
});

test("forgetCell removes the cell from every list and the index", () => {
  const calls = [];
  const { knowledge: k } = make(calls);
  k.load({ "cid-A": ["0,0", "1,0"], "cid-B": ["1,0"], "cid-C": ["2,0"] });
  k.forgetCell(1, 0);
  assert.deepEqual(k.known.get("cid-A"), ["0,0"]);
  assert.deepEqual(k.known.get("cid-B"), []);
  assert.deepEqual(k.known.get("cid-C"), ["2,0"]);
  assert.deepEqual(k.knowersOf(1, 0), []);
  assert.deepEqual(calls, [["putKnown", "cid-A", ["0,0"]], ["putKnown", "cid-B", []]]);
});

test("mapOf marks mine, foreign, empty", () => {
  const { homes, records, knowledge: k } = make();
  homes.load([]);
  const a = homes.placeHome("cid-A");
  const b = homes.placeHome("cid-B");
  const c = homes.placeHome("cid-C");
  records.putRec({ code: b.code, cid: "cid-B", label: "Bob", x: b.x, y: b.y, rules: "r", plugins: [] });
  k.addKnown("cid-A", b.x, b.y);
  k.addKnown("cid-A", c.x, c.y);
  const m = k.mapOf("cid-A", null);
  assert.equal(m.t, "map");
  assert.equal(m.here, null);
  const by = Object.fromEntries(m.squares.map((s) => [cellOf(s.x, s.y), s]));
  assert.equal(by[cellOf(a.x, a.y)].whose, "mine");
  assert.equal(by[cellOf(b.x, b.y)].whose, "foreign");
  assert.equal(by[cellOf(b.x, b.y)].label, "Bob");
  assert.deepEqual(by[cellOf(b.x, b.y)].home, { x: b.x, y: b.y }, "the owner's home square");
  assert.equal(by[cellOf(c.x, c.y)].home, null);
  assert.equal(by[cellOf(c.x, c.y)].whose, "empty");
  assert.equal(by[cellOf(c.x, c.y)].label, "");
  for (const f of m.fog) assert.ok(!by[cellOf(f.x, f.y)], "fog is not known");
  assert.equal(k.whoseOf(homes.grid.at(c.x, c.y), "cid-C"), "mine");
});

test("mapOf: every owned square is on every map, known or not (2026-12-06)", () => {
  const sockets = [sock("cid-A"), sock("cid-C")];
  const { homes, records, knowledge: k } = make([], sockets);
  homes.load([]);
  const a = homes.placeHome("cid-A");
  homes.placeHome("cid-B");
  const b = homes.grid.homeOf("cid-B");
  for (let i = 0; i < 6; i++) homes.placeHome("cid-x" + i);
  const far = homes.placeHome("cid-F");     // a square cid-A never saw
  records.putRec({ code: far.code, cid: "cid-F", label: "Fay", x: far.x, y: far.y, rules: "r", plugins: [] });
  assert.ok(!k.known.get("cid-A").includes(cellOf(far.x, far.y)));
  const m = k.mapOf("cid-A", null);
  const by = Object.fromEntries(m.squares.map((s) => [cellOf(s.x, s.y), s]));
  const f = by[cellOf(far.x, far.y)];
  assert.ok(f, "the far owned square is on the map");
  assert.equal(f.whose, "foreign");
  assert.equal(f.label, "Fay");
  assert.deepEqual(f.home, { x: far.x, y: far.y }, "with its owner's colour");
  assert.ok(!by[cellOf(b.x, b.y)], "a starter with no record stays unknown");
  assert.ok(by[cellOf(a.x, a.y)], "my own square");
  for (const g of m.fog) assert.ok(!by[cellOf(g.x, g.y)], "fog never doubles a shown square");
  // pushAll: every CID with a map hears it, online sockets only
  k.addKnown("cid-C", 0, 0);
  for (const s of sockets) s.sent.length = 0;
  k.pushAll();
  assert.deepEqual(sockets.map((s) => s.sent.length), [1, 1]);
});

test("pushMap sends one map message to each live socket of the CID", () => {
  const sockets = [sock("cid-A"), sock("cid-B"), sock("cid-A", 3), sock("cid-A")];
  const { homes, knowledge: k } = make([], sockets);
  k.pushMap("cid-A");                       // no grid yet: nothing
  assert.deepEqual(sockets.map((s) => s.sent.length), [0, 0, 0, 0]);
  homes.load([]);
  homes.placeHome("cid-A");
  k.pushMap("cid-A");
  assert.deepEqual(sockets.map((s) => s.sent.length), [1, 0, 0, 1]);
  assert.equal(sockets[0].sent[0].t, "map");
  // Market T3: the home square plus the market square
  assert.equal(sockets[0].sent[0].squares.length, 1 + homes.grid.markets().length);
  homes.placeHome("cid-B");
  k.addKnown("cid-B", 0, 0);
  const sq = homes.homeSq("cid-A");
  k.addKnown("cid-B", sq.x, sq.y);
  k.pushKnowers(sq.x, sq.y);
  assert.deepEqual(sockets.map((s) => s.sent.length), [2, 1, 0, 2]);
});

test("a loaded duplicate cell: forgetCell removes only the first copy, the CID stays a knower", () => {
  const calls = [];
  const { knowledge: k } = make(calls);
  k.load({ "cid-A": ["1,0", "2,0", "1,0"], "cid-B": ["1,0"] });
  k.forgetCell(1, 0);
  assert.deepEqual(k.known.get("cid-A"), ["2,0", "1,0"]);
  assert.deepEqual(k.known.get("cid-B"), []);
  assert.deepEqual(k.knowersOf(1, 0), ["cid-A"]);
  assert.deepEqual(k.knowersOf(1, 0), scan(k.known, 1, 0));
  assert.deepEqual(calls, [["putKnown", "cid-A", ["2,0", "1,0"]], ["putKnown", "cid-B", []]]);
});

test("load runs once, before any addKnown", () => {
  const { knowledge: k } = make();
  k.addKnown("cid-A", 0, 0);
  assert.throws(() => k.load({ "cid-B": ["0,0"] }));
});

test("mapOf gives each seat of my room its player's home square (the colour), never a CID", () => {
  const { homes, knowledge: k } = make();
  homes.load([]);
  const a = homes.placeHome("cid-A");
  const b = homes.placeHome("cid-B");
  const s = sock("cid-A");
  s.room = { N: 4, sq: { x: a.x, y: a.y }, seatCid: ["cid-A", null, "cid-B", "cid-nohome"] };
  s.idx = 0;
  const m = k.mapOf("cid-A", s);
  assert.deepEqual(m.seats, [{ x: a.x, y: a.y }, null, { x: b.x, y: b.y }, null]);
  assert.ok(!JSON.stringify(m).includes("cid-"), "no CID on the wire");
  assert.deepEqual(k.mapOf("cid-A", null).seats, []);
});

// owner 2026-12-06: every square also says its maze's normal tempo (the
// map's base), so the badge shows only off it; 100 without a normalOf
test("mapOf gives each square its normal tempo (the relay's normalOf)", () => {
  const { homes, knowledge: k } = make([], [], { normalOf: () => 160 });
  homes.load([]);
  homes.placeHome("cid-A");
  assert.equal(k.mapOf("cid-A", null).squares[0].normal, 160);
  const old = make();
  old.homes.load([]);
  old.homes.placeHome("cid-A");
  assert.equal(old.knowledge.mapOf("cid-A", null).squares[0].normal, 100);
});

// maze tempo Task 7: every square of the map carries its maze's tempo
test("mapOf gives each square its tempo (the relay's tempoOf); 100 without one", () => {
  const tempoOf = (sq) => (sq.tempo ?? 100);
  const { homes, knowledge: k } = make([], [], { tempoOf });
  homes.load([]);
  const a = homes.placeHome("cid-A"), b = homes.placeHome("cid-B");
  homes.grid.setTempo(b.code, 120);
  k.addKnown("cid-A", b.x, b.y);
  const by = Object.fromEntries(k.mapOf("cid-A", null).squares.map((s) => [cellOf(s.x, s.y), s]));
  assert.equal(by[cellOf(a.x, a.y)].tempo, 100);
  assert.equal(by[cellOf(b.x, b.y)].tempo, 120);
  // without a tempoOf (an older composition): 100
  const old = make();
  old.homes.load([]);
  old.homes.placeHome("cid-A");
  assert.equal(old.knowledge.mapOf("cid-A", null).squares[0].tempo, 100);
});

test("my square on the map carries its maze code and attackers; others carry neither", () => {
  const { homes, records, knowledge: k } = make([], [], { attackersOf: (code) => code === "ABC" ? 2 : 9 });
  homes.load([]);
  const a = homes.placeHome("cid-A");
  const b = homes.placeHome("cid-B");
  records.putRec({ code: "ABC", cid: "cid-A", label: "Ann", x: a.x, y: a.y, rules: "r", plugins: [] });
  records.putRec({ code: "XYZ", cid: "cid-B", label: "Bob", x: b.x, y: b.y, rules: "r", plugins: [] });
  k.addKnown("cid-A", b.x, b.y);
  const by = Object.fromEntries(k.mapOf("cid-A", null).squares.map((s) => [cellOf(s.x, s.y), s]));
  assert.equal(by[cellOf(a.x, a.y)].code, "ABC");
  assert.equal(by[cellOf(a.x, a.y)].attackers, 2);
  assert.equal("code" in by[cellOf(b.x, b.y)], false);
  assert.equal("attackers" in by[cellOf(b.x, b.y)], false);
});

// admin world map Task 1: pushAll tells its listeners (the admin map)
test("onPushAll: every listener runs on pushAll, after the players' maps", () => {
  const sockets = [sock("cid-A")];
  const { homes, knowledge: k } = make([], sockets);
  homes.load([]);
  homes.placeHome("cid-A");
  const heard = [];
  k.onPushAll(() => heard.push(sockets[0].sent.length));
  k.onPushAll(() => heard.push("second"));
  k.pushAll();
  assert.deepEqual(heard, [1, "second"]);
});

test("owner 2026-12-08: my lobby line's map also says where I play (here), not null", () => {
  // the page has two sockets: the room's and the lobby line (the shop, the
  // fee); both get the map, and the one heard last used to wipe "here"
  const inRoom = sock("cid-A"), lobby = sock("cid-A");
  const { homes, knowledge: k } = make([], [inRoom, lobby]);
  homes.load([]);
  homes.placeHome("cid-A");
  const sq = homes.homeSq("cid-A");
  inRoom.room = { sq, N: 1, seatCid: ["cid-A"] };
  inRoom.idx = 0;
  k.pushMap("cid-A");
  assert.deepEqual(inRoom.sent[0].here, { x: sq.x, y: sq.y });
  assert.deepEqual(lobby.sent[0].here, { x: sq.x, y: sq.y });
  // out of every room: no here anywhere
  inRoom.room = null; inRoom.idx = -1;
  k.pushMap("cid-A");
  assert.equal(inRoom.sent[1].here, null);
  assert.equal(lobby.sent[1].here, null);
});

// Market T3: the market square is on every map (guest and brand-new player too)
test("market T3: whoseOf is market first, for a guest too; a new player's map has it", () => {
  const { homes, knowledge: k } = make();
  homes.load([]);
  homes.placeHome("cid-A");
  const mk = homes.grid.markets()[0];
  const sq = homes.grid.at(mk.x, mk.y);
  assert.equal(k.whoseOf(sq, null), "market");
  assert.equal(k.whoseOf(sq, "cid-A"), "market");
  assert.deepEqual(k.mineExtra(sq, "market"), {});
  const m = k.mapOf("cid-NEW", sock("cid-NEW"));
  const s = m.squares.find((q) => q.x === mk.x && q.y === mk.y);
  assert.ok(s, "the market square is on a brand-new player's map");
  assert.equal(s.whose, "market");
  assert.ok(k.mapOf(null, sock(null)).squares.some((q) => q.whose === "market"), "a guest sees it");
});

// the market's existing neighbours are fog on everyone's map (so it is not an island)
test("market fog: a player who knows nothing near the market sees its existing neighbours as fog", () => {
  const { homes, knowledge: k } = make();
  homes.load([]);
  const mk = homes.grid.markets()[0];
  const nbs = Object.keys(WORLD.sides).map((s) => homes.grid.neighbour(mk.x, mk.y, s)).filter(Boolean);
  const want = nbs.map((n) => cellOf(n.x, n.y)).sort();
  assert.ok(want.length > 0 && want.length <= Object.keys(WORLD.sides).length);
  const m = k.mapOf("cid-NEW", sock("cid-NEW"));
  assert.deepEqual(m.fog.map((f) => cellOf(f.x, f.y)).sort(), want, "only existing cells, each once");
  assert.ok(m.fog.every((f) => Object.keys(f).sort().join() === "x,y"));
  // a neighbour the player knows is a square, not a second (fog) copy
  k.addKnown("cid-NEW", nbs[0].x, nbs[0].y);
  const m2 = k.mapOf("cid-NEW", sock("cid-NEW"));
  assert.ok(m2.squares.some((q) => q.x === nbs[0].x && q.y === nbs[0].y));
  assert.ok(!m2.fog.some((f) => f.x === nbs[0].x && f.y === nbs[0].y));
  const keys = m2.fog.map((f) => cellOf(f.x, f.y));
  assert.equal(new Set(keys).size, keys.length, "no duplicate fog");
});

test("clan frame: an owned square carries its owner's clan frame colour (frameOf); none without a clan", () => {
  const frames = { "cid-B": "#ff5ec8" };
  const { homes, records, knowledge: k } = make([], [], { frameOf: (cid) => frames[cid] || null });
  homes.load([]);
  const a = homes.placeHome("cid-A"), b = homes.placeHome("cid-B");
  records.putRec({ code: a.code, cid: "cid-A", label: "Ana", x: a.x, y: a.y, rules: "r", plugins: [] });
  records.putRec({ code: b.code, cid: "cid-B", label: "Bob", x: b.x, y: b.y, rules: "r", plugins: [] });
  const by = Object.fromEntries(k.mapOf("cid-A", null).squares.map((s) => [cellOf(s.x, s.y), s]));
  assert.equal(by[cellOf(b.x, b.y)].frame, "#ff5ec8");
  assert.equal(Object.hasOwn(by[cellOf(a.x, a.y)], "frame"), false, "no clan: no frame field");
});

test("clan frame: without frameOf no square has a frame", () => {
  const { homes, records, knowledge: k } = make();
  homes.load([]);
  const b = homes.placeHome("cid-B");
  records.putRec({ code: b.code, cid: "cid-B", label: "Bob", x: b.x, y: b.y, rules: "r", plugins: [] });
  assert.ok(k.mapOf("cid-A", null).squares.every((s) => !Object.hasOwn(s, "frame")));
});

test("clan frame: a home square with no maze record yet still carries its owner's frame", () => {
  const { homes, knowledge: k } = make([], [], { frameOf: (cid) => (cid === "cid-A" ? "#5ff2d8" : null) });
  homes.load([]);
  const a = homes.placeHome("cid-A");
  const sq = k.mapOf("cid-A", null).squares.find((s) => s.x === a.x && s.y === a.y);
  assert.equal(sq.whose, "mine");
  assert.equal(sq.frame, "#5ff2d8");
});

test("mapOf gives three characters of each seat's and each owned square's player, never the CID", () => {
  const { homes, knowledge: k } = make();
  homes.load([]);
  const a = homes.placeHome("9e1f6a77"), s = sock("9e1f6a77");
  s.room = { N: 3, sq: { x: a.x, y: a.y }, seatCid: ["9e1f6a77", null, "0bc55511"] };
  s.idx = 0;
  const m = k.mapOf("9e1f6a77", s);
  assert.deepEqual(m.tags, ["9E1", null, "0BC"]);
  assert.equal(m.squares.find((q) => q.x === a.x && q.y === a.y).tag, "9E1");
  assert.ok(!/9e1f6a77|0bc55511/i.test(JSON.stringify(m)), "no CID on the wire");
  assert.deepEqual(k.mapOf("9e1f6a77", null).tags, []);
});
