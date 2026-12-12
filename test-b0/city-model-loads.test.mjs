// city-model-loads.test.mjs — the city's model downloads, counted for the menu's ENTER (owner 2026-12-12)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createModelLoads } from "../src/adapters/render-three-city/model-loads.js";

const fakeLoader = () => {
  const open = new Map();
  return { open, loadAsync: (url, progress) => new Promise((ok, no) => open.set(url, { ok, no, progress })) };
};
const tick = () => new Promise((r) => setTimeout(r, 0));

test("counts each model; done also when one fails; the bytes so far", async () => {
  const loader = fakeLoader(), loads = createModelLoads(loader), seen = [];
  loads.watch((s) => seen.push(s));
  assert.deepEqual(seen.at(-1), { done: 0, all: 0, mb: "0.0", items: [] });
  const a = loads.load("a.glb", "load.ghost"), b = loads.load("b.glb", "load.buildings").catch(() => null);
  loads.load("c.glb", "load.buildings");
  loader.open.get("a.glb").progress({ loaded: 3 * 1024 * 1024 });
  assert.deepEqual(seen.at(-1), { done: 0, all: 3, mb: "3.0", items: [
    { name: "load.ghost", done: 0, all: 1, mb: "3.0" }, { name: "load.buildings", done: 0, all: 2, mb: "0.0" }] });
  loader.open.get("a.glb").ok("A"); assert.equal(await a, "A");
  loader.open.get("b.glb").no(new Error("404")); await b; await tick();
  const last = seen.at(-1);   // one model of the two buildings still coming
  assert.equal(last.done, 2); assert.equal(last.all, 3);
  assert.deepEqual(last.items.map((i) => [i.name, i.done, i.all]), [["load.ghost", 1, 1], ["load.buildings", 1, 2]]);
});

// a stalled model is asked for again (url?try=n), the first that comes wins (owner 2026-12-12: a phone got stuck)
const fakeTimer = () => {
  const due = new Map(); let n = 0;
  return { due, set: (f, ms) => { due.set(++n, f); return n; }, clear: (id) => due.delete(id),
           fire: () => { const fs = [...due.values()]; due.clear(); fs.forEach((f) => f()); } };
};

test("a stalled model is asked again, the second ask wins", async () => {
  const loader = fakeLoader(), timer = fakeTimer(), loads = createModelLoads(loader, { stallMs: 15000, tries: 3, timer });
  const a = loads.load("s.glb", "landmark.sacreCoeur");
  loader.open.get("s.glb").progress({ loaded: 1024 });
  timer.fire();                                              // no byte since: ask again
  assert.ok(loader.open.has("s.glb?try=2"));
  loader.open.get("s.glb?try=2").ok("S"); assert.equal(await a, "S");
  timer.fire(); assert.ok(!loader.open.has("s.glb?try=3"));  // over: no more asks
});

test("after `tries` asks that all fail, the model fails (it counts as done)", async () => {
  const loader = fakeLoader(), timer = fakeTimer(), loads = createModelLoads(loader, { stallMs: 15000, tries: 2, timer });
  const a = loads.load("x.glb", "load.ghost").then(() => "ok", () => "failed");
  timer.fire(); timer.fire();                                // stalls: only one more ask (tries 2)
  assert.ok(loader.open.has("x.glb?try=2")); assert.ok(!loader.open.has("x.glb?try=3"));
  loader.open.get("x.glb").no(new Error("cut")); await tick();
  loader.open.get("x.glb?try=2").no(new Error("cut"));
  assert.equal(await a, "failed");
  let last; loads.watch((s) => { last = s; }); assert.equal(last.done, 1);
});

test("a fast model is never asked twice", async () => {
  const loader = fakeLoader(), timer = fakeTimer(), loads = createModelLoads(loader, { stallMs: 15000, tries: 3, timer });
  const a = loads.load("f.glb", "load.hero");
  loader.open.get("f.glb").ok("F"); assert.equal(await a, "F");
  timer.fire(); assert.equal(loader.open.size, 1);
});
