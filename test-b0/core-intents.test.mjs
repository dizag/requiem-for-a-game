// core-intents.test.mjs — artifacts Task 3: the intent names use (code 4,
// was drop) and next (code 5), w.placeHero(h, cx, cy, heading) (a cell
// centre, the cell-enter path of normal movement so pickups fire), and the
// keyboard map: Space = use, E = next.
import { test } from "node:test";
import assert from "node:assert/strict";
import { INTENT } from "../src/core/units.js";
import { createKeys } from "../src/adapters/input-keys/keys.js";

const Core = await import("./fixtures/core.mjs");

// a started classic world, ghosts kept away
function world(){
  const w = Core.createWorld({ seed: 3 });
  w.start(); w.stepTick();
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
  return w;
}
const keyOf = (k) => [(k / 1000) | 0, k % 1000];

test("INTENT codes", () => {
  assert.equal(INTENT.indexOf("use"), 4);
  assert.equal(INTENT.indexOf("next"), 5);
  assert.equal(INTENT.indexOf("drop"), -1);
});

test("placeHero moves to centre", () => {
  const w = world();
  const h = w.heroes[0];
  const k = [...w.dots][0];
  const [cx, cy] = keyOf(k);
  w.placeHero(h, cx, cy, 2);
  assert.equal(h.x, cx * 1000);
  assert.equal(h.y, cy * 1000);
  assert.equal(h.h, 2);
  assert.equal(h.want, 2);
  assert.equal(h.bacc, 0);
});

test("placeHero fires enterCell", () => {
  const w = world();
  const h = w.heroes[0];
  const k = [...w.energ][0];
  assert.ok(k !== undefined, "the map has an energizer");
  const [cx, cy] = keyOf(k);
  w.placeHero(h, cx, cy, 1);
  assert.equal(w.energ.has(k), false);
});

function fakeTarget(){
  const ls = [];
  return { addEventListener(_k, f){ ls.push(f); }, removeEventListener(){}, fire(e){ for (const f of ls) f(e); } };
}
const keyEv = (key) => ({ key, repeat: false, target: null, preventDefault(){} });

test("space key emits use", () => {
  const t = fakeTarget(), got = [];
  createKeys(t, {}).onIntent((it) => got.push(it));
  t.fire(keyEv(" "));
  assert.deepEqual(got, [{ k: "use" }]);
});

test("e key emits next", () => {
  const t = fakeTarget(), got = [];
  createKeys(t, {}).onIntent((it) => got.push(it));
  t.fire(keyEv("e"));
  t.fire({ ...keyEv("e"), repeat: true });
  assert.deepEqual(got, [{ k: "next" }]);
});

const fakeRender = () => ({ mount(){}, dispose(){}, frame(){} });
const fakeHud = () => ({ update(){}, dispose(){} });

test("loop solo: next is code 5 in play, nothing outside play", async () => {
  const { createLoop } = await import("../src/app/loop.js");
  const { createBot } = await import("../src/adapters/input-bot/bot.js");
  const bot = createBot({});
  const loop = createLoop({ core: Core, net: null, render: fakeRender(), hud: fakeHud(),
                            inputs: [bot], seed: 3 });
  bot.emit({ k: "next" });
  assert.equal(loop.world().state, "ready");
  bot.emit({ k: "start" });
  const w = loop.world(), seen = [];
  const st = w.stepTick;
  w.stepTick = (f) => { seen.push(f[0]); return st(f); };
  bot.emit({ k: "next" });
  loop.frame(50); loop.frame(50);
  assert.deepEqual(seen, [INTENT.indexOf("next"), 0]);
});
