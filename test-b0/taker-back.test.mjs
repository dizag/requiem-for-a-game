// taker-back.test.mjs — review m6 (the rule of the removed
// lockstep-reviving.test.mjs, 22.11 test-lan4 P3): a taker whose hero is
// dead and still waits for its BACK is not "eaten". The 8 s auto-exit does
// not start, and a started one resets, while net.status().reviving is true.
// The relay adapter's source of truth is waitsBack(): backPending (BACK not
// yet here) or reviveAt(me) still ahead of the lock's execTick.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createLoop } from "../src/app/loop.js";
import { waitsBack } from "../src/adapters/net-relay/relay-pump.js";

const Core = await import("./fixtures/core.mjs");

const lock = (exec, revive) => ({ execTick: exec, reviveAt: new Map(revive) });

test("waitsBack: backPending, or my reviveAt ahead of execTick", () => {
  assert.equal(waitsBack(lock(400, []), 3, false), false, "no revive set");
  assert.equal(waitsBack(lock(400, []), 3, true), true, "BACK still to come");
  assert.equal(waitsBack(lock(400, [[3, Infinity]]), 3, false), true, "taker before BACK");
  assert.equal(waitsBack(lock(409, [[3, 410]]), 3, false), true, "BACK tick ahead");
  assert.equal(waitsBack(lock(410, [[3, 410]]), 3, false), false, "revived on its tick");
  assert.equal(waitsBack(lock(500, [[3, 410]]), 3, false), false, "a later death is a real death");
  assert.equal(waitsBack(lock(400, [[1, Infinity]]), 3, false), false, "another seat's revive");
  assert.equal(waitsBack(null, 3, false), false, "no lock");
});

// a net loop (my seat 1 of 2) whose hero 1 is down; st.reviving is the net's word
async function takerLoop(st, drawn = []){
  let clock = 1000, exits = 0;
  const fakeNet = {
    onTick() {}, onResume() {},
    open: async () => ({ seat: 1, N: 2, seed: 9 }),
    advance() { return 0; }, pump() { return 0; }, startNow() {},
    sendCode() { return true; }, sendCmd() { return false; }, sendOutcome() { return false; },
    sendCmdAs() { return false; }, onCarry() {},
    status: () => ({ msg: "PLAYING", dead: false, watch: false, owned: false, seat: 1, reviving: st.reviving }),
    close: async () => {},
  };
  const loop = createLoop({ core: Core, net: fakeNet, inputs: [], now: () => clock,
                            render: { mount() {}, dispose() {}, frame: (v, a, o) => { drawn.push(o); } },
                            hud: { update() {}, dispose() {} },
                            room: { code: "T@2", opts: { create: true } },
                            hooks: { onExit: () => { exits++; } } });
  await loop.start({ frames: false });
  loop.world().heroes[1].alive = false;
  const at = (ms) => { clock += ms; loop.frame(16); };
  return { loop, at, exits: () => exits };
}

test("a taker waiting for BACK: no exit timer, however long it waits", async () => {
  const st = { reviving: true };
  const { loop, at, exits } = await takerLoop(st);
  at(0); at(9000); at(9000);
  assert.equal(loop.deadMs(), null, "no death time while waiting for BACK");
  assert.equal(exits(), 0);
  loop.stop();
});

test("a started timer resets on reviving; a real death after it counts from zero", async () => {
  const st = { reviving: false };
  const { loop, at, exits } = await takerLoop(st);
  at(0); at(5000);
  assert.ok(loop.deadMs() >= 5000, "a real death counts");
  st.reviving = true; at(16);
  assert.equal(loop.deadMs(), null, "reset while waiting for BACK");
  st.reviving = false; at(0); at(5000);
  assert.equal(exits(), 0, "5 s from the new start: not yet");
  at(3500);
  assert.equal(exits(), 1, "past 8 s of a real death: out");
  loop.stop();
});

test("a taker waiting for BACK is not drawn dead: no banner, no death", async () => {
  const st = { reviving: true }, drawn = [];
  const { loop, at } = await takerLoop(st, drawn);
  at(0);
  assert.equal(loop.deathNow(), null, "no death while waiting for BACK");
  assert.equal(loop.view().deathText, "", "no YOU DIED text");
  assert.equal(drawn.at(-1).away, true, "the renderer hides the death banner");
  st.reviving = false; at(16);
  assert.ok(loop.deathNow(), "a real death after it shows");
  assert.equal(drawn.at(-1).away, false);
  loop.stop();
});
