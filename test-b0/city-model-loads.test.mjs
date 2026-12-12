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
