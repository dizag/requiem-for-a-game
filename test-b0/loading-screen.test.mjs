// loading-screen: owner 2026-12-12 — one component owns the start screen and the spinner over the game
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LoadingScreen } from "../src/app/wait/loading-screen.js";
import { WaitBook } from "../src/app/wait/wait-book.js";

const mk = () => {
  const c = { t: 0, timers: [] }, stage = { hidden: false, textContent: "" }, start = { drawn: [], gone: false };
  const ls = new LoadingScreen({ start: { draw: (p) => start.drawn.push(p.done), hide: () => { start.gone = true; } },
    stage, label: "Loading…", now: () => c.t, after: (ms, f) => c.timers.push(f), maxMs: 1000 });
  return { c, stage, start, ls };
};

test("the spinner: hidden at first; a pick shows it; the first View hides it", () => {
  const { stage, ls } = mk();
  assert.equal(stage.hidden, true); assert.equal(stage.textContent, "Loading…");
  ls.on("pick"); assert.equal(stage.hidden, false);
  ls.on("shown"); assert.equal(stage.hidden, true);
  ls.on("shown"); assert.equal(stage.hidden, true);
});

test("no answer: the cap hides it", () => {
  const { c, stage, ls } = mk();
  ls.on("pick"); c.t = 1000; c.timers[0]();
  assert.equal(stage.hidden, true);
});

test("the phone's bug: a View after the cap, the timer late — the spinner still goes", () => {
  const { c, stage, ls } = mk();
  ls.on("pick"); c.t = 1200; ls.on("shown"); c.timers[0]();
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

test("index.html: #stageWait sits over the game, busy, hidden", () => {
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(page, /<div class="cv-box">.*<div id="stageWait" class="stage-wait" role="status" aria-busy="true" hidden><\/div>/s);
});
