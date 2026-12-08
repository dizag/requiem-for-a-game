// test-b0/dir-inflight.test.mjs — net dir()/turn(): the want after codes still in flight
// (a fake net with no status: each code goes out at once; net-steer.test.mjs has the lock's one code per tick).
import test from "node:test";
import assert from "node:assert/strict";
import { installInput } from "../src/app/loop-input.js";

function rig(h, want){
  const sent = [], hero = { h, want };
  const S = { world: { heroes: [hero], simMs: 0 }, seat: 0, tapT: -9e9, tapDir: 0, netQ: [], netWant: null, netUntil: -1 };
  const L = { S, net: { sendCode: (c) => sent.push(c) }, inputs: [], hooks: {}, now: () => 0,
    playing: () => true };
  installInput(L);
  return { S, L, sent, hero };
}
const apply = (hero, c) => { hero.want = c === 1 ? (hero.want + 3) % 4 : c === 2 ? (hero.want + 1) % 4 : (hero.h + 2) % 4; };

test("two dir presses then a third after the first code lands", () => {
  const { S, L, sent, hero } = rig(0, 0);
  L.dir(1); L.dir(0);                    // E then N: [2], [1]; want ends 0
  assert.deepEqual(sent, [2, 1]);
  apply(hero, sent[0]);                  // the first code lands (hero.want 1, one in flight)
  L.dir(3);                              // from the true want 0 -> W = [1]
  assert.deepEqual(sent.slice(2), [1]);
});
test("touch turn then dir keep the count", () => {
  const { S, L, sent } = rig(0, 0);
  L.turn(1);                             // code 2 (right): want 1 in flight
  L.dir(2);                              // S is the back of heading N: [3]
  assert.deepEqual(sent, [2, 3]);
  assert.equal(S.netQ.length, 0);
  assert.equal(S.netWant, 2);
});
