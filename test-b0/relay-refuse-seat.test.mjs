// relay-refuse-seat.test.mjs — the page that says no to a seat the relay
// already gave it (live test 2026-12-06, "old history"): a ?room= tab with
// "classic" rules got seat 1 of a conquest maze, showed DIFFERENT RULES and
// the menu, but kept the socket open. The seat stayed taken and silent, the
// maze never slept, and its owner was refused with "history incomplete".
//  1. a rules mismatch sends {t:"leave"} and closes the socket;
//  2. a map mismatch (onWelcome) does the same.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRelayState } from "../src/adapters/net-relay/relay-state.js";
import { installBundles } from "../src/adapters/net-relay/relay-bundles.js";

function fakeWs() {
  return { readyState: 1, sent: [], closed: false,
           send(s) { this.sent.push(JSON.parse(s)); },
           close() { this.closed = true; this.readyState = 3; } };
}
function relay() {
  const R = createRelayState({ url: "ws://x/room", id: "abc" });
  R.S.ws = fakeWs();
  return R;
}

test("a rules mismatch gives the seat back", () => {
  const R = relay();
  const ws = R.S.ws;
  assert.equal(R.rulesDiffer({ mode: "conquest" }), true);
  assert.equal(R.S.dead, true);
  assert.deepEqual(ws.sent, [{ t: "leave" }]);
  assert.equal(ws.closed, true, "the seat's socket stayed open");
});

test("the same rules keep the socket", () => {
  const R = relay();
  const ws = R.S.ws;
  assert.equal(R.rulesDiffer({ mode: "classic" }), false);
  assert.deepEqual(ws.sent, []);
  assert.equal(ws.closed, false);
});

test("a map mismatch gives the seat back", () => {
  const R = relay();
  const ws = R.S.ws;
  R.S.map = "pacman-28x31-portals.txt";
  installBundles(R);
  R.onWelcome({ t: "welcome", role: 1, seed: 5, N: 8, map: "pacman-28x31", mode: "classic" });
  assert.equal(R.S.dead, true);
  assert.deepEqual(ws.sent, [{ t: "leave" }]);
  assert.equal(ws.closed, true);
});
