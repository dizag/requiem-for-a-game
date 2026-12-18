// steer-sent.test.mjs — the steer says which turn code REALLY went out (ports/steer.js SentTurn),
// and the drawing shows my turn early only on that (review 2026-12-18: the hint was given at the
// press, from the key — but a press may send a turn back, two codes, nothing, or go a tick
// later, and the drawn hero then ran down a passage the world's hero never took). Here: the
// steer alone against a lockstep-like fake (one code of mine per tick, a press stamps exec + D),
// then the loop's wiring: the junction is read from where the hero is DRAWN, on the input side.
import test from "node:test";
import assert from "node:assert/strict";
import { createNetSteer } from "../src/app/net-steer.js";
import { installInput } from "../src/app/loop-input.js";
import { intentOf, seenOf } from "../src/core/input-code.js";

const D = 3, COLS = 20, ROWS = 20;
function rig({ h = 1, want = 1, send = true } = {}){
  const hero = { h, want, x: 5000, y: 5000 };
  const lock = { exec: 0, sent: D - 1, own: new Map(), ok: send };
  const net = {
    sendCode: (c) => { if (!lock.ok) return false; lock.own.set(lock.exec + D, c); return true; },
    status: () => ({ exec: lock.exec, sent: lock.sent }),
  };
  const S = { world: { heroes: [hero], COLS, ROWS, tick: 100 }, seat: 0, netQ: [], netWant: null, netUntil: -1 };
  const sent = [];
  const steer = createNetSteer(S, net, { onSent: (s) => sent.push({ ...s, worldTick: S.world.tick }) });
  // one net tick as relay-pump runs it: the code stamped for it lands, the world steps, the
  // steer's tick, and only then the batch through T + D goes out (a press now stamps T + 1 + D)
  function tick(){
    const c = intentOf(lock.own.get(lock.exec) || 0);
    if (c === 1) hero.want = (hero.want + 3) % 4;
    if (c === 2) hero.want = (hero.want + 1) % 4;
    if (c === 3) hero.want = (hero.h + 2) % 4;
    S.world.tick++;
    steer.tick(lock.exec); lock.exec++; lock.sent = lock.exec - 1 + D;
  }
  return { S, steer, sent, lock, hero, tick };
}

test("a side turn that went out is reported once: its junction as packed in the code, the want after it, the ticks until it runs", () => {
  const { steer, sent, lock } = rig();
  steer.push({ d: 0, seen: [5, 5] });                       // heading E, press N: one left
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], { intent: 1, cell: [5, 5], to: 0, wait: D, worldTick: 100 });
  const code = lock.own.get(D);
  assert.deepEqual([intentOf(code), seenOf(code, COLS, ROWS)], [1, [5, 5]], "exactly what is on the wire");
});

test("a turn with no junction seen is reported with no cell — nothing to draw early", () => {
  const { steer, sent } = rig();
  steer.push({ d: 2, seen: null });
  assert.deepEqual(sent.map((s) => [s.intent, s.cell, s.to]), [[2, null, 2]]);
});

test("a press that sends a turn back, or nothing, reports nothing", () => {
  const a = rig();
  a.steer.push({ d: 3, seen: [5, 5] });                     // heading E, press W: the code is 3 (back)
  assert.equal(a.lock.own.get(D), 3, "a plain turn back went out, with no junction");
  assert.deepEqual(a.sent, []);
  const b = rig();
  b.steer.push({ d: 1, seen: [5, 5] });                     // already heading and wanting E: no code
  assert.equal(b.lock.own.size, 0);
  assert.deepEqual(b.sent, []);
  const c = rig();
  c.steer.push({ code: 3 }); c.steer.push({ code: 4 });     // a raw turn back, a use
  assert.deepEqual(c.sent, []);
});

test("a code the net did not take is not reported", () => {
  const { steer, sent, S } = rig({ send: false });
  steer.push({ d: 0, seen: [5, 5] });
  assert.deepEqual(sent, []);
  assert.deepEqual(S.netQ, []);
});

test("two codes for one press ([2, 2]) are two reports, each as it went: the second a tick later, with its own want", () => {
  const { steer, sent, tick } = rig({ h: 0, want: 1 });     // heading N, want E, press W
  steer.push({ d: 3, seen: [5, 5] });
  assert.deepEqual(sent.map((s) => [s.intent, s.to, s.wait, s.worldTick]), [[2, 2, D, 100]], "the first: the want goes to S");
  tick();
  assert.equal(sent.length, 1, "the tick it would be stamped for is taken: it waits");
  tick();
  assert.deepEqual(sent.map((s) => [s.intent, s.to, s.wait, s.worldTick]), [[2, 2, D, 100], [2, 3, D - 1, 102]],
    "the second went out a tick later");
  assert.equal(sent[1].worldTick + sent[1].wait, sent[0].worldTick + sent[0].wait + 1, "and the world runs it one tick after the first");
  assert.deepEqual(sent[1].cell, [5, 5]);
});

test("a press while the tick is taken goes out later — the report comes then, not at the press", () => {
  const { steer, sent, tick } = rig();
  steer.push({ code: 4 });                                  // a use takes the tick
  steer.push({ d: 0, seen: [5, 5] });
  assert.deepEqual(sent, [], "queued: nothing went out yet");
  tick(); tick();
  assert.deepEqual(sent.map((s) => [s.intent, s.to, s.wait, s.worldTick]), [[1, 0, D - 1, 102]], "a tick after the use: the world runs it after its tick 100 + D + 1");
});

test("the loop's wiring: the junction is the one the DRAWN hero stands at, and only the sent code is told to the drawing", () => {
  const hero = { h: 1, want: 1, x: 9000, y: 5000 };          // the world's hero is four cells on
  const lock = { exec: 0, own: new Map() };
  const net = { sendCode: (c) => { lock.own.set(lock.exec + D, c); return true; }, status: () => ({ exec: lock.exec, sent: lock.exec + D - 1 }) };
  const world = { heroes: [hero], simMs: 0, COLS, ROWS, tick: 40, numbers: { EARLY_TURN_MC: 400, LATE_TURN_MC: 400 },
    canEnter: (kind, x, y) => y === 5 || x === 5 };
  const S = { world, seat: 0, tapT: -9e9, tapDir: 0, netQ: [], netWant: null, netUntil: -1 };
  const told = [], asked = [];
  const L = { S, net, inputs: [], hooks: {}, now: () => 0, playing: () => true,
    drawnHero: (i) => { asked.push(i); return { x: 5100.4, y: 5000, h: 1 }; }, turnSent: (s) => told.push(s) };
  installInput(L);
  L.dir(0);                                                  // north, with the hero drawn just past (5, 5)
  assert.deepEqual(asked, [0], "the input side asked where my hero is drawn");
  assert.deepEqual(told, [{ intent: 1, cell: [5, 5], to: 0, wait: D }]);
  assert.deepEqual(seenOf(lock.own.get(D), COLS, ROWS), [5, 5]);
  L.dir(2);                                                  // back south: heading E, want N -> [3, 1]... whatever goes out, only side codes are told
  for (const s of told) assert.ok(s.intent === 1 || s.intent === 2);
  const L2 = { S: { ...S, netQ: [], netWant: null, netUntil: -1 }, net, inputs: [], hooks: {}, now: () => 0, playing: () => true };
  installInput(L2);
  assert.doesNotThrow(() => L2.dir(0), "a loop with no drawing: the turn goes out with no junction");
});
