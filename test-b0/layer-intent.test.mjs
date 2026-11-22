// layer-intent.test.mjs — final review: the intent layer (spec line 90)
// replaces sim.js tick()'s chain on the input code. Every code (0 none,
// 1 left, 2 right, 3 back, and an unknown one) does what the old chain did,
// for every heading and want; the layer has one state and no "none" row.
import { test } from "node:test";
import assert from "node:assert/strict";

const { loadPlugins } = await import("../src/core/plugins.js");
const { createMachine } = await import("../src/core/machine/machine.js");
const { INTENT } = await import("../src/core/units.js");
const { BASE_TABLES } = await import("../src/config/layers/index.js");
const { rotateCamTo } = await import("../src/core/machine/lifecycle.js");
const Core = await import("./fixtures/core.mjs");

const MACH = createMachine(loadPlugins([]).machine);

// the old tick() chain, verbatim
function oldChain(h, code){
  if (code === 1){ h.lastTurnDir = -1; h.want = (h.want + 3) % 4; }
  else if (code === 2){ h.lastTurnDir = 1; h.want = (h.want + 1) % 4; }
  else if (code === 3){
    const nh = (h.h + 2) % 4;
    rotateCamTo(h, nh);
    h.want = nh;
  }
}
const fire = (h, code) => MACH.value("intent", "hero", INTENT[code] ?? INTENT[0], undefined, h);
const hero = (hd, want, last) => ({ id: 0, alive: true, h: hd, want, lastTurnDir: last, camTarget: 0.5 });

test("intent: the code names are units.js INTENT, the wire's order", () => {
  // bombs spec: intent code use (4, was drop) places a bomb or turns back; its rows
  // are the bombs plugin's, the base rows stay left/right/back
  assert.deepEqual([...INTENT], ["none", "left", "right", "back", "use", "next"]);
  assert.ok(Object.isFrozen(INTENT));
});

test("intent: one state, a row for left, right and back, none for none", () => {
  const { "//": note, ...rows } = BASE_TABLES.intent;
  assert.equal(typeof note, "string");
  assert.deepEqual(Object.keys(rows), ["default"]);
  assert.deepEqual(Object.keys(rows.default), ["hero"]);
  assert.deepEqual(Object.keys(rows.default.hero), ["left", "right", "back"]);
});

for (const [code, name] of [[0, "none"], [1, "left"], [2, "right"], [3, "back"], [7, "unknown"]]) {
  test("intent: code " + code + " (" + name + ") is the old chain for every heading and want", () => {
    for (let hd = 0; hd < 4; hd++)
      for (let want = 0; want < 4; want++)
        for (const last of [-1, 1]) {
          const a = hero(hd, want, last), b = hero(hd, want, last);
          oldChain(a, code);
          fire(b, code);
          assert.deepEqual(b, a, JSON.stringify({ code, hd, want, last }));
        }
  });
}

test("intent: tick() runs the codes through the layer (a turn shows in want)", () => {
  const w = Core.createWorld({ seed: 7 });
  w.start();
  for (let i = 0; i < 3; i++) w.stepTick([0]);
  const h = w.heroes[0], want0 = h.want;
  w.stepTick([2]);
  assert.equal(h.lastTurnDir, 1);
  assert.notEqual(h.want, want0);
});
