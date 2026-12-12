// client-log.test.mjs — the page's lines for the relay's console (owner 2026-12-12)
import { test } from "node:test";
import assert from "node:assert/strict";
import { ClientLog } from "../src/app/client-log.js";

test("a line goes out with the page id and its time since open", () => {
  const sent = []; let t = 1000;
  const log = new ClientLog({ id: "AB12", now: () => t, post: (u, b) => sent.push([u, JSON.parse(b)]) });
  t = 3500; log.say("pick maze");
  assert.deepEqual(sent, [["/client-log", { id: "AB12", lines: ["2.5s pick maze"] }]]);
});

test("a failing post never throws", () => {
  const log = new ClientLog({ id: "x", now: () => 0, post: () => { throw new Error("offline"); } });
  assert.doesNotThrow(() => log.say("hi"));
});
