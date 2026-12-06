// conquest-win-toast.test.mjs — owner 2026-12-06: a conquest win does not
// stop the game. The loop's own claim (loop-win.js: own without a button,
// tried again when the net refuses, never for another seat's win), the
// rule myWin, the fading line (toast.js) and its number and texts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { installWin } from "../src/app/loop-win.js";
import { myWin } from "../src/app/loop-rules.js";
import { Toast } from "../src/app/toast/toast.js";
import { SessionHooks } from "../src/app/session/session-hooks.js";
import { DEFAULTS } from "../src/config/numbers.js";
import { t, setLang } from "../src/lang/index.js";

const wonWorld = (o = {}) => ({ cq: {}, mode: "conquest", state: "win", conquered: true,
                                ownerSeat: 0, tick: 10, ...o });

// a loop context with only what loop-win reads; answers = what L.cmd says
function ctx({ net = {}, answers = [], world = wonWorld(), seat = 0 } = {}){
  const sent = [];
  let said = 0;
  const L = { S: { world, seat, opened: true }, net, hooks: { onConquered: () => { said++; } },
              netSeat: () => true, netDead: () => false,
              cmd(c){ sent.push(c); return answers.length ? answers.shift() : false; } };
  installWin(L);
  return { L, sent, said: () => said };
}

test("myWin: only the finishing seat's standing conquest win", () => {
  assert.equal(myWin(wonWorld(), 0), true);
  assert.equal(myWin(wonWorld(), 1), false, "another seat's win");
  assert.equal(myWin(wonWorld(), -1), false, "a watcher");
  assert.equal(myWin(wonWorld({ finisher: () => 2 }), 2), true, "the finisher, not the owner seat");
  assert.equal(myWin(wonWorld({ finisher: () => 2 }), 0), false);
  assert.equal(myWin(wonWorld({ state: "play" }), 0), false);
  assert.equal(myWin(wonWorld({ conquered: false }), 0), false);
  assert.equal(myWin(wonWorld({ mode: "owned", state: "play" }), 0), false, "already owned");
  assert.equal(myWin(wonWorld({ cq: null }), 0), false, "a classic win");
});

test("the claim: own goes out once, and again only after its tick passed", () => {
  const c = ctx({ answers: [14, 20] });
  assert.equal(c.L.claimWin(), true);
  assert.deepEqual(c.sent, [{ k: "own" }]);
  c.L.S.world.tick = 14;
  assert.equal(c.L.claimWin(), false, "its tick has not run yet");
  assert.equal(c.sent.length, 1);
  c.L.S.world.tick = 15;                 // the tick ran and the win still stands: lost on the way
  assert.equal(c.L.claimWin(), true);
  assert.equal(c.sent.length, 2);
  assert.equal(c.said(), 1, "the page hears it once per loop");
});

test("the claim: a refused send is tried again on the next frame", () => {
  const c = ctx({ answers: [false, false, 13] });
  assert.equal(c.L.claimWin(), false);
  assert.equal(c.L.claimWin(), false);
  assert.equal(c.L.claimWin(), true);
  assert.equal(c.sent.length, 3);
  assert.equal(c.L.claimWin(), false);
  assert.equal(c.sent.length, 3);
  assert.equal(c.said(), 1);
});

test("the claim: a world replaced by a bundle (the relay's swap replays the win) is claimed anew", () => {
  const c = ctx({ answers: [50, 12] });
  c.L.claimWin();
  c.L.S.world = wonWorld({ tick: 9 });   // the new room's win world, an earlier tick
  assert.equal(c.L.claimWin(), true);
  assert.equal(c.sent.length, 2);
  assert.equal(c.said(), 1);
});

test("the claim: not for another seat's win, a watcher, a dead net or an unopened room", () => {
  for (const o of [{ seat: 1 }, { seat: -1 }, { world: wonWorld({ state: "play" }) }]){
    const c = ctx({ answers: [5], ...o });
    assert.equal(c.L.claimWin(), false);
    assert.deepEqual(c.sent, []);
    assert.equal(c.said(), 0);
  }
  const dead = ctx({ answers: [5] }); dead.L.netDead = () => true;
  assert.equal(dead.L.claimWin(), false);
  const watch = ctx({ answers: [5] }); watch.L.netSeat = () => false;
  assert.equal(watch.L.claimWin(), false);
  const shut = ctx({ answers: [5] }); shut.L.S.opened = false;
  assert.equal(shut.L.claimWin(), false);
  assert.deepEqual([...dead.sent, ...watch.sent, ...shut.sent], []);
});

test("the claim, solo: queued once (the local queue runs it on the next frame)", () => {
  const c = ctx({ net: null, answers: [true] });
  assert.equal(c.L.claimWin(), true);
  assert.equal(c.L.claimWin(), false);
  assert.equal(c.sent.length, 1);
});

// a document with only what the toast touches
function fakeDoc(){
  const made = [];
  const node = () => {
    const el = { textContent: "", vars: {}, style: { setProperty(k, v){ el.vars[k] = v; } } };
    made.push(el);
    return el;
  };
  const host = { kids: [], replaceChildren(...k){ host.kids = k; } };
  const doc = { getElementById: (id) => (id === "tpl-toast"
    ? { content: { firstElementChild: { cloneNode: () => node() } } } : null) };
  return { doc, host, made };
}
function fakeTimers(){
  const due = [];
  return { due, after(ms, f){ const e = { ms, f, on: true }; due.push(e); return () => { e.on = false; }; },
           run(){ for (const e of due.splice(0)) if (e.on) e.f(); } };
}

test("the toast: one line from the template, its time from the number, gone by itself", () => {
  const { doc, host } = fakeDoc(), timers = fakeTimers();
  const toast = new Toast({ doc, host, ms: 7000, timers, text: (k) => "<" + k + ">" });
  toast.show("conquest.toast");
  assert.equal(host.kids.length, 1);
  assert.equal(host.kids[0].textContent, "<conquest.toast>");
  assert.equal(host.kids[0].vars["--toast-ms"], "7000ms");
  assert.equal(timers.due[0].ms, 7000);
  timers.run();
  assert.equal(host.kids.length, 0, "gone after its time, no click needed");
});

test("the toast: a new line replaces the old one and starts its time anew", () => {
  const { doc, host } = fakeDoc(), timers = fakeTimers();
  const toast = new Toast({ doc, host, ms: 10, timers, text: (k) => k });
  toast.show("a");
  toast.show("b");
  assert.equal(host.kids.length, 1);
  assert.equal(host.kids[0].textContent, "b");
  assert.equal(timers.due[0].on, false, "the old line's timer is stopped");
  timers.run();
  assert.equal(host.kids.length, 0);
});

test("the page's hook passes the loop's win to the line; the number and both texts exist", () => {
  let won = 0;
  const hooks = new SessionHooks({ state: {}, portal: {}, lobby: {}, panel: {}, doc: {},
                                   won: () => { won++; } });
  hooks.for(null).onConquered();
  assert.equal(won, 1);
  assert.doesNotThrow(() => new SessionHooks({ state: {}, portal: {}, lobby: {}, panel: {}, doc: {} })
    .for(null).onConquered(), "no line given: nothing happens");
  assert.equal(DEFAULTS.WON_NOTICE_MS, 7000);
  setLang("bg");
  assert.equal(t("conquest.toast"), "Лабиринтът е завладян — твой е!");
  setLang("en");
  assert.equal(t("conquest.toast"), "Maze conquered — it's yours!");
});
