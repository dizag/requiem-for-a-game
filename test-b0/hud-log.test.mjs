// test-b0/hud-log.test.mjs — owner 2026-12-08: on top of the maze only my
// points; the other HUD lines go to the event log, each line "HH:MM:SS text"
// ("like Counter-Strike: time: text").
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHudLog } from "../src/adapters/hud-dom/hud-log.js";
import { createTempoLog } from "../src/adapters/hud-dom/tempo.js";
import { clockOf } from "../src/app/eventlog/view.js";
import { createEventWatch } from "../src/app/eventlog/watch.js";
import { EventLogModel } from "../src/app/eventlog/model.js";
import en from "../src/lang/en.js";
import bg from "../src/lang/bg.js";

const said = () => { const a = []; const say = (k, x) => a.push([k, x]); return { a, say }; };

test("a changed line is logged once; a ticking number is not a change", () => {
  const { a, say } = said();
  const L = createHudLog(say);
  L.put("net", "WAITING FOR THE OPPONENT · tick 10");
  L.put("net", "WAITING FOR THE OPPONENT · tick 11");
  L.put("net", "PLAYING · role 0 of 8 · seed 5");
  L.put("cq", "ATTEMPT 1 FAILED · retry in 3 s");
  L.put("cq", "ATTEMPT 1 FAILED · retry in 2 s");
  assert.deepEqual(a.map((x) => x[1].s), ["WAITING FOR THE OPPONENT · tick 10",
    "PLAYING · role 0 of 8 · seed 5", "ATTEMPT 1 FAILED · retry in 3 s"]);
  assert.ok(a.every((x) => x[0] === "log.text"));
});

test("an empty line logs nothing; the same text back is logged again; exact compares the whole text", () => {
  const { a, say } = said();
  const L = createHudLog(say);
  L.put("w", "WATCHING P1", true); L.put("w", ""); L.put("w", "WATCHING P1", true); L.put("w", "WATCHING P2", true);
  assert.deepEqual(a.map((x) => x[1].s), ["WATCHING P1", "WATCHING P1", "WATCHING P2"]);
});

test("the tempo line goes to the log, not each second of its countdown", () => {
  const { a, say } = said();
  const T = createTempoLog(say);
  const v = (pct, next) => ({ plugins: { tempo: { pct, next } } });
  T.update(v(100, { pct: 120, left: 100 })); T.update(v(100, { pct: 120, left: 60 })); T.update(v(120, null));
  assert.equal(a.length, 2);
});

test("the log line's time is HH:MM:SS and the model hands it out", () => {
  assert.match(clockOf(Date.now()), /^\d\d:\d\d:\d\d$/);
  const m = new EventLogModel({ showMs: 1000, fadeMs: 100, max: 3 });
  m.add("log.died", null, 500);
  assert.equal(m.lines(600)[0].at, 500);
});

test("a log line each dots step: 25, 50 …", () => {
  const { a, say } = said();
  const w = createEventWatch(say, { dotsStep: 25 });
  const v = (left, tick) => ({ cols: 4, rows: 4, me: 0, mode: "c", tick, state: "play", heroes: [{ alive: true }],
    dots: Array(left).fill(0), dots0: 100 });
  w.view(v(100, 1)); w.view(v(80, 2)); w.view(v(74, 3)); w.view(v(70, 4)); w.view(v(49, 5));
  assert.deepEqual(a, [["log.dots", { pct: 25 }], ["log.dots", { pct: 50 }]]);
});

test("the new keys exist in en (and the points line in bg)", () => {
  for (const k of ["hud.points", "log.text", "log.dots"]) assert.equal(typeof en[k], "string", k);
  assert.equal(typeof bg["hud.points"], "string");
  assert.equal(en["log.text"], "{s}");
});
