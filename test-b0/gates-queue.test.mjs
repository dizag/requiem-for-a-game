// gates-queue.test.mjs — owner 2027-01-01: one portal's queue (pure).
import { test } from "node:test";
import assert from "node:assert/strict";

const { REST, tickGate, bursts, isIdle } = await import("../src/plugins/gates/queue.js");

const C = { open: 30, gap: 20, hold: 20, maxWait: 120, burst: 10, shield: 60 };
const ship = (id) => ({ id, ship: true, left: 0, wait: 0 });
const guard = (id, left = 0) => ({ id, ship: false, left, wait: 0 });

// runs `ticks` ticks; the line loses who comes out; near(t): a ship stands close
function run(line, ticks, { near = () => false, g = REST, join = {} } = {}){
  const out = [], on = [], burst = [];
  let l = line.slice();
  for (let t = 0; t < ticks; t++){
    l.push(...(join[t] || []));
    const r = tickGate(g, l, near(t), C);
    g = r.g;
    if (r.out){ out.push([t, r.out.id]); l = l.filter((e) => e !== r.out); }
    l = l.map((e) => ({ ...e, left: Math.max(0, e.left - 1), wait: e.left > 0 ? 0 : e.wait + 1 }));
    on.push(g.on); burst.push(bursts(g, l, C));
  }
  return { out, on, burst, g };
}
const spans = (on) => on.reduce((n, v, i) => n + (v && !on[i - 1] ? 1 : 0), 0);

test("a series: open once, then one by one, then rest", () => {
  const r = run([ship("a"), ship("b"), ship("c")], 120);
  assert.deepEqual(r.out, [[30, "a"], [50, "b"], [70, "c"]]);
  assert.equal(spans(r.on), 1);
  assert.equal(r.on[89], 1); assert.equal(r.on[91], 0);
});

test("ships before guards; a guard waits out the shield and the opening", () => {
  const r = run([guard("g"), guard("k"), ship("a")], 200);
  assert.deepEqual(r.out, [[30, "a"], [120, "g"], [140, "k"]]);
});

test("a guard waits at most maxWait", () => {
  const r = run([guard("g")], 300, { near: () => true });
  assert.deepEqual(r.out.map((o) => o[1]), ["g"]);
  assert.ok(Math.abs(r.out[0][0] - C.maxWait) <= 1, String(r.out[0][0]));
});

test("an eaten guard comes out when its rest is over; the rings start `open` before", () => {
  const r = run([guard("g", 60)], 100);
  assert.deepEqual(r.out, [[60, "g"]]);
  assert.equal(r.on.indexOf(1), 30);
});

test("every exit has its burst first", () => {
  const near = (t) => t < 70;                       // a ship stands close, then goes
  for (const r of [run([ship("a"), ship("b")], 90), run([guard("g")], 120, { near }),
                   run([ship("a")], 120, { join: { 45: [ship("b")] } })])
    for (const [t] of r.out)
      for (let k = 1; k < C.burst; k++) assert.equal(r.burst[t - k], true, `tick ${t} - ${k}`);
});

test("the shield is remembered while the portal rests", () => {
  const r = run([ship("a")], 200, { join: { 60: [guard("g")] } });
  assert.deepEqual(r.out, [[30, "a"], [120, "g"]]);
  assert.equal(isIdle(r.g), true);
});
