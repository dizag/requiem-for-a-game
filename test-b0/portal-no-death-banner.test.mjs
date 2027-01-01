// portal-no-death-banner.test.mjs — world-map Task 10 review I1: a hero
// parked at a portal has alive=false (it left the board), but it did not
// die: no "YOU DIED" banner, no death text. A real death still gets both.
// The decision is the pure heroDown(hero, o) of the canvas adapter (o.away
// = the app's word that my hero is parked); the loop passes {away} to
// render.frame and gives no death text / deathNow while away.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld } from "./fixtures/core.mjs";
import { buildView } from "../src/core/view.js";
import { loadAssets } from "../src/adapters/assets-pixelnight/theme.js";
import { createCanvas2D } from "../src/adapters/render-canvas2d/render.js";
import { heroDown } from "../src/adapters/render-canvas2d/down.js";
import { createLoop } from "../src/app/loop.js";
import { setLang } from "../src/lang/index.js";

const Core = await import("./fixtures/core.mjs");

test("heroDown: dead and not away = down; parked (away) or alive = not", () => {
  assert.equal(heroDown({ alive: false }, { away: false }), true);
  assert.equal(heroDown({ alive: false }), true, "no extras: a death as before");
  assert.equal(heroDown({ alive: false }, { away: true }), false, "parked at a portal");
  assert.equal(heroDown({ alive: true }, { away: false }), false);
  assert.equal(heroDown({ alive: true }, { away: true }), false);
});

// the canvas, its banner read back from el.dataset.msg (the gates' hook)
function fakeCanvas(){
  const grad = { addColorStop(){} };
  const ctx = new Proxy({}, {
    get(o, k){ if (k in o) return o[k];
      if (k === "measureText") return () => ({ width: 10 });
      if (/^create.*Gradient$|^createPattern$/.test(k)) return () => grad;
      if (k === "getImageData") return () => ({ data: new Uint8ClampedArray(4) });
      return () => {}; },
    set(o, k, v){ o[k] = v; return true; },
  });
  return { width: 366, height: 510, dataset: {}, getContext: () => ctx };
}
function drawn(ex){
  const w = createWorld({ seed: 7, N: 2 });
  w.state = "play";
  w.heroes[0].alive = false;
  const r = createCanvas2D({ assets: loadAssets(), t: (k) => k });
  const el = fakeCanvas();
  r.mount(el);
  r.frame(buildView(w, 0, { net: { dead: false, watch: false, lobby: false },
                            camera: { angle: 0 }, deathText: "YOU DIED" }), 0, ex);
  return el.dataset.msg;
}

test("the canvas: a parked hero gets no death banner", () => {
  assert.notEqual(drawn({ away: true }), "YOU DIED");
});
test("the canvas: a real death still gets it", () => {
  assert.equal(drawn({ away: false }), "YOU DIED");
  assert.equal(drawn(undefined), "YOU DIED");
});

// a net loop (my seat 1 of 2) whose hero 1 is down (alive=false), with
// hooks.away() = away; returns {loop, last: [view, extras]}
async function downLoop(away){
  let tickCb = null, last = null;
  const fakeNet = {
    onTick(cb) { tickCb = cb; }, onResume() {},
    open: async () => ({ seat: 1, N: 2, seed: 9 }),
    advance() { return 0; }, pump() { return 0; }, startNow() {},
    sendCode() { return true; }, sendCmd() { return false; }, sendOutcome() { return false; }, sendCmdAs() { return false; }, onCarry() {},
    status: () => ({ msg: "PLAYING", dead: false, watch: false, owned: false, seat: 1 }),
    close: async () => {},
  };
  const loop = createLoop({ core: Core, net: fakeNet, inputs: [],
                            render: { mount() {}, dispose() {}, frame(v, a, ex) { last = [v, ex]; } },
                            hud: { update() {}, dispose() {} },
                            room: { code: "T@2", opts: { create: true } },
                            hooks: { away: () => away } });
  await loop.start({ frames: false });
  const w = loop.world();
  assert.equal(w.state, "play");
  w.heroes[1].alive = false;
  loop.frame(16);
  return { loop, last };
}

test("the loop: parked -> no deathNow, no death text, {away: true} to the renderer", async () => {
  setLang("en");
  const { loop, last } = await downLoop(true);
  assert.equal(loop.deathNow(), null);
  assert.equal(last[0].deathText, "");
  assert.deepEqual({ ...last[1], at: 0 }, { away: true, calm: false, lift: 0, gates: [], myGates: [], alarms: [true], at: 0 });   // at: the frame's ms
  loop.stop();
});
test("the loop: a real death still has its banner text", async () => {
  setLang("en");
  const { loop, last } = await downLoop(false);
  const d = loop.deathNow();
  assert.ok(d);
  assert.match(d.text, /^YOU DIED/);
  assert.equal(last[0].deathText, d.text);
  assert.deepEqual({ ...last[1], at: 0 }, { away: false, calm: false, lift: 0, gates: [], myGates: [], alarms: [true], at: 0 });   // at: the frame's ms
  loop.stop();
});
