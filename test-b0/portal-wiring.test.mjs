// portal-wiring.test.mjs — SOLID split Task 16: PortalWiring, the portal's
// view + controller construction and the session readout it is fed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PageState } from "../src/app/session/page-state.js";
import { PortalWiring } from "../src/app/portal/wiring.js";

test("readout gives code, home, seat, parked and score of the current session", () => {
  const state = new PageState();
  let built = null;
  const wiring = new PortalWiring({
    state, roots: {}, world: {},
    leave: () => null, play: () => null, lobby: { close(){} },
    createView: () => ({}),
    createController: (o) => { built = o; return { ok: true }; },
  });
  assert.deepEqual(wiring.controller, { ok: true });
  const w = { heroes: [{ score: 1 }, { score: 9 }], layerState: { portals: { parked: { 1: "N" } } } };
  const net = { status: () => ({ dead: true }) };
  state.cur = { loop: { world: () => w, seat: () => 1, opened: () => false }, net };
  state.curCode = "MAZE-A"; state.homeCode = "MAZE-H";
  assert.deepEqual(wiring.readout(net), { net, code: "MAZE-A", home: "MAZE-H", owned: false,
                                          seat: 1, opened: false,
                                          parked: { 1: "N" }, score: 9, dead: true });
  // the app the controller drives: the session's command and the owner's net
  state.cur = null;
  assert.equal(built.app.cmd({ k: "x" }), false);
  state.cur = { loop: { cmd: () => true }, net: null };
  assert.equal(built.app.cmd({ k: "x" }), true);
  state.presence = { p: 1 };
  assert.equal(built.app.ownerNet(), state.presence);
});

// Market T7: app.market closes the lobby, sends marketIn, opens the page or returns the refusal
test("app.market: marketIn out, the state reply opens the page, a refusal comes back", async () => {
  const state = new PageState();
  let built = null; const log = [];
  const reply = { t: "market", code: "MKT", exits: {}, kit: {}, points: 5, prices: {}, counts: {}, feePct: 10 };
  let answer = reply;
  new PortalWiring({
    state, roots: {}, world: {}, leave: () => null, play: () => null,
    lobby: { close: () => log.push("lobby.close") },
    askMarket: (m) => { log.push(["ask", m]); return Promise.resolve(answer); },
    onMarket: (m) => log.push(["open", m]),
    createView: () => ({}),
    createController: (o) => { built = o; return {}; },
  });
  const r = await built.app.market({ code: "MKT" }, { from: "A", side: "W", how: "market" });
  assert.deepEqual(r, { refused: "" });
  assert.deepEqual(log, ["lobby.close", ["ask", { code: "MKT", from: "A", side: "W" }], ["open", reply]]);
  log.length = 0;
  answer = { t: "market", refused: "refused.marketIn" };
  assert.deepEqual(await built.app.market({ code: "MKT" }, { from: "A", side: "W", how: "market" }),
                   { refused: "refused.marketIn" });
  assert.ok(!log.some((e) => e[0] === "open"));
});

// Market T7 fix 1: a reply that never comes counts as a refusal after the wait
test("app.market: no reply -> refused after marketMs", async () => {
  let built = null, fire = null, waited = 0;
  new PortalWiring({
    state: new PageState(), roots: {}, world: {}, leave: () => null, play: () => null,
    lobby: { close(){} }, askMarket: () => new Promise(() => {}), marketMs: 1234,
    after: (ms, f) => { waited = ms; fire = f; },
    createView: () => ({}), createController: (o) => { built = o; return {}; },
  });
  const p = built.app.market({ code: "MKT" }, { from: "A", side: "W", how: "market" });
  await Promise.resolve();
  assert.equal(waited, 1234);
  fire();
  assert.deepEqual(await p, { refused: "refused.marketIn" });
});
