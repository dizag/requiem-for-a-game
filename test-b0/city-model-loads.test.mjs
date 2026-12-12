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
  assert.deepEqual(seen.at(-1), { done: 0, all: 0, mb: "0.0" });
  const a = loads.load("a.glb"), b = loads.load("b.glb").catch(() => null);
  loader.open.get("a.glb").progress({ loaded: 3 * 1024 * 1024 });
  assert.deepEqual(seen.at(-1), { done: 0, all: 2, mb: "3.0" });
  loader.open.get("a.glb").ok("A"); assert.equal(await a, "A");
  loader.open.get("b.glb").no(new Error("404")); await b; await tick();
  assert.deepEqual(seen.at(-1), { done: 2, all: 2, mb: "3.0" });
});
