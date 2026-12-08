// test-b0/tempo-normal-line.test.mjs — owner 2026-12-08: the tempo line in
// the maze hides when the maze runs at its own normal speed (160 on the big
// map), not only at 100.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tempoLine, createTempoHud } from "../src/adapters/hud-dom/tempo.js";
import { hereNormal } from "../src/app/tempo/here-normal.js";
import { setLang } from "../src/lang/index.js";

test("the line hides at the maze's own normal, shows off it", () => {
  assert.equal(tempoLine({ pct: 160, next: null }, 160), null);
  assert.deepEqual(tempoLine({ pct: 100, next: null }, 160), { key: "tempo.now", args: { pct: 100 } });
  assert.equal(tempoLine({ pct: 100, next: null }), null, "no normal: 100");
  assert.equal(tempoLine({ pct: 100, next: null }, null), null, "unknown normal: 100");
});

test("the HUD asks for the normal each frame", () => {
  setLang("en");
  const el = { hidden: true, textContent: "" };
  let normal = 160;
  const h = createTempoHud(el, () => normal);
  h.update({ plugins: { tempo: { pct: 160, next: null } } });
  assert.equal(el.hidden, true);
  normal = null;
  h.update({ plugins: { tempo: { pct: 160, next: null } } });
  assert.equal(el.hidden, false);
});

test("hereNormal: the here square's normal, else null", () => {
  const M = { here: { x: 1, y: 0 }, squares: [{ x: 0, y: 0, normal: 100 }, { x: 1, y: 0, normal: 160 }] };
  assert.equal(hereNormal(M), 160);
  for (const m of [null, {}, { ...M, here: null }, { ...M, here: { x: 5, y: 5 } },
                   { here: { x: 0, y: 0 }, squares: [{ x: 0, y: 0, normal: "x" }] }])
    assert.equal(hereNormal(m), null);
});
