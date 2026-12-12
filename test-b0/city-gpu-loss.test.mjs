// render-three-city/gpu-loss.js: a lost 3D picture is asked back; still lost after afterS -> reload
import { test } from "node:test";
import assert from "node:assert/strict";
import { watchContextLoss } from "../src/adapters/render-three-city/gpu-loss.js";

function fakes(){
  const on = {}, canvas = { addEventListener: (k, f) => { on[k] = f; }, removeEventListener: (k) => { delete on[k]; } };
  const t = { due: null, setTimeout(f, ms){ this.due = { f, ms }; return 1; }, clearTimeout(){ this.due = null; } };
  return { on, canvas, t };
}

test("lost: asks it back and reloads after afterS unless it comes back", () => {
  const { on, canvas, t } = fakes(); let reloads = 0, asked = 0;
  watchContextLoss(canvas, 4, () => reloads++, t);
  on.webglcontextlost({ preventDefault: () => asked++ });
  assert.equal(asked, 1); assert.equal(t.due.ms, 4000);
  on.webglcontextrestored(); assert.equal(t.due, null);
  on.webglcontextlost({ preventDefault(){} }); t.due.f(); assert.equal(reloads, 1);
});

test("stop: no more watching", () => {
  const { on, canvas, t } = fakes();
  const stop = watchContextLoss(canvas, 4, () => {}, t); stop();
  assert.deepEqual(Object.keys(on), []);
});
