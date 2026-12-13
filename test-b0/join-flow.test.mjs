// join-flow.test.mjs — SOLID split Task 13: JoinFlow, the join/create chain
// of steps (server/join/). Real RoomRegistry, PortalEntry, Wallets and
// Transits and the real wire helpers; fake world, maps, rules and the
// collaborators that only take a call (each call is logged in `muts`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { JoinFlow } = require("../server/join/join-flow.cjs");
const { STEPS } = require("../server/join/steps.cjs");
const { refuse, refuseC } = require("../server/protocol/wire.cjs");
const { RoomRegistry } = require("../server/rooms/room-registry.cjs");
const { PortalEntry, VIA_HOWS } = require("../server/portal/portal-entry.cjs");
const { Transits } = require("../server/transit/transits.cjs");
const { RelayEvents } = require("../server/events.cjs");
const Wallet = require("../relay-wallet.cjs");

const TODAY = ["inRoom", "entry", "revive", "via", "cool", "mate", "fee", "ownedCreate", "squareEntry",
               "private", "proto", "rules", "map", "worldOpts", "conquestId", "mazeCode",
               "deadRoom", "roomRules", "codeTaken", "moveRecord", "ended", "newRoom",
               "sleeping", "running", "seat"];
const CHECKS = new Set(["inRoom", "cool", "mate", "squareEntry", "private", "proto", "rules", "map",
                        "worldOpts", "conquestId", "mazeCode", "roomRules", "codeTaken", "ended"]);

const sock = (cid, extra = {}) => {
  const s = { cid, readyState: 1, sent: [], room: null, idx: -1, ...extra };
  s.send = (m) => s.sent.push(JSON.parse(m));
  return s;
};

// the transit's square MAZE-1-1 (owned by cid-O), its west neighbour MAZE-0-1
const SQ = { x: 1, y: 1, gen: 1, code: "MAZE-1-1", form: "f1", seed: 7, owner: "cid-O" };
const make = ({ steps = STEPS, cools = new Map(), owned = new Map(), mates = () => false } = {}) => {
  const muts = [];
  const mut = (name) => (...a) => { muts.push([name, ...a]); };
  const clock = { now: () => 100000 };
  const registry = new RoomRegistry({ endedMs: 60000, clock });
  const grid = {
    byCode: (code) => (code === SQ.code ? SQ : null),
    neighbour: (x, y, side) => (side === "w" ? { code: "MAZE-0-1" } : null),
  };
  const homes = { grid, placeHome: (cid) => { muts.push(["placeHome", cid]); return SQ; } };
  const records = {
    get: () => undefined, has: () => false, recAt: () => ({ cid: "cid-O" }),
    ownedRec: (r) => owned.get(r.code) || null, ownedBy: () => null, starterOk: () => false,
    dropRec: mut("dropRec"), putRec: mut("putRec"),
  };
  const knowledge = { whoseOf: () => "foreign" };
  const store = { addPoints: () => Promise.resolve() };
  const wallets = Wallet.createWallets(store, () => () => {});
  const portal = new PortalEntry({ homes, records, knowledge, wallets, feeOf: () => 20,
                                   world: { forms: [{ map: "f1", portals: { w: [0, 5] } }] },
                                   notAttack: new Set(["transit", "enter", "own"]), mates });
  const transits = new Transits({ wallets, records, homes: { grid: null }, knowledge: {},
                                  events: new RelayEvents(), timeline: { pushLog: () => {} },
                                  seatAttacks: () => false, attackersIn: () => 0,
                                  tagOf: (c) => "t-" + c, clients: () => [] });
  const roomSleep = {
    buildOwnedRoom: () => null, dropRoom: mut("dropRoom"), napNow: () => false,
    killRoom: (r, why) => { muts.push(["killRoom", r.code, why]); registry.delete(r.code);
                            registry.markEnded(r.code, { seed: r.seed }); },
  };
  const flow = new JoinFlow({
    steps, registry, records, homes, portal, wallets, transits, roomSleep,
    cooldowns: { coolLeft: (r, cid) => cools.get(cid) || 0, coolTicksOf: (n) => n },
    roomWake: { watchAsleep: mut("watchAsleep"), wakeRoom: mut("wakeRoom"),
                watchRunning: mut("watchRunning") },
    vacancy: { roomLive: (r) => r.players.some((p) => p && p.readyState === 1),
               markRoom: mut("markRoom") },
    conquests: { pinGhosts: mut("pinGhosts") },
    seats: { seatsChanged: mut("seatsChanged") },
    queries: { reserved: () => false },
    handover: { giveSeat: (...a) => { muts.push(["giveSeat"]); return false; } },
    ownerCommands: { noteSeatCid: mut("noteSeatCid") },
    outcomes: { noteFrom: mut("noteFrom"), oFrontier: () => 0 },
    lockstep: { doStart: mut("doStart") },
    timeline: { pushLog: mut("pushLog") },
    clock, refuse, refuseC,
    viaHows: VIA_HOWS, notAttack: new Set(["transit", "enter", "own"]),
    proto: 1, stdIds: ["std"],
    pluginsOf: (ids) => ids.map((id) => ({ id })),
    rulesHexOf: (set) => "hex-" + set.map((p) => p.id).join("+"),
    createWorld: (o) => { if (o.bad) throw new Error("bad"); return {}; },
    roomMaps: { rulesMapOf: (name) => (name === "nomap" ? null : {}), geoOf: () => ({}) },
    maps: { MAPS: { default: "classic" } },
    worldOptsMax: 1024, siegeSeats: 4, maxN: 16, hotDefault: () => true,
    randomSeed: () => 42,
    gameNums: () => ({}),
  });
  return { flow, registry, wallets, muts };
};
const live = (code, extra = {}) => ({ code, players: [sock("cid-L")], N: 2, hot: true,
                                      started: false, ...extra });

