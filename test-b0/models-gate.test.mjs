// models-gate.test.mjs — every way into a maze waits for the 3D models (owner 2026-12-12)
import { test } from "node:test";
import assert from "node:assert/strict";
import { ModelsGate } from "../src/app/models-gate.js";

test("nothing to load: a pick goes at once", async () => {
  const g = new ModelsGate();
  assert.equal(await g.pass(() => "in"), "in");
});

test("while loading a pick waits; the newest goes when all are in", async () => {
  const g = new ModelsGate({ ready: false }), went = [];
  const a = g.pass(() => { went.push("map"); return "A"; });
  const b = g.pass(() => { went.push("room"); return "B"; });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(went, []);
  g.open();
  assert.equal(await a, null); assert.equal(await b, "B");
  assert.deepEqual(went, ["room"]);
  assert.equal(await g.pass(() => "later"), "later");
});

test("a failing pick still rejects through the gate", async () => {
  const g = new ModelsGate({ ready: false });
  const p = g.pass(() => { throw new Error("refused"); });
  g.open();
  await assert.rejects(p, /refused/);
});
