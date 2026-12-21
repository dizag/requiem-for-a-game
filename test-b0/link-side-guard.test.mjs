// link-side-guard.test.mjs — final fix wave C1: a socket's message handler
// that throws never takes the relay down; the log names the error only,
// never the frame.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";

const require = createRequire(import.meta.url);
const { buildLinkSide } = require("../server/link/link-side.cjs");
const { guardHandler } = require("../server/link/safe-handler.cjs");

test("guardHandler: a throw is caught and logged by its name, not the payload", () => {
  const logs = [];
  const h = guardHandler((buf) => { throw new TypeError("secret " + buf.toString()); }, (l) => logs.push(l));
  assert.doesNotThrow(() => h(Buffer.from("payload-203.0.113.9")));
  assert.equal(logs.length, 1);
  assert.match(logs[0], /TypeError/);
  assert.doesNotMatch(logs[0], /payload|203|secret/);
});

test("the off side's attach: a throwing handler does not throw out of the socket's emit", () => {
  const logs = [];
  const side = buildLinkSide({ env: {}, clock: {}, timeline: {}, netlog: {}, deliver() {}, log: (l) => logs.push(l) });
  const ws = new EventEmitter();
  side.attach(ws, () => { throw new Error("boom"); });
  assert.doesNotThrow(() => ws.emit("message", Buffer.from("null")));
  assert.equal(logs.length, 1);
});
