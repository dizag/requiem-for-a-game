// session-parts.test.mjs — final review I2 on the page: SessionOpener's deps
// are checked when it is built and held as named collaborators (LoopMaker,
// RelayDialer); EXIT (RoomExit) and ?dev=visit (DevVisitSession) are their
// own classes. Fakes only: no DOM, no relay.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PageState } from "../src/app/session/page-state.js";
import { SessionOpener } from "../src/app/session/session-opener.js";
import { LoopMaker } from "../src/app/session/loop-maker.js";
import { RelayDialer } from "../src/app/session/relay-dialer.js";
import { RoomExit } from "../src/app/session/room-exit.js";
import { DevVisitSession } from "../src/app/session/dev-visit-session.js";

const loopParts = (log) => ({
  core: { c: 1 }, render: { r: 1 }, huds: { h: 1 }, replay: () => null,
  inputs: () => { log.push("inputs"); return ["keys"]; },
  makeWorld: (...a) => { log.push(["makeWorld", ...a]); return null; },
  createLoop: (opts) => { log.push(["createLoop", Object.keys(opts)]); return { opts }; },
  hooksFor: (net) => { log.push(["hooksFor", net]); return { net }; },
});
const dialParts = (log) => ({
  relay: { url: "ws://x/room", rulesHex: "abcd", plugins: ["p"] },
  createRelayNet: (opts) => { log.push(["createRelayNet", Object.keys(opts)]); return { opts }; },
  onSignal: (m) => log.push(["signal", m]), onTransit: (m) => log.push(["transit", m]),
  onMap: (m) => log.push(["map", m]),
});
const pageParts = () => ({
  state: new PageState(), shell: {}, lobby: {}, alertBar: {}, fetch: () => null, stayEnd: () => {},
});

test("a missing dep fails when the class is built", () => {
  const all = { ...pageParts(), ...loopParts([]), ...dialParts([]) };
  for (const gone of Object.keys(all)) {
    const deps = { ...all };
    delete deps[gone];
    assert.throws(() => new SessionOpener(deps), new RegExp("needs " + gone), gone);
  }
  assert.throws(() => new SessionOpener({ ...all, createLoop: {} }), /createLoop \(a function\)/);
  assert.throws(() => new RoomExit({ leave: () => {}, openLobby: () => {}, location: {} }), /history/);
  assert.throws(() => new DevVisitSession({ state: {}, loops: {}, createBot: () => {} }),
                /createVisitPolicy/);
});

test("LoopMaker makes each shape with today's options, in today's order", () => {
  const log = [];
  const lm = new LoopMaker(loopParts(log));
  const solo = lm.solo(() => { log.push("seed"); return 5; });
  assert.deepEqual(log, ["inputs", "seed", ["hooksFor", null],
    ["createLoop", ["core", "net", "render", "hud", "inputs", "seed", "makeWorld", "hooks"]]]);
  assert.equal(solo.opts.seed, 5);
  assert.equal(solo.opts.net, null);
  log.length = 0;
  const net = { n: 1 };
  const room = lm.room(net, { code: "R" });
  assert.deepEqual(log.at(-1), ["createLoop",
    ["core", "net", "render", "hud", "inputs", "room", "makeWorld", "replay", "hooks"]]);
  assert.deepEqual(room.opts.hooks, { net });
  log.length = 0;
  const visit = lm.visit(9, () => { log.push("bot"); return "bot"; });
  assert.deepEqual(log.slice(0, 3), ["inputs", "bot", ["hooksFor", null]]);
  assert.deepEqual(log.at(-1), ["createLoop",
    ["core", "net", "render", "hud", "seed", "inputs", "makeWorld", "hooks"]]);
  assert.deepEqual(visit.opts.inputs, ["keys", "bot"]);
  visit.opts.makeWorld(3);
  assert.deepEqual(log.at(-1), ["makeWorld", 3, 2, { mode: "conquest" }]);
});

test("RelayDialer opens the socket with today's options", () => {
  const log = [];
  const d = new RelayDialer(dialParts(log));
  const isLive = () => false;
  const net = d.dial({ url: undefined, id: "CID", warm: null, isLive });
  assert.deepEqual(log[0], ["createRelayNet",
    ["url", "id", "rulesHex", "plugins", "warm", "isLive", "onSignal", "onTransit", "onMap"]]);
  assert.equal(net.opts.url, "ws://x/room");
  assert.equal(net.opts.isLive, isLive);
  assert.equal(d.dial({ url: "ws://y", id: "CID" }).opts.url, "ws://y");
  net.opts.onSignal("s"); net.opts.onTransit("t"); net.opts.onMap("m");
  assert.deepEqual(log.slice(-3), [["signal", "s"], ["transit", "t"], ["map", "m"]]);
});

test("RoomExit forgets the room link, leaves, then opens the lobby", async () => {
  const log = [];
  const location = { href: "http://h/p?room=ABC&seat=1&lang=bg#x" };
  const history = { replaceState: (a, b, url) => log.push("url:" + url) };
  const ex = new RoomExit({ leave: async () => { log.push("leave"); },
                            openLobby: () => log.push("lobby"), location, history });
  await ex.exitRoom();
  assert.deepEqual(log, ["url:/p?lang=bg#x", "leave", "lobby"]);
});

test("DevVisitSession starts a local 2-hero visit", () => {
  const log = [];
  const state = new PageState();
  const loop = { start: () => log.push("start"), begin: () => log.push("begin") };
  const loops = { visit: (seed, bot) => { log.push(["visit", typeof seed]); bot(); return loop; } };
  const dv = new DevVisitSession({ state, loops,
    createBot: (o) => { log.push(["bot", o.policy]); return "bot"; },
    createVisitPolicy: (o) => { log.push(["policy", typeof o.seed]); return "pol"; } });
  assert.equal(dv.devVisit(), loop);
  assert.deepEqual(log, [["visit", "number"], ["policy", "number"], ["bot", "pol"], "start", "begin"]);
  assert.deepEqual(state.cur, { loop, net: null });
});