test("steps run in today's order", () => {
  assert.deepEqual(STEPS.map((s) => s.name), TODAY);
  for (const s of STEPS) {
    assert.equal(s.kind, CHECKS.has(s.name) ? "check" : "act", s.name);
    assert.equal(typeof s.run, "function");
  }
  assert.ok(Object.isFrozen(STEPS));
});

test("a request failing two checks gets today's first refusal", () => {
  // a bad proto and a bad rules hash: proto first, in the bundle's place
  const a = make();
  const ws = sock("cid-A");
  a.flow.onJoin(ws, { t: "join", room: "R1", proto: 2, rules: "nope", plugins: ["x"] });
  assert.deepEqual(ws.sent, [{ t: "C", refused: true, key: "refused.proto" }]);
  // a foreign CID to a private room and a bad proto: private first
  const b = make();
  b.registry.set("P1", live("P1", { kind: "conquest", creator: "cid-C" }));
  const ws2 = sock("cid-X");
  b.flow.onJoin(ws2, { t: "join", room: "P1", proto: 2 });
  assert.deepEqual(ws2.sent, [{ t: "refused", key: "refused.private" }]);
  // an unknown map and a bad worldOpts: the map first, named
  const c = make();
  const ws3 = sock("cid-A");
  c.flow.onCreate(ws3, { t: "create", room: "R2", proto: 1, rules: "hex-std", map: "nomap",
                         worldOpts: [] });
  assert.deepEqual(ws3.sent, [{ t: "C", refused: true, key: "refused.noMap",
                                args: { map: "nomap" } }]);
});

test("the fee is taken before the refusals that follow it today", () => {
  const via = { how: "transit", from: "MAZE-0-1", side: "w", fee: 20 };
  const run = (setup, m) => {
    const t = make();
    t.wallets.load({ "cid-T": 50 });
    if (setup) setup(t);
    const seen = [];
    const ws = sock("cid-T");
    ws.send = (s) => seen.push(["send", JSON.parse(s).key,
                                t.wallets.points("cid-T"), t.wallets.points("cid-O")]);
    const log = console.log;
    console.log = (line) => seen.push(["log", line]);
    try { t.flow.onJoin(ws, { t: "join", room: SQ.code, via, ...m }); } finally { console.log = log; }
    return { seen, t, ws };
  };
  // the fee goes to the owner, THEN proto refuses (paid at that moment),
  // then the turn's end gives it back
  const a = run(null, { proto: 2 });
  assert.deepEqual(a.seen, [
    ["log", "[stая MAZE-1-1] транзит: платени 20 т. на собственика"],
    ["send", "refused.proto", 30, 20],
    ["log", "[stая MAZE-1-1] " + "join с друг proto — отказ"],
    ["log", "[stая MAZE-1-1] транзит без място — таксата се връща"],
  ]);
  assert.equal(a.t.wallets.points("cid-T"), 50);
  assert.equal(a.t.wallets.points("cid-O"), 0);
  assert.equal(a.ws.paid, undefined);
  // private too comes after the fee
  const b = run((t) => t.registry.set(SQ.code, live(SQ.code, { kind: "conquest", creator: "cid-C" })),
                { proto: 1, rules: "hex-std" });
  assert.deepEqual(b.seen.map((e) => e.slice(0, 4)).filter((e) => e[0] === "send"),
                   [["send", "refused.private", 30, 20]]);
  assert.equal(b.t.wallets.points("cid-T"), 50);
  // a fee other than the one the entrant saw: refused, nothing moves
  const c = run(null, { via: { ...via, fee: 25 }, proto: 1 });
  assert.deepEqual(c.seen.filter((e) => e[0] === "send"), [["send", "refused.fee", 50, 0]]);
  // the via is checked before the fee: a bad via pays nothing
  const d = run(null, { via: { ...via, side: "e" }, proto: 1 });
  assert.deepEqual(d.seen.filter((e) => e[0] === "send"), [["send", "refused.via", 50, 0]]);
  // cannot pay: the wallet's refusal, nothing moves
  const e = run((t) => t.wallets.load({ "cid-T": 5 }), { proto: 1 });
  assert.equal(e.seen.filter((x) => x[0] === "send").length, 1);
  assert.equal(e.t.wallets.points("cid-T"), 5);
  assert.equal(e.t.wallets.points("cid-O"), 0);
});

