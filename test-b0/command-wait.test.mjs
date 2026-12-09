// command-wait: a tap on the plan spins on its cell until the View shows it
import { test } from "node:test";
import assert from "node:assert/strict";
import { WaitBook } from "../src/app/wait/wait-book.js";
import { createPlanWait, drawRings } from "../src/adapters/hud-dom/command-wait.js";

const mk = () => { const c = { t: 0 }; const w = createPlanWait(new WaitBook({ now: () => c.t, maxMs: 1000 })); return { c, w }; };
const viewWith = (floor = [], ghosts = []) => ({ plugins: { artifacts: { floor }, "ghost-position": { ghosts } } });

test("a placed bait spins on its cell until it lies on the floor there", () => {
  const { w } = mk();
  w.sent([{ k: "bait", type: "cherry", x: 4, y: 5 }], viewWith(), [4, 5]);
  assert.deepEqual(w.rings(), [{ x: 4, y: 5, ms: 0 }]);
  w.seen(viewWith([{ x: 3, y: 5, bait: true }]));        // another cell: still waits
  assert.equal(w.rings().length, 1);
  w.seen(viewWith([{ x: 4, y: 5, bait: true }]));
  assert.deepEqual(w.rings(), []);
});

test("a refused bait stops spinning", () => {
  const { w } = mk();
  w.sent([{ k: "bait", type: "cherry", x: 1, y: 1 }], viewWith(), [1, 1]);
  w.refused();
  assert.deepEqual(w.rings(), []);
});

test("an order spins until the group's orders change in the View", () => {
  const { w } = mk();
  const out = [{ k: "cmd", c: { k: "tpl", ghost: 0 } }, { k: "cmd", c: { k: "tpl", ghost: 1 } }];
  const before = viewWith();
  w.sent(out, before, [7, 2]);
  assert.deepEqual(w.rings(), [{ x: 7, y: 2, ms: 0 }]);
  w.seen(before);
  assert.equal(w.rings().length, 1);
  w.seen(viewWith([], [{ ghost: 1, point: [7, 2] }]));
  assert.deepEqual(w.rings(), []);
});

test("CLEAR waits (no ring) until no bait lies on the floor", () => {
  const { w } = mk();
  w.sent([{ k: "bait", clear: true }], viewWith([{ x: 1, y: 1, bait: true }]), null);
  assert.equal(w.clearing(), true);
  assert.deepEqual(w.rings(), []);
  w.seen(viewWith([{ x: 1, y: 1, bait: true }]));
  assert.equal(w.clearing(), true);
  w.seen(viewWith([{ x: 2, y: 2 }]));                       // a pile, not a bait
  assert.equal(w.clearing(), false);
});

test("a lost answer stops on its own after maxMs; forget() drops all", () => {
  const { c, w } = mk();
  w.sent([{ k: "bait", type: "cherry", x: 1, y: 1 }], viewWith(), [1, 1]);
  c.t = 500; assert.equal(w.rings()[0].ms, 500);
  c.t = 1000; assert.deepEqual(w.rings(), []);
  w.sent([{ k: "bait", type: "cherry", x: 1, y: 1 }], viewWith(), [1, 1]);
  w.forget(); assert.deepEqual(w.rings(), []);
});

test("drawRings draws one turning arc per ring, at least minPx", () => {
  const calls = [];
  const ctx = { save(){}, restore(){}, beginPath(){}, stroke(){ calls.push("stroke"); },
                arc(x, y, r, a){ calls.push([x, y, r, a]); } };
  drawRings(ctx, { cell: 4 }, [{ x: 1, y: 2, ms: 450 }], "#0ff", { spinMs: 900, ringPct: 90, minPx: 6 });
  assert.deepEqual(calls[0], [6, 10, 6, Math.PI]);
  assert.equal(calls[1], "stroke");
  drawRings(ctx, { cell: 4 }, [], "#0ff", { spinMs: 900, ringPct: 90, minPx: 6 });
  assert.equal(calls.length, 2);
});
