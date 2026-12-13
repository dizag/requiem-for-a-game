// signals.test.mjs — SOLID split Task 15: SignalRouter, the relay's word on
// my mazes (home / owned / lost / alert, the transit types to the portal).
// Fakes only: no DOM, no relay.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PageState } from "../src/app/session/page-state.js";
import { SignalRouter } from "../src/app/signals.js";

function rig(){
  const log = [];
  const state = new PageState();
  const alertBar = {
    c: "",
    code(){ return this.c; },
    show(code, n){ this.c = code; log.push("show:" + code + ":" + n); },
    hide(){ this.c = ""; log.push("hide"); },
  };
  const portal = { onTransit(m){ log.push("transit:" + m.t); } };
  const lobby = {
    setOwned(o){ log.push("owned:" + o); },
  };
  const presence = { home(){ log.push("presence.home"); } };
  const openPresence = (onMsg) => { log.push("open"); presence.onMsg = onMsg; return presence; };
  state.lobby = lobby;
  const router = new SignalRouter({ state, alertBar, portal, lobby, openPresence });
  return { log, state, alertBar, presence, router };
}

test("home sets the home code and owned", () => {
  const { log, state, presence, router } = rig();
  router.onSignal({ t: "home", code: "MAZE-H", owned: true });
  assert.equal(state.homeCode, "MAZE-H");
  assert.equal(state.owned, true);
  assert.equal(state.isMine("MAZE-H"), true);
  assert.equal(state.presence, presence);
  assert.deepEqual(log, ["open", "owned:true"]);
  // the lobby socket's messages come back to the router
  presence.onMsg({ t: "owned", code: "MAZE-X" });
  assert.equal(state.isMine("MAZE-X"), true);
});

test("lost of my home clears it and asks presence for a new home", () => {
  const { log, state, alertBar, router } = rig();
  router.onSignal({ t: "home", code: "MAZE-H", owned: true });
  alertBar.c = "MAZE-H";
  log.length = 0;
  router.onSignal({ t: "lost", code: "MAZE-H" });
  assert.equal(state.homeCode, "");
  assert.equal(state.owned, false);
  assert.equal(state.isMine("MAZE-H"), false);
  assert.deepEqual(log, ["hide", "presence.home", "owned:false"]);
});

test("alert for the room I am in shows no bar", () => {
  const { log, state, router } = rig();
  state.cur = { loop: {}, net: {} };
  state.curCode = "MAZE-A";
  router.onSignal({ t: "alert", code: "MAZE-A", n: 2 });
  assert.equal(state.isMine("MAZE-A"), true);
  assert.ok(!log.some((x) => x.startsWith("show:")));
  router.onSignal({ t: "alert", code: "MAZE-B", n: 3 });
  assert.ok(log.includes("show:MAZE-B:3"));
});

test("a transit type goes to the portal and skips the lobby update", () => {
  const { log, state, router } = rig();
  state.addMine("MAZE-A");
  router.onSignal({ t: "transit", code: "MAZE-A" });
  assert.deepEqual(log, ["transit:transit"]);
  assert.equal(state.presence, null);
});

test("an unknown type does nothing", () => {
  const { log, state, router } = rig();
  state.addMine("MAZE-A");
  router.onSignal({ t: "nope", code: "MAZE-A" });
  router.onSignal({ t: "owned" });        // owned without a code
  router.onSignal(null);
  router.onSignal({ t: "toString" });     // not a table key of its own
  assert.deepEqual(log, []);
  assert.equal(state.presence, null);
});

test("n 0 for A leaves the bar on B", async () => {
  const { AttackBook } = await import("../src/app/command/attack-book.js");
  const log = [];
  const book = new AttackBook();
  const alertBar = { c: "", code(){ return this.c; },
    show(code, n){ this.c = code; log.push("show:" + code + ":" + n); },
    hide(){ this.c = ""; log.push("hide"); } };
  const router = new SignalRouter({ state: new PageState(), alertBar, portal: {}, lobby: null,
    openPresence: () => ({ home(){} }), book });
  router.onSignal({ t: "alert", code: "A", n: 1 });
  router.onSignal({ t: "alert", code: "B", n: 1 });
  log.length = 0;
  router.onSignal({ t: "alert", code: "A", n: 0 });
  assert.equal(log.includes("hide"), false);
  assert.equal(alertBar.code(), "B");
  assert.equal(book.attacked("A"), false);
  assert.equal(book.attacked("B"), true);
  router.onSignal({ t: "lost", code: "B" });
  assert.equal(book.attacked("B"), false);
});

test("n 0 for the shown code hides the bar once", () => {
  const { log, alertBar, router } = rig();
  router.onSignal({ t: "alert", code: "A", n: 1 });
  assert.equal(alertBar.code(), "A");
  router.onSignal({ t: "alert", code: "A", n: 0 });
  assert.equal(log.filter((x) => x === "hide").length, 1);
});

// remote-command Task 5: a lost maze tells onLost (the side commander shuts)
test("lost calls onLost(code); no code: not", () => {
  const lost = [];
  const alertBar = { code: () => "", show(){}, hide(){} };
  const router = new SignalRouter({ state: new PageState(), alertBar, portal: {}, lobby: null,
    openPresence: () => ({ home(){} }), onLost: (c) => lost.push(c) });
  router.onSignal({ t: "lost", code: "A" });
  router.onSignal({ t: "lost" });
  assert.deepEqual(lost, ["A"]);
});

// owner 2026-12-14: the lobby line's {t:"map"} (a reload's start screen)
// goes to onMap; the lobby is not touched
test("map goes to onMap only", () => {
  const got = [];
  const state = new PageState();
  const router = new SignalRouter({ state, alertBar: { code: () => "", show(){}, hide(){} },
    portal: { onTransit(){} }, lobby: { setOwned(){ got.push("owned"); } }, openPresence: () => null,
    onMap: (m) => got.push(m.t) });
  router.onSignal({ t: "map", here: null, squares: [] });
  assert.deepEqual(got, ["map"]);
});
