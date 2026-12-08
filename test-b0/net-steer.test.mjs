// test-b0/net-steer.test.mjs — the net seat's codes against a fake lock that,
// like lockstep.js commitOwn, keeps ONE code of mine per tick (a Map keyed
// by tick, the last write wins): a press stamps exec + D. After an arrow
// press, the hero's want ends on the pressed direction.
import test from "node:test";
import assert from "node:assert/strict";
import { installInput } from "../src/app/loop-input.js";

const D = 3;
function rig(h, want){
  const hero = { h, want };
  const lock = { own: new Map(), exec: 0, sent: D - 1, drop: new Set(), landed: [] };
  const net = {
    sendCode: (c) => { lock.own.set(lock.exec + D, c); return true; },
    status: () => ({ exec: lock.exec, sent: lock.sent, dead: false, watch: false }),
  };
  const S = { world: { heroes: [hero], simMs: 0 }, seat: 0, tapT: -9e9, tapDir: 0,
    netQ: [], netWant: null, netUntil: -1 };
  const L = { S, net, inputs: [], hooks: {}, now: () => 0, playing: () => true };
  installInput(L);
  // one net tick as relay-pump runs it: the step (onTick: the code lands,
  // then the loop's steerTick) -> advance -> the batch through T + D
  function tick(){
    const T = lock.exec;
    const c = lock.drop.has(T) ? 0 : (lock.own.get(T) || 0);   // a revive hole / cut zeroes it
    lock.landed.push(c);
    if (c === 1) hero.want = (hero.want + 3) % 4;
    if (c === 2) hero.want = (hero.want + 1) % 4;
    if (c === 3) hero.want = (hero.h + 2) % 4;
    L.steerTick(T);
    lock.exec = T + 1; lock.sent = T + D;
  }
  const run = (n) => { for (let i = 0; i < n; i++) tick(); };
  return { S, L, hero, lock, tick, run };
}
const mine = (lock) => lock.landed.filter((c) => c);

test("[2, 2]: heading N, want E, press W ends on W", () => {
  const { L, hero, lock, run } = rig(0, 1);
  L.dir(3);
  run(D + 3);
  assert.deepEqual(mine(lock), [2, 2]);
  assert.equal(hero.want, 3);
});
test("two arrows within one tick: both land, the want ends on the last", () => {
  const { L, hero, lock, run } = rig(0, 0);
  L.dir(1); L.dir(0);              // E then N in the same tick
  run(D + 3);
  assert.deepEqual(mine(lock), [2, 1]);
  assert.equal(hero.want, 0);
});
test("arrow + Space in one tick: the turn is not overwritten by the use code", () => {
  const { L, hero, lock, run } = rig(0, 0);
  L.dir(1); L.use();
  run(D + 3);
  assert.deepEqual(mine(lock), [2, 4]);
  assert.equal(hero.want, 1);
});
test("arrow + E (next) in one tick keep both codes", () => {
  const { L, hero, lock, run } = rig(0, 0);
  L.dir(3); L.next();
  run(D + 3);
  assert.deepEqual(mine(lock), [1, 5]);
  assert.equal(hero.want, 3);
});
test("a dropped code: the want prediction resyncs after its tick, the next arrow is right", () => {
  const { S, L, hero, lock, run } = rig(0, 0);
  lock.drop.add(D);                // the code stamped for tick D is zeroed
  L.dir(1);
  run(D + 2);
  assert.equal(hero.want, 0);      // never turned
  assert.equal(S.netWant, null);   // the prediction is gone, not stuck on E
  L.dir(1);                        // the same press again now lands
  run(D + 2);
  assert.equal(hero.want, 1);
  L.dir(1);                        // already E: nothing to send
  const before = mine(lock).length;
  run(D + 2);
  assert.equal(mine(lock).length, before);
});
test("sendCode refused: nothing is predicted, the next press works from the hero", () => {
  const { S, L, hero, lock, run } = rig(0, 0);
  const send = L.net.sendCode;
  L.net.sendCode = () => false;
  L.dir(1);
  assert.equal(S.netWant, null);
  assert.equal(S.netQ.length, 0);
  L.net.sendCode = send;
  L.dir(3);
  run(D + 2);
  assert.equal(hero.want, 3);
});
test("one code per stamped tick, also from a touch turn", () => {
  const { L, lock, run } = rig(0, 0);
  L.turn(1); L.dir(2); L.use();   // right, then S (back of N), then Space
  run(D + 4);
  assert.deepEqual(mine(lock), [2, 3, 4]);
  for (const [t] of lock.own) assert.ok(t >= D);
});
