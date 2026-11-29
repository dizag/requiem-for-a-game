// input-drop.test.mjs — the middle touch button and Space send the `use`
// intent (owner 2026-11-28: a piece is used only by hand, no two-thumbs pair) (was `drop`, artifacts Task 3); the loop turns it into intent code 4.
import test from "node:test";
import assert from "node:assert/strict";
import { createTouch } from "../src/adapters/input-touch/touch.js";
import { createKeys } from "../src/adapters/input-keys/keys.js";
import { createLoop } from "../src/app/loop.js";
import { createBot } from "../src/adapters/input-bot/bot.js";
import { INTENT } from "../src/core/units.js";
import { DEFAULTS } from "../src/config/numbers.js";

const Core = await import("./fixtures/core.mjs");
const DROP = INTENT.indexOf("use");

function fakeEl(){
  const ls = {};
  return {
    addEventListener(k, f){ (ls[k] = ls[k] || []).push(f); },
    removeEventListener(k, f){ ls[k] = (ls[k] || []).filter((g) => g !== f); },
    fire(k, e){ for (const f of ls[k] || []) f(e); },
  };
}
const ev = (timeStamp, extra) => ({ timeStamp, preventDefault(){}, ...(extra || {}) });

function touchRig(){
  const left = fakeEl(), right = fakeEl(), use = fakeEl(), surface = fakeEl(), got = [];
  const t = createTouch({ left, right, use, surface });
  t.onIntent((it) => got.push(it));
  return { left, right, use, surface, got };
}

// owner 2026-11-28: a third button between the two turns uses the piece
test("touch: the middle button -> use; a turn right after it stays a turn", () => {
  const { left, right, use, got } = touchRig();
  use.fire("pointerdown", ev(1000));
  left.fire("pointerdown", ev(1005));
  use.fire("pointerdown", ev(1010));
  right.fire("pointerdown", ev(1015));
  assert.deepEqual(got, [{ k: "use" }, { k: "turn", s: -1 }, { k: "use" }, { k: "turn", s: 1 }]);
});

// owner 2026-11-28 "пускането на бомбата се случи един път автоматично":
// two quick opposite turns are two turns, never a use
test("touch: left then right at once -> turn, turn (no automatic drop)", () => {
  const { left, right, surface, got } = touchRig();
  left.fire("pointerdown", ev(1000));
  right.fire("pointerdown", ev(1000));
  surface.fire("pointerdown", ev(1001));
  right.fire("pointerdown", ev(1002));
  left.fire("pointerdown", ev(1003));
  assert.deepEqual(got, [{ k: "turn", s: -1 }, { k: "turn", s: 1 }, { k: "start" },
                         { k: "turn", s: 1 }, { k: "turn", s: -1 }]);
});

test("keys: Space -> drop; Enter and R -> start; arrows/A/D -> turn", () => {
  const win = fakeEl(), got = [];
  const k = createKeys(win);
  k.onIntent((it) => got.push(it));
  for (const key of [" ", "Enter", "r", "R", "ArrowLeft", "a", "ArrowRight", "D", "x"])
    win.fire("keydown", ev(0, { key }));
  assert.deepEqual(got, [
    { k: "use" }, { k: "start" }, { k: "start" }, { k: "start" },
    { k: "turn", s: -1 }, { k: "turn", s: -1 }, { k: "turn", s: 1 }, { k: "turn", s: 1 },
  ]);
});

test("keys: a held Space (auto-repeat) emits nothing; a fresh Space still drops", () => {
  // review fix round 1: every repeat would be a drop (or a 180° turn with no stock)
  const win = fakeEl(), got = [];
  const k = createKeys(win);
  k.onIntent((it) => got.push(it));
  win.fire("keydown", ev(0, { key: " ", repeat: true }));
  assert.deepEqual(got, []);
  win.fire("keydown", ev(0, { key: " ", repeat: false }));
  assert.deepEqual(got, [{ k: "use" }]);
});

const fakeRender = () => ({ mount(){}, dispose(){}, frame(){} });
const fakeHud = () => ({ update(){}, dispose(){} });

