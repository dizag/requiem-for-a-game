// session-opener.test.mjs — SOLID split Task 16: SessionOpener, the page's
// open / leave of a session (moved from main.js play / leave / soloNow).
// Fakes only: no DOM, no relay.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PageState } from "../src/app/session/page-state.js";
import { SessionOpener } from "../src/app/session/session-opener.js";

function rig(o){
  const log = [];
  const state = new PageState();
  const shell = {
    cid: "CID-1", params: {},
    loadMap: async (f, name) => { log.push("loadMap:" + name); },
    fetchRoomMap: async (f, code) => { log.push("fetchRoomMap:" + code); return (o && o.rows) || []; },
    conquestCode: () => "MAZE-NEW",
    myNick: () => "ana",
    mapFile: () => "",
  };
  const lobby = { setRefused(m){ log.push("refused:" + m); }, open(){ log.push("open"); }, close(){} };
  const alertBar = { code: () => "", hide(){ log.push("hide"); } };
  const nets = [], loops = [];
  const opener = new SessionOpener({
    state, shell, lobby, alertBar,
    core: {}, render: {}, huds: {}, inputs: () => ["keys"], makeWorld: () => null,
    replay: () => null, fetch: () => null,
    relay: { url: "ws://x/room", rulesHex: "abcd", plugins: ["p"] },
    createRelayNet(opts){
      const net = {
        opts,
        home: async () => (o && o.home) || null,
        status: () => ({ owned: false, ...((o && o.refused) || (o && o.lost ? { refused: "refused.noRound", refusedState: "none" } : { refused: "" })) }),
        close: async (a) => { log.push("close"); },
      };
      nets.push(net);
      return net;
    },
    createLoop(opts){
      const loop = {
        opts,
        start: async () => {
          log.push("start");
          // lost: the relay refuses a join, never a create (my maze anew)
          if (o && (o.lost || o.refused) && !opts.room.opts.create) throw new Error("gone");
          if (o && o.failCreate && opts.room.opts.create) throw new Error("no start");
        },
        saveOwned: () => { log.push("saveOwned"); return false; },
        stop: () => { log.push("stop"); },
        deadMs: () => null,
      };
      loops.push(loop);
      return loop;
    },
    hooksFor: (net) => ({ net }),
    stayEnd: () => { log.push("stayEnd"); },
    onSignal(){}, onTransit(){}, onMap(){},
    say: (k) => { log.push("say:" + k); },
    ...(o && o.stale ? { stale: o.stale(log) } : {}),
  });
  return { log, state, opener, nets, loops };
}

test("maze pick opens the home square on its own map", async () => {
  const { log, state, opener, nets, loops } = rig({ home: { code: "MAZE-H", map: "sq-3.json" } });
  await opener.play({ kind: "maze" });
  assert.equal(nets.length, 1);
  assert.equal(nets[0].opts.url, "ws://x/room");
  assert.equal(nets[0].opts.id, "CID-1");
  assert.ok(log.includes("loadMap:sq-3.json"));
  assert.ok(!log.some((l) => l.startsWith("fetchRoomMap")));
  const room = loops[0].opts.room;
  assert.equal(room.code, "MAZE-H");
  assert.deepEqual(room.opts, { create: true, mode: "conquest", worldOpts: { mode: "conquest" }, nick: "ana" });
  assert.equal(state.curCode, "MAZE-H");
  assert.equal(state.cur.net, nets[0]);
});

test("a pick by code loads the room's map from the relay", async () => {
  const { log, opener, loops } = rig({ rows: [{ code: "MAZE-X", map: "sq-7.json" }] });
  await opener.play({ kind: "join", code: "MAZE-X" });
  assert.deepEqual(log.filter((l) => l.startsWith("fetchRoomMap") || l.startsWith("loadMap")),
                   ["fetchRoomMap:MAZE-X", "loadMap:sq-7.json"]);
  assert.equal(loops[0].opts.room.code, "MAZE-X");
  assert.equal(loops[0].opts.room.opts.create, false);
});

test("leave reports the stay before closing", async () => {
  const { log, state, opener } = rig();
  const net = { status: () => ({ owned: true }), close: async () => { log.push("close"); } };
  state.cur = {
    loop: { saveOwned: () => { log.push("saveOwned"); return false; }, stop: () => { log.push("stop"); },
            deadMs: () => null },
    net,
  };
  state.curCode = "MAZE-A";
  await opener.leave();
  assert.deepEqual(log, ["stayEnd", "saveOwned", "stop", "close"]);
  assert.equal(state.cur, null);
  assert.equal(state.curCode, "");
  assert.equal(state.owned, true);
  // nothing open: no stay, nothing to close
  log.length = 0;
  await opener.leave();
  assert.deepEqual(log, []);
});

