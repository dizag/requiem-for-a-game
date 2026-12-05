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
