// lockstep-reviving.test.mjs — a taker's hero that waits for its BACK is
// not "eaten": the page must not count the 8 s auto-exit on it (22.11,
// test-lan4 P3: E took a seat whose hero was dead, the link died before
// BACK, and E was thrown out of the room after 8 s).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const LS = require("../net-lockstep.js");

const lock = () => LS.createLock({ me: 3, N: 4, send: () => {} });

test("no revive set: my hero is not waiting to come back", () => {
  const ls = lock();
  assert.equal(ls.reviving(400), false);
});

test("BACK still to come (Infinity): my hero is waiting", () => {
  const ls = lock();
  ls.reviveAt.set(3, Infinity);
  assert.equal(ls.reviving(400), true);
});

test("BACK tick in the future: waiting until that tick, not after", () => {
  const ls = lock();
  ls.reviveAt.set(3, 410);
  assert.equal(ls.reviving(409), true);
  assert.equal(ls.reviving(410), false, "revived on its tick");
  assert.equal(ls.reviving(500), false, "a later death is a real death");
});

test("another seat's revive is not mine", () => {
  const ls = lock();
  ls.reviveAt.set(1, Infinity);
  assert.equal(ls.reviving(400), false);
});