test("loop solo: drop replaces pending turns; the next tick's frame carries code 4", () => {
  const bot = createBot({});
  const loop = createLoop({ core: Core, net: null, render: fakeRender(), hud: fakeHud(),
                            inputs: [bot], seed: 3 });
  bot.emit({ k: "start" });
  const w = loop.world(), seen = [];
  const st = w.stepTick;
  w.stepTick = (f) => { seen.push(f[0]); return st(f); };
  bot.emit({ k: "turn", s: -1 });
  bot.emit({ k: "turn", s: 1 });
  bot.emit({ k: "use" });
  loop.frame(50); loop.frame(50);
  assert.deepEqual(seen, [DROP, 0]);
  // the drop reset the double-tap state: one more tap is a single turn
  seen.length = 0;
  bot.emit({ k: "turn", s: 1 });
  loop.frame(50);
  assert.deepEqual(seen, [2]);
});

test("loop net: drop in play sends code 4", async () => {
  const sent = [];
  const fakeNet = {
    onTick() {}, onResume() {},
    open: async () => ({ seat: 0, N: 1, seed: 9 }),
    advance() { return 0; }, pump() { return 0; }, startNow() {},
    sendCode(c) { sent.push(c); return true; },
    sendCmd() { return false; }, sendOutcome() { return false; }, sendCmdAs() { return false; }, onCarry() {},
    status: () => ({ msg: "PLAYING", dead: false, watch: false, owned: false, seat: 0 }),
    close: async () => {},
  };
  const bot = createBot({});
  const loop = createLoop({ core: Core, net: fakeNet, render: fakeRender(), hud: fakeHud(),
                            inputs: [bot], room: { code: "T@1", opts: { create: true } } });
  await loop.start({ frames: false });
  assert.equal(loop.world().state, "play");
  bot.emit({ k: "use" });
  assert.deepEqual(sent, [DROP]);
  assert.equal(DROP, 4);
  loop.stop();
});

test("loop: drop outside play starts the round", () => {
  const bot = createBot({});
  const loop = createLoop({ core: Core, net: null, render: fakeRender(), hud: fakeHud(),
                            inputs: [bot], seed: 3 });
  assert.equal(loop.world().state, "ready");
  bot.emit({ k: "use" });
  assert.equal(loop.world().state, "play");
});

// final review I1: the intent path answers the input (the COMMAND panel
// keeps an order until it is accepted): solo true, net the stamped tick or false
const rawInput = () => { const I = { cb: null, onIntent(f){ I.cb = f; } }; return I; };
test("loop: a cmd intent returns the send's result (solo true, net tick / false)", async () => {
  const solo = rawInput();
  createLoop({ core: Core, net: null, render: fakeRender(), hud: fakeHud(), inputs: [solo], seed: 3 });
  assert.equal(solo.cb({ k: "cmd", c: { k: "own" } }), true);
  let answer = 12;
  const fakeNet = {
    onTick() {}, onResume() {},
    open: async () => ({ seat: 0, N: 1, seed: 9 }),
    advance() { return 0; }, pump() { return 0; }, startNow() {},
    sendCode() { return true; },
    sendCmd() { return answer; }, sendOutcome() { return false; }, sendCmdAs() { return false; }, onCarry() {},
    status: () => ({ msg: "PLAYING", dead: false, watch: false, owned: false, seat: 0 }),
    close: async () => {},
  };
  const net = rawInput();
  const loop = createLoop({ core: Core, net: fakeNet, render: fakeRender(), hud: fakeHud(),
                            inputs: [net], room: { code: "T@1", opts: { create: true } } });
  await loop.start({ frames: false });
  assert.equal(net.cb({ k: "cmd", c: { k: "tplClear", ghost: 0 } }), 12);
  answer = false;
  assert.equal(net.cb({ k: "cmd", c: { k: "tplClear", ghost: 0 } }), false);
  assert.equal(net.cb({ k: "nope" }), undefined);
  loop.stop();
});