// a shallow picture of an object: its own keys, primitives by value, the
// rest by identity (arrays, Maps and Sets by their items)
const pic = (o) => (o ? Object.entries(o).map(([k, v]) =>
  [k, v instanceof Map || v instanceof Set ? [...v] : Array.isArray(v) ? v.slice() : v]) : o);
const state = (t, ctx) => ({
  ws: pic(ctx.ws), r: pic(ctx.r), rooms: [...t.registry.rooms.entries()],
  ended: [...t.registry._ended.entries()], nicks: [...t.registry._nickRooms.entries()],
  pts: [t.wallets.points("cid-A"), t.wallets.points("cid-O"), t.wallets.points("cid-L")],
  muts: t.muts.length,
});

test("a check step changes nothing", () => {
  const ran = new Set();
  const refusing = [
    // [setup, socket cid, message, the refusal]
    [(t) => t.registry.set("OW1", live("OW1")), null, { t: "join", room: "OW1" }, "refused.noId", { own: "OW1" }],
    [(t) => t.registry.set("OW1", live("OW1")), "cid-A", { t: "join", room: "OW1" }, "refused.cool",
     { own: "OW1", cool: 3000 }],
    [(t) => t.registry.set("OW1", live("OW1")), "cid-A", { t: "join", room: "OW1" }, "refused.clanmate",
     { own: "OW1", mate: true }],
    [(t) => t.registry.set("P1", live("P1", { kind: "conquest", creator: "cid-C" })), "cid-A",
     { t: "join", room: "P1" }, "refused.private"],
    [null, "cid-A", { t: "join", room: "R", proto: 2 }, "refused.proto"],
    [null, "cid-A", { t: "join", room: "R", rules: "hex-std" }, "refused.proto"],
    [null, "cid-A", { t: "create", room: "R", proto: 1, plugins: ["std"] }, "refused.rules"],
    [null, "cid-A", { t: "create", room: "R", proto: 1, rules: "bad" }, "refused.rules"],
    [null, "cid-A", { t: "create", room: "R", proto: 1, rules: "hex-std", map: "nomap" }, "refused.noMap"],
    [null, "cid-A", { t: "create", room: "R", proto: 1, rules: "hex-std", worldOpts: { bad: 1 } },
     "refused.worldOpts"],
    [null, null, { t: "create", room: "R", conquest: true }, "refused.noId"],
    [null, "cid-A", { t: "join", room: "MAZE-9" }, "refused.private"],
    [(t) => t.registry.set("L1", live("L1", { rules: "hex-other", proto: 1 })), "cid-A",
     { t: "join", room: "L1", proto: 1, rules: "hex-std" }, "refused.rules"],
    [(t) => t.registry.set("L2", live("L2")), "cid-A",
     { t: "create", room: "L2", conquest: true }, "refused.codeTaken"],
    [(t) => t.registry.markEnded("E1", { seed: 1 }), "cid-A", { t: "join", room: "E1" }, "refused.ended"],
  ];
  for (const [setup, cid, m, key, opt = {}] of refusing) {
    let t = null;
    const watched = STEPS.map((s) => (s.kind !== "check" ? s : {
      name: s.name, kind: s.kind,
      run: (ctx, flow) => {
        const before = state(t, ctx);
        const out = s.run(ctx, flow);
        assert.deepEqual(state(t, ctx), before, s.name + " changed something on " + key);
        ran.add(s.name);
        return out;
      },
    }));
    t = make({ steps: watched,
               owned: new Map(opt.own ? [[opt.own, { code: opt.own, cid: "cid-O" }]] : []),
               mates: (a, b) => !!opt.mate && a === "cid-O" && b === "cid-A",
               cools: new Map(opt.cool ? [["cid-A", opt.cool]] : []) });
    if (setup) setup(t);
    const ws = sock(cid);
    if (m.t === "create") t.flow.onCreate(ws, m); else t.flow.onJoin(ws, m);
    assert.equal(ws.sent.length, 1, key);
    assert.equal(ws.sent[0].key, key, JSON.stringify(m));
  }
  assert.deepEqual([...CHECKS].filter((n) => !ran.has(n)), []);
});