test("solo starts without a relay", async () => {
  const { log, state, opener, nets, loops } = rig();
  await opener.play({ kind: "solo", seed: 5 });
  assert.equal(nets.length, 0);
  assert.equal(loops.length, 1);
  assert.equal(loops[0].opts.net, null);
  assert.equal(loops[0].opts.seed, 5);
  assert.deepEqual(loops[0].opts.hooks, { net: null });
  assert.deepEqual(log, ["refused:", "loadMap:undefined", "start"]);
  assert.equal(state.cur.net, null);
});

// a BACK link to my maze the relay no longer has (restarted): my maze opens
// anew instead of the refusal; a foreign room still shows the refusal
test("a lost BACK link to my maze opens my maze anew", async () => {
  const { log, opener, nets, loops } = rig({ lost: true });
  await opener.play({ kind: "join", code: "MAZE-NEW", resumeSeat: 0 });
  assert.equal(nets.length, 2);
  assert.equal(loops[1].opts.room.code, "MAZE-NEW");
  assert.equal(loops[1].opts.room.opts.create, true);
  assert.ok(!log.some((l) => l.startsWith("refused:refused")));
});

test("a lost BACK link to any room after a reload opens my maze", async () => {
  const { log, opener, nets, loops } = rig({ lost: true });
  await opener.play({ kind: "join", code: "MAZE-OTHER", resumeSeat: 0 });
  assert.equal(nets.length, 2);
  assert.equal(loops[1].opts.room.opts.create, true);
  // seat states Task 4: a foreign room gone -> home, with its line
  assert.equal(log[log.length - 1], "say:net.roomGoneHome");
});

// final review minor: my maze's own start refused — the list, no line over it
test("a lost BACK link: no home line when my maze does not start", async () => {
  const { log, opener, nets } = rig({ lost: true, failCreate: true });
  await opener.play({ kind: "join", code: "MAZE-OTHER", resumeSeat: 0 });
  assert.equal(nets.length, 2);
  assert.ok(!log.some((l) => l.startsWith("say:")), log.join(","));
});

test("a BACK link refused for good (seat taken) shows the list", async () => {
  const { log, opener, nets } = rig({ refused: { refused: "refused.seatTaken", refusedState: "taken" } });
  await opener.play({ kind: "join", code: "MAZE-OTHER", resumeSeat: 0 });
  assert.equal(nets.length, 1);
  assert.deepEqual(log.slice(-2), ["refused:gone", "open"]);
});

test("a lost foreign room joined by code shows the refusal", async () => {
  const { log, opener, nets } = rig({ lost: true });
  await opener.play({ kind: "join", code: "MAZE-OTHER" });
  assert.equal(nets.length, 1);
  assert.deepEqual(log.slice(-2), ["refused:gone", "open"]);
});

// owner 2026-12-20: a page older than the server's numbers, passing to another maze
const staleSays = (yes) => (log) => ({ refused: (k) => { log.push("stale:" + k); return yes; },
                                       opened: () => { log.push("opened"); } });
test("a stale page's refusal: the page reloads, no refusal line", async () => {
  const { log, opener } = rig({ refused: { refused: "refused.rules" }, stale: staleSays(true) });
  await opener.play({ kind: "join", code: "MAZE-B", via: {} });
  assert.equal(log[log.length - 1], "stale:refused.rules");
});

test("a stale page that may not reload again shows the refusal", async () => {
  const { log, opener } = rig({ refused: { refused: "refused.rules" }, stale: staleSays(false) });
  await opener.play({ kind: "join", code: "MAZE-B" });
  assert.deepEqual(log.slice(-3), ["stale:refused.rules", "refused:gone", "open"]);
});

test("a maze that opened tells the stale page guard", async () => {
  const { log, opener } = rig({ stale: staleSays(true) });
  await opener.play({ kind: "join", code: "MAZE-B" });
  assert.deepEqual(log.slice(-2), ["start", "opened"]);
});

// owner 2026-12-12: "concurrent events, one hangs on the phone" — two overlapping picks
test("two overlapping picks: the newest opens, the older closes its socket and stops", async () => {
  const { log, state, opener, nets, loops } = rig({ rows: [{ code: "MAZE-A", map: "a.json" }, { code: "MAZE-B", map: "b.json" }] });
  const a = opener.play({ kind: "join", code: "MAZE-A" });
  const b = opener.play({ kind: "join", code: "MAZE-B" });
  await Promise.all([a, b]);
  assert.equal(loops.length, 1);
  assert.equal(loops[0].opts.room.code, "MAZE-B");
  assert.equal(state.curCode, "MAZE-B");
  assert.equal(state.cur.loop, loops[0]);
  const closed = log.filter((l) => l === "close").length;
  assert.ok(closed >= nets.length - 1, "the older pick's socket is closed");
});
