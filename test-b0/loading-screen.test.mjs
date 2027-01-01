// loading-screen: owner 2026-12-12 — one component owns the start screen and the wait for a picked maze
import { test } from "node:test";
import assert from "node:assert/strict";
import { LoadingScreen } from "../src/app/wait/loading-screen.js";
import { createMazeWait } from "../src/app/wait/maze-wait.js";
import { painted } from "../src/app/wait/painted.js";
import { WaitBook } from "../src/app/wait/wait-book.js";

const mk = () => {
  const c = { t: 0, timers: [] }, stage = { hidden: false }, start = { drawn: [], gone: false };
  const ls = new LoadingScreen({ start: { draw: (p) => start.drawn.push(p.done), hide: () => { start.gone = true; } },
    maze: { show: (on) => { stage.hidden = !on; } }, now: () => c.t, after: (ms, f) => c.timers.push(f), maxMs: 1000, frames: 3 });
  return { c, stage, start, ls };
};

test("the spinner: hidden at first; a pick shows it; the new maze's third View hides it", () => {
  const { stage, ls } = mk();
  assert.equal(stage.hidden, true);
  ls.on("pick"); assert.equal(stage.hidden, false);
  ls.on("opening");
  ls.on("shown"); ls.on("shown"); assert.equal(stage.hidden, false);
  ls.on("shown"); assert.equal(stage.hidden, true);
  ls.on("shown"); assert.equal(stage.hidden, true);
});

test("the old maze still drawing after a pick does not hide it", () => {
  const { stage, ls } = mk();
  ls.on("pick"); for (let i = 0; i < 9; i++) ls.on("shown");
  assert.equal(stage.hidden, false);
});

test("painted: after the frame is drawn, not in it; a hidden tab goes on after maxMs", async () => {
  const mkP = () => { const c = { frames: [], timers: [], done: false };
    const p = painted({ frame: (f) => c.frames.push(f), after: (ms, f) => c.timers.push([ms, f]), maxMs: 100 }).then(() => { c.done = true; });
    return { c, p }; };
  const seen = mkP(); seen.c.frames[0](); await Promise.resolve(); assert.equal(seen.c.done, false);
  assert.equal(seen.c.timers[1][0], 0); seen.c.timers[1][1](); await seen.p; assert.equal(seen.c.done, true);
  const hidden = mkP(); assert.equal(hidden.c.timers[0][0], 100); hidden.c.timers[0][1](); await hidden.p; assert.equal(hidden.c.done, true);
});

test("no answer: the cap hides it", () => {
  const { c, stage, ls } = mk();
  ls.on("pick"); c.t = 1000; c.timers[0]();
  assert.equal(stage.hidden, true);
});

test("the phone's bug: a View after the cap, the timer late — the spinner still goes", () => {
  const { c, stage, ls } = mk();
  ls.on("pick"); ls.on("opening"); c.t = 1200; ls.on("shown"); c.timers[0]();
  assert.equal(stage.hidden, true);
});

test("an old pick's timer does not end a newer pick", () => {
  const { c, stage, ls } = mk();
  ls.on("pick"); c.t = 900; ls.on("pick"); c.t = 1000; c.timers[0]();
  assert.equal(stage.hidden, false);
  c.t = 1900; c.timers[1](); assert.equal(stage.hidden, true);
});

test("a refusal or the lobby ends it; an empty refusal (the reset) does not", () => {
  const { stage, ls } = mk(), log = [];
  const lobby = ls.guard({ setOwned: (v) => log.push(["owned", v]), setRefused: (k) => log.push(["ref", k]), open: () => log.push(["open"]) });
  ls.on("pick"); lobby.setRefused(""); assert.equal(stage.hidden, false);
  lobby.setRefused("lobby.full"); assert.equal(stage.hidden, true);
  ls.on("pick"); lobby.open(); assert.equal(stage.hidden, true);
  ls.on("pick"); ls.on("stopped"); assert.equal(stage.hidden, true);
  lobby.setOwned(true);
  assert.deepEqual(log, [["ref", ""], ["ref", "lobby.full"], ["open"], ["owned", true]]);
});

test("the models: the start screen draws each step and goes when all are in; listeners hear it", () => {
  const { start, ls } = mk(), heard = [];
  ls.watch((s) => heard.push([s.models && s.models.done, s.modelsIn]));
  ls.on("models", { done: 1, all: 3, items: [] });
  ls.on("models", { done: 3, all: 3, items: [] });
  assert.deepEqual(start.drawn, [1, 3]); assert.equal(start.gone, true);
  assert.deepEqual(heard, [[null, false], [1, false], [null, true]]);
});

test("nothing to load (2D): the start screen goes at once, nothing drawn", () => {
  const { start, ls } = mk();
  ls.on("models", { done: 0, all: 0, items: [] });
  assert.deepEqual(start.drawn, []); assert.equal(start.gone, true);
});

test("WaitBook: a wait has() let go at the cap still gets its onOver when the timer comes late", () => {
  const c = { t: 0, timers: [] }, b = new WaitBook({ now: () => c.t, maxMs: 1000, after: (ms, f) => c.timers.push(f) });
  let over = 0;
  b.start("k", null, () => over++); c.t = 1100; assert.equal(b.has("k"), false); c.timers[0]();
  assert.equal(over, 1);
  b.start("e", null, () => over++); b.end("e"); c.t = 3000; c.timers[1]();   // answered: no onOver
  assert.equal(over, 1);
});

test("the maze's wait: its word from the language file, shown and hidden by one class", () => {
  const on = new Set(["gone"]), attrs = {}, word = { getAttribute: () => "wait.maze", textContent: "" };
  const w = createMazeWait({ querySelectorAll: () => [word], setAttribute: (k, v) => { attrs[k] = v; },
    classList: { toggle: (c, yes) => (yes ? on.add(c) : on.delete(c)) } }, (k) => "<" + k + ">");
  assert.equal(word.textContent, "<wait.maze>");
  w.show(true); assert.equal(on.has("gone"), false); assert.equal(attrs["aria-busy"], "true");
  w.show(false); assert.equal(on.has("gone"), true); assert.equal(attrs["aria-busy"], "false");
});
