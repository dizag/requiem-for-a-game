// stage-wait: owner 2026-12-09 — a picked maze spins over the game until it shows
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { WaitBook } from "../src/app/wait/wait-book.js";
import { StageWait } from "../src/app/wait/stage-wait.js";

const mk = () => {
  const c = { t: 0, timers: [] }, el = { hidden: false };
  const w = new StageWait({ el, book: new WaitBook({ now: () => c.t, maxMs: 1000, after: (ms, f) => c.timers.push(f) }) });
  return { c, el, w };
};

test("hidden at first; start shows it; the first View hides it", () => {
  const { el, w } = mk();
  assert.equal(el.hidden, true);
  w.start(); assert.equal(el.hidden, false);
  w.done(); assert.equal(el.hidden, true);
  w.done(); assert.equal(el.hidden, true);
});

test("a refusal or the lobby ends it; an empty refusal (the reset) does not", () => {
  const { el, w } = mk(), log = [];
  const lobby = w.guard({ setOwned: (v) => log.push(["owned", v]), setRefused: (k) => log.push(["ref", k]), open: () => log.push(["open"]) });
  w.start(); lobby.setRefused(""); assert.equal(el.hidden, false);
  lobby.setRefused("lobby.full"); assert.equal(el.hidden, true);
  w.start(); lobby.open(); assert.equal(el.hidden, true);
  lobby.setOwned(true);
  assert.deepEqual(log, [["ref", ""], ["ref", "lobby.full"], ["open"], ["owned", true]]);
});

test("no answer: the cap hides it", () => {
  const { c, el, w } = mk();
  w.start(); c.t = 1000; c.timers[0]();
  assert.equal(el.hidden, true);
});

test("index.html: #stageWait sits over the game, busy, hidden", () => {
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(page, /<div class="cv-box">.*<div id="stageWait" class="stage-wait" role="status" aria-busy="true" hidden><\/div>/s);
});
