// busy-buttons: owner 2026-12-09 — a BUY / transit fee / tempo press spins
// (aria-busy) until the relay answers, or wait.maxMs passes with none.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { WaitBook } from "../src/app/wait/wait-book.js";
import { setBusy } from "../src/app/wait/busy.js";
import { ShopCommands } from "../src/app/shop/commands.js";
import { FeeWiring } from "../src/app/fee/wiring.js";
import { TempoWiring } from "../src/app/tempo/wiring.js";
import { DEFAULTS } from "../src/config/numbers.js";

const book = () => {
  const c = { t: 0, timers: [] };
  c.w = new WaitBook({ now: () => c.t, maxMs: 1000, after: (ms, f) => c.timers.push(f) });
  return c;
};
const stateOf = () => ({ cur: null, curCode: "", homeCode: "MAZE-H", owned: true, mine: new Set(["MAZE-H"]) });
const fakeView = (log) => ({ mount(){}, render(place, p){ log.push(p.busy); }, places: () => ["lobby"] });

test("setBusy sets aria-busy true / false; null is skipped", () => {
  const b = {};
  setBusy(b, true); assert.equal(b.ariaBusy, "true");
  setBusy(b, false); assert.equal(b.ariaBusy, "false");
  setBusy(null, true);
});

test("a sent BUY is busy until any shop answer; a lost one after maxMs", () => {
  const c = book(), seen = [];
  const model = { canBuy: () => true, apply(){}, panel: () => ({}) };
  const cmds = new ShopCommands({ model, net: () => ({ buy: () => true }), wait: c.w,
    render: () => seen.push(cmds.busy()) });
  assert.equal(cmds.buy("shield"), true);
  assert.deepEqual(seen.at(-1), ["shield"]);
  cmds.onMsg({ t: "shop" });
  assert.deepEqual(seen.at(-1), []);
  cmds.buy("shield"); c.t = 1000; c.timers.at(-1)();
  assert.deepEqual(seen.at(-1), []);                      // the cap repainted it idle
});

test("a BUY the net did not send does not spin", () => {
  const c = book();
  const cmds = new ShopCommands({ model: { canBuy: () => true }, net: () => null, wait: c.w, render(){} });
  assert.equal(cmds.buy("shield"), false);
  assert.deepEqual(cmds.busy(), []);
});

for (const [name, W, send] of [["fee", FeeWiring, "fee"], ["tempo", TempoWiring, "tempo"]]){
  test(`${name}: a sent save is busy until the answer for its maze`, () => {
    const c = book(), log = [];
    const net = { [send]: () => true };
    const w = new W({ state: stateOf(), doc: null, net: () => net, nums: DEFAULTS, wait: c.w,
                      createView: () => fakeView(log) });
    w.mount("lobby", {});
    assert.equal(log.at(-1), false);
    w.save("lobby", name === "fee" ? "20" : 100);
    assert.equal(log.at(-1), true);
    w.onMsg({ t: send, code: "OTHER" });
    assert.equal(log.at(-1), true);
    w.onMsg({ t: send, code: "MAZE-H" });
    assert.equal(log.at(-1), false);
  });
}

test("index.html: a busy button spins, slower when motion is reduced", () => {
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(page, /\[aria-busy="true"\]::before\{[^}]*animation:busySpin/);
  assert.match(page, /prefers-reduced-motion:reduce\)\{:where\(button,\.stage-wait\)\[aria-busy="true"\]::before/);
});
