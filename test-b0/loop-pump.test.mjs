// test-b0/loop-pump.test.mjs — the net's own clock (src/app/loop-pump.js;
// owner 2026-12-18: the net is pumped apart from the drawing, so a slow frame
// does not hold the ticks). A fake timer stands in for setInterval.
import { test } from "node:test";
import assert from "node:assert/strict";
import { installPump } from "../src/app/loop-pump.js";
import { PUMP } from "../src/config/pump.js";

function fakeTimer(){
  const t = { ms: 1000, f: null, every: null, stopped: 0 };
  t.api = { every(f, ms){ t.f = f; t.every = ms; return () => { t.f = null; t.stopped++; }; }, now: () => t.ms };
  t.run = (gap) => { t.ms += gap; t.f(); };
  return t;
}
function loopWith(net, t){
  const got = [], L = { net, o: { pump: t.api }, runNet: (ms) => got.push(ms) };
  installPump(L);
  return { L, got };
}

test("the pump runs the net every PUMP.everyMs and hands it the time gone by", () => {
  const t = fakeTimer(), { L, got } = loopWith({}, t);
  assert.equal(L.pumping(), false);
  L.pumpStart();
  assert.equal(L.pumping(), true);
  assert.equal(t.every, PUMP.everyMs);
  t.run(10); t.run(12); t.run(0);
  assert.deepEqual(got, [10, 12, 0]);
});

test("a long stall hands the lockstep at most PUMP.maxMs", () => {
  const t = fakeTimer(), { L, got } = loopWith({}, t);
  L.pumpStart(); t.run(5000);
  assert.deepEqual(got, [PUMP.maxMs]);
});

test("solo (no net) never pumps; a second start keeps one timer; stop ends it", () => {
  const t = fakeTimer(), solo = loopWith(null, t);
  solo.L.pumpStart();
  assert.equal(solo.L.pumping(), false); assert.equal(t.f, null);
  const t2 = fakeTimer(), { L } = loopWith({}, t2);
  L.pumpStart(); const f = t2.f; L.pumpStart();
  assert.equal(t2.f, f);
  L.pumpStop(); L.pumpStop();
  assert.equal(L.pumping(), false); assert.equal(t2.stopped, 1);
});

test("a net error in one pump does not stop the clock", () => {
  const t = fakeTimer(), L = { net: {}, o: { pump: t.api }, runNet: () => { throw new Error("boom"); } };
  installPump(L); L.pumpStart();
  const err = console.error; console.error = () => {};
  try { t.run(10); t.run(10); } finally { console.error = err; }
  assert.equal(L.pumping(), true);
});
