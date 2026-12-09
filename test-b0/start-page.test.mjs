// start-page.test.mjs — Market final fix I1: the page's first screen. With
// no ?room the lobby opens and the lobby line opens with it (econ-only: no
// {t:"home"}, no square), and every new lobby line asks {t:"market"}, so a
// reload at the market reopens its page. A ?room opens no lobby line here.
// Fakes only, with the real SignalRouter and PageState.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PageState } from "../src/app/session/page-state.js";
import { SignalRouter } from "../src/app/signals.js";
import { startPage, marketAsking } from "../src/app/start-page.js";

function rig(){
  const log = [];
  const state = new PageState();
  const lobby = { open(){ log.push("lobby.open"); }, setOwned(){} };
  state.lobby = lobby;
  const open = (onMsg, opt) => {
    log.push("open:home=" + opt.home);
    return { market(){ log.push("market"); }, home(){ log.push("home"); }, close(){} };
  };
  const signals = new SignalRouter({ state, alertBar: { code: () => "" }, portal: {}, lobby,
                                     openPresence: marketAsking(open) });
  const o = { lobby, line: () => { signals.ensurePresence(true); return state.presence; },
              room: () => log.push("room"), visit: () => log.push("visit") };
  return { log, state, o };
}

test("no ?room: the lobby opens, then an econ-only lobby line that asks market (no home)", () => {
  const { log, state, o } = rig();
  startPage({}, o);
  assert.deepEqual(log, ["lobby.open", "open:home=false", "market"]);
  assert.ok(state.presence);
});

test("?room: the room opens, no lobby and no lobby line", () => {
  const { log, state, o } = rig();
  startPage({ room: "MAZE-1" }, o);
  assert.deepEqual(log, ["room"]);
  assert.equal(state.presence, null);
});

test("dev=visit: the visit, nothing else", () => {
  const { log, o } = rig();
  startPage({ dev: "visit", room: "MAZE-1" }, o);
  assert.deepEqual(log, ["visit"]);
});

test("main.js starts through startPage with the lobby line, and its lobby lines ask market", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../src/app/main.js", import.meta.url), "utf8");
  assert.match(src, /startPage\(shell\.params, \{[\s\S]*line: lobbyLine/);
  assert.match(src, /openPresence: marketAsking\(/);
  assert.ok(!/\nelse lobby\.open\(\);/.test(src), "the old start-up line is gone");
});
