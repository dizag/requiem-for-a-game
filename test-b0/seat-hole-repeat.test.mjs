// seat-hole-repeat.test.mjs — the free seats told twice (owner 2027-01-02:
// "desync" on the way from one maze into another). A seat bundle tells the
// free seats in `out`, and the relay repeats them as {t:"V"} right after it
// (room-wake.cjs, seat-handover.cjs). The page can play the bundle's first
// tick before the repeat lands: that V tells nothing new and is no desync.
// A V that does change a played tick still is one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createLock } from "../src/adapters/net-relay/lockstep.js";

const C = 40;
// my seat 0 of 3; the bundle told the seats of `out` free; n ticks played
function played(out, n) {
  const ls = createLock({ me: 0, N: 3, send() {}, startTick: C });
  for (const [s, from] of out) { ls.out.set(s, from); ls.retiring.set(s, from); }
  ls.resumeAt(C);
  for (let i = 0; i < n; i++) {
    assert.equal(ls.status(ls.execTick), "ok");
    ls.frame(ls.execTick);
    ls.advance();
  }
  return ls;
}
const V = (seat, from, more) => ({ t: "V", seat, from, codes: [], ...more });

test("a repeat of a hole the bundle told is no desync, even one tick late", () => {
  const ls = played([[1, C], [2, C]], 1);
  ls.onMsg(V(1, C));
  ls.onMsg(V(2, C));
  assert.equal(ls.desync, false);
  assert.equal(ls.status(C + 1), "ok", "the free seats are still not waited for");
});

test("a repeat never moves the start of a hole that is already open", () => {
  const ls = played([[1, C - 9], [2, C]], 0);
  ls.onMsg(V(1, C));
  assert.equal(ls.desync, false);
  assert.equal(ls.out.get(1), C - 9);
  assert.equal(ls.retiring.get(1), C - 9, "the seat would leave the scene twice");
});

test("a late V that changes a played tick is still a desync", () => {
  const ls = played([[1, C], [2, C + 2]], 0);
  ls.boxes.set(C + ",2", 0);
  ls.boxes.set((C + 1) + ",2", 0);
  for (let i = 0; i < 2; i++) { ls.frame(ls.execTick); ls.advance(); }
  ls.onMsg(V(2, C));                       // free from C, but C was played with its codes
  assert.match(String(ls.desync), /^vacant:2@tick40/);
});

test("a hole closed by BACK opens again with the next V", () => {
  const ls = played([[1, C], [2, C]], 1);
  ls.onMsg({ t: "BACK", seat: 1, from: C + 5, kind: "in" });
  ls.onMsg(V(1, C + 9));
  assert.equal(ls.desync, false);
  assert.equal(ls.out.get(1), C + 9);
  assert.equal(ls.outTo.has(1), false);
});
