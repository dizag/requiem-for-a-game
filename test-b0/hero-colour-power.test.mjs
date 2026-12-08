// test-b0/hero-colour-power.test.mjs — owner 2026-12-08: "the player's colour
// keeps changing passing a flag". A flag is an energizer: it gives power,
// and the hero was painted in the power colour then. A player's colour
// never changes: the body keeps its own colour; power is a ring around it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { powerRing } from "../src/adapters/render-canvas2d/draw.js";

const T = { hero: { power: "#fff2b0" } };
function fakeCtx(){
  const calls = [];
  const ctx = { calls, strokeStyle: "", lineWidth: 1 };
  for (const k of ["beginPath", "arc", "stroke", "fill"]) ctx[k] = (...a) => calls.push([k, ...a]);
  return ctx;
}

test("on power: one ring in the power colour, outside the body", () => {
  const ctx = fakeCtx();
  powerRing(ctx, T, 30, 10, 20, 13);
  const arc = ctx.calls.find((c) => c[0] === "arc");
  assert.deepEqual(arc.slice(1, 3), [10, 20]);
  assert.ok(arc[3] > 13, "outside the body");
  assert.equal(ctx.strokeStyle, T.hero.power);
  assert.equal(ctx.calls.filter((c) => c[0] === "stroke").length, 1);
  assert.equal(ctx.calls.filter((c) => c[0] === "fill").length, 0, "no fill: the body keeps its colour");
});

test("no power: nothing", () => {
  for (const pow of [0, -1, undefined]){
    const ctx = fakeCtx();
    powerRing(ctx, T, pow, 0, 0, 13);
    assert.equal(ctx.calls.length, 0);
  }
});

test("no painter fills a hero with the power colour", () => {
  for (const f of ["render.js", "whole.js"]){
    const src = readFileSync(new URL("../src/adapters/render-canvas2d/" + f, import.meta.url), "utf8");
    assert.doesNotMatch(src, /fillStyle\s*=[^;\n]*T\.hero\.power/, f);
  }
});
