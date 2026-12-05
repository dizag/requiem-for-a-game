// session-hooks.test.mjs — SOLID split Task 15: SessionHooks.for(net), the
// hooks a session's loop calls (end, exit, commander, ...). Fakes only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PageState } from "../src/app/session/page-state.js";
import { SessionHooks } from "../src/app/session/session-hooks.js";

function rig(o){
  const log = [];
  const state = new PageState();
  const portal = {
    stayEnd(){ log.push("stayEnd"); },
    died(){ log.push("died"); return !!(o && o.died); },
    frame(r){ log.push("frame:" + r.code); },
    away(){ return true; },
  };
  const lobby = {
    setOwned(v){ log.push("setOwned:" + v); },
    open(){ log.push("open"); },
    setRefused(m){ log.push("refused:" + m); },
  };
  const panel = { isOpen: () => false };
  const doc = { hidden: false };
  const hooks = new SessionHooks({
    state, portal, lobby, panel, doc,
    play: (p) => { log.push("play:" + p.kind); },
    exitRoom: () => { log.push("exitRoom"); },
    exitPick: (o && o.exitPick) || (() => null),
  });
  return { log, state, hooks };
}

function wonLoop(seat){
  const w = { cq: true, state: "win", conquered: true, ownerSeat: 0, heroes: [{ score: 7 }] };
  return { world: () => w, seat: () => seat, live: () => false };
}

test("onEnd keeps the tab on my won maze", () => {
  const { log, state, hooks } = rig();
  const net = { status: () => ({ dead: false, watch: false, owned: true }) };
  state.cur = { loop: wonLoop(0), net };
  hooks.for(net).onEnd();
  assert.deepEqual(log, ["stayEnd"]);
  // not my seat: back to the list
  log.length = 0;
  state.cur = { loop: wonLoop(1), net };
  hooks.for(net).onEnd();
  assert.deepEqual(log, ["stayEnd", "setOwned:true", "open"]);
});

test("onExit in a foreign square goes home", () => {
  const { log, state, hooks } = rig({ died: true });
  state.cur = { loop: wonLoop(1), net: {} };
  hooks.for({}).onExit();
  assert.deepEqual(log, ["died"]);
  // not a death in a foreign square: back to the list
  const r = rig({ died: false });
  r.state.cur = { loop: wonLoop(1), net: {} };
  r.hooks.for({}).onExit();
  assert.deepEqual(r.log, ["died", "exitRoom"]);
  // the owner eaten in its maze: the pick plays
  const q = rig({ exitPick: () => ({ kind: "watch" }) });
  q.state.cur = { loop: wonLoop(0), net: {} };
  q.hooks.for({}).onExit();
  assert.deepEqual(q.log, ["play:watch"]);
});

test("commander is true only in my maze", () => {
  const { state, hooks } = rig();
  const net = {};
  state.curCode = "MAZE-A";
  assert.equal(hooks.for(net).commander(), false);
  state.addMine("MAZE-A");
  assert.equal(hooks.for(net).commander(), true);
  assert.equal(hooks.for(null).commander(), false);
  state.curCode = "MAZE-B";
  assert.equal(hooks.for(net).commander(), false);
});

test("frame hands the portal the session's readout", () => {
  const { log, state, hooks } = rig();
  const net = { status: () => ({ dead: false }) };
  state.cur = { loop: { ...wonLoop(0), opened: () => true }, net };
  state.curCode = "MAZE-A"; state.homeCode = "MAZE-H";
  const h = hooks.for(net);
  h.frame();
  assert.deepEqual(log, ["frame:MAZE-A"]);
  assert.deepEqual(hooks.readout(net), { net, code: "MAZE-A", home: "MAZE-H", seat: 0, opened: true,
                                         parked: {}, score: 7, dead: false, owned: false });
  assert.equal(h.away(), true);
  assert.equal(hooks.for(null).away(), false);
  assert.equal(h.hidden(), false);
  assert.equal(h.panelOpen(), false);
});

// the relay restarted and lost the room: my own maze reopens by itself,
// only once; a foreign room shows the reason in the list
function lostNet(){ return { status: () => ({ dead: true, refused: "refused.noRound" }) }; }

test("onDead after a lost room reopens my maze once", () => {
  const { log, state, hooks } = rig();
  state.addMine("MAZE-AAAA0001");
  state.curCode = "MAZE-AAAA0001";
  const net = lostNet();
  state.cur = { loop: wonLoop(0), net };
  const h = hooks.for(net);
  h.onDead("gone");
  assert.deepEqual(log, ["play:maze"]);
  h.onDead("gone");
  assert.deepEqual(log, ["play:maze", "refused:gone", "open"]);
});

test("onDead after a lost room: home code counts as mine after reload", () => {
  const log = [];
  const state = new PageState();
  const hooks = new SessionHooks({ state, portal: {}, panel: {}, doc: {},
    lobby: { open(){ log.push("open"); }, setRefused(m){ log.push("refused:" + m); } },
    play: (p) => log.push("play:" + p.kind), exitRoom(){}, exitPick: () => null,
    home: () => "MAZE-AAAA0002" });
  state.curCode = "MAZE-AAAA0002";
  const net = lostNet();
  state.cur = { loop: wonLoop(0), net };
  hooks.for(net).onDead("gone");
  assert.deepEqual(log, ["play:maze"]);
});

test("onDead in a foreign room or for another reason shows the list", () => {
  const { log, state, hooks } = rig();
  state.curCode = "MAZE-BBBB0001";
  hooks.for(lostNet()).onDead("gone");
  assert.deepEqual(log, ["refused:gone", "open"]);
  log.length = 0;
  state.addMine("MAZE-BBBB0001");
  hooks.for({ status: () => ({ dead: true, refused: "refused.full" }) }).onDead("full");
  assert.deepEqual(log, ["refused:full", "open"]);
});

test("onDead: my grey starter (home code, not taken) freed while away reopens", () => {
  const { log, state, hooks } = rig();
  state.homeCode = "MAZE-AAAA0003";
  state.curCode = "MAZE-AAAA0003";
  const net = lostNet();
  state.cur = { loop: wonLoop(0), net };
  hooks.for(net).onDead("gone");
  assert.deepEqual(log, ["play:maze"]);
});

test("onDead: opened as MY MAZE reopens even after the home code was cleared", () => {
  const { log, state, hooks } = rig();
  state.curCode = "MAZE-AAAA0004";          // the relay's "lost" cleared homeCode
  const net = lostNet();
  state.cur = { loop: wonLoop(0), net, myMaze: true };
  hooks.for(net).onDead("gone");
  assert.deepEqual(log, ["play:maze"]);
});