test("create on a dead code makes a new room", () => {
  const t = make();
  const dead = sock("cid-L", { readyState: 3 });
  const old = { code: "ABC", seed: 9, players: [dead, null], N: 2, hot: true, started: true };
  t.registry.set("ABC", old);
  const ws = sock("cid-A");
  t.flow.onCreate(ws, { t: "create", room: "ABC", nick: "ann" });
  assert.deepEqual(t.muts[0], ["killRoom", "ABC", "нов мазе по същия код"]);
  const r = t.registry.get("ABC");
  assert.notEqual(r, old);
  assert.equal(r.seed, 42);
  assert.equal(r.started, false);
  assert.equal(r.host, "ann");
  assert.equal(t.registry.endedInfo("ABC"), null);
  assert.equal(t.registry.nickRoom("cid-a"), "ABC");
  assert.equal(ws.room, r);
  assert.equal(ws.idx, 0);
  assert.equal(r.players[0], ws);
  assert.deepEqual(ws.sent, []);
});

test("a socket already in a room is not moved, the turn still settles", () => {
  const t = make();
  t.wallets.load({ "cid-T": 50 });
  const ws = sock("cid-T", { room: {}, paid: { fee: 20, to: "cid-O", code: "X" } });
  t.flow.onJoin(ws, { t: "join", room: "R" });
  assert.deepEqual(ws.sent, []);
  assert.equal(ws.paid, undefined);
});

// clans part 2 (owner 2026-12-10): a clanmate of the owner (a full clan)
// passes in transit for no fee and never attacks the mate's maze
test("clan mates: a mate's transit pays nothing; another entrant pays the fee", () => {
  const via = { how: "transit", from: "MAZE-0-1", side: "w", fee: 0 };
  const t = make({ mates: (a, b) => a === "cid-O" && b === "cid-T" });
  t.wallets.load({ "cid-T": 50 });
  const ws = sock("cid-T");
  const log = console.log;
  console.log = () => {};
  try { t.flow.onJoin(ws, { t: "join", room: SQ.code, via, proto: 2 }); } finally { console.log = log; }
  assert.deepEqual(ws.sent.map((m) => m.key), ["refused.proto"]);
  assert.equal(t.wallets.points("cid-T"), 50);
  assert.equal(t.wallets.points("cid-O"), 0);
  assert.equal(ws.paid, undefined);
  // a mate who saw an old fee (not 0) is refused like any changed fee
  const u = make({ mates: (a, b) => a === "cid-O" && b === "cid-T" });
  const w2 = sock("cid-T");
  console.log = () => {};
  try { u.flow.onJoin(w2, { t: "join", room: SQ.code, via: { ...via, fee: 20 }, proto: 1 }); }
  finally { console.log = log; }
  assert.deepEqual(w2.sent.map((m) => m.key), ["refused.fee"]);
});

test("clan mates: an attack on a mate's maze is refused; a transit or a stranger is not", () => {
  const own = (t) => t.registry.set("OW1", live("OW1"));
  const run = (cid, m, mate) => {
    const t = make({ owned: new Map([["OW1", { code: "OW1", cid: "cid-O" }]]),
                     mates: (a, b) => mate && a === "cid-O" && b === cid });
    own(t);
    const ws = sock(cid);
    const log = console.log;
    console.log = () => {};
    try { t.flow.onJoin(ws, { t: "join", room: "OW1", proto: 2, ...m }); } finally { console.log = log; }
    return ws.sent.map((x) => x.key);
  };
  assert.deepEqual(run("cid-A", {}, true), ["refused.clanmate"]);
  assert.deepEqual(run("cid-A", {}, false), ["refused.proto"]);
  assert.notDeepEqual(run("cid-A", { watch: true }, true), ["refused.clanmate"]);
});
