// balance.test.mjs — tools/balance: the measures, the verdicts, the report.
// The game's own numbers are not pinned here: they may change freely.
import { test } from "node:test";
import assert from "node:assert/strict";
import { economy } from "../tools/balance/economy.mjs";
import { speed } from "../tools/balance/speed.mjs";
import { judgeAll, checkTargets } from "../tools/balance/judge.mjs";
import { report } from "../tools/balance/report.mjs";
import { readFacts } from "../tools/balance/facts.mjs";
import TARGETS from "../tools/balance/targets.json" with { type: "json" };
import TEXTS from "../tools/balance/texts.bg.json" with { type: "json" };

const FACTS = {
  maps: [{ name: "small", dots: 200, income: 2000 }, { name: "big", dots: 800, income: 8000 }],
  wares: [{ name: "bombs", price: 50, marketPrice: 25 }, { name: "rescue", price: 200, marketPrice: null }],
  fee: { base: 10, max: 100 },
  mission: { perSquare: 100, distMin: 2, distMax: 4 },
  swaps: [{ worth: 40, paid: 44 }, { worth: 40, paid: 43 }],
  hero: { base: 300, every: 40, by: 10, min: 200 },
  ghost: { base: 360, every: 40, by: 10, min: 220 },
};
const valueOf = (ms, id, of) => ms.find((m) => m.id === id && m.of === of)?.value;

test("economy: the measures of plain facts", () => {
  const ms = economy(FACTS);
  assert.equal(valueOf(ms, "mazeBuys", "small"), 40);        // 2000 / 50
  assert.equal(valueOf(ms, "mazeBuys", "big"), 160);
  assert.equal(valueOf(ms, "missionVsMaze", "small"), 15);   // the middle mission, 300 of 2000
  assert.equal(valueOf(ms, "feeVsMaze", "small"), 0.5);
  assert.equal(valueOf(ms, "feeEatsMission"), 100);
  assert.equal(valueOf(ms, "shopVsMarket", "bombs"), 2);
  assert.equal(valueOf(ms, "shopVsMarket", "rescue"), undefined);   // not on the market
  assert.equal(valueOf(ms, "swapGain"), -3);                 // the best swap still loses
});

test("speed: the hero's lead at the start and after the last dot", () => {
  const ms = speed(FACTS);
  assert.equal(valueOf(ms, "leadStart"), 20);                // 360 / 300
  assert.equal(valueOf(ms, "leadEnd", "small"), 24);         // 5 steps: 310 / 250
  assert.equal(valueOf(ms, "leadEnd", "big"), 10);           // both at their min: 220 / 200
});

const T = { id: "x", ok: [3, 5], limit: [1, 10] };
test("a verdict per zone; the bounds belong to the better zone", () => {
  const of = (value) => judgeAll([{ id: "x", value }], [T])[0].verdict;
  assert.deepEqual([3, 4, 5].map(of), ["ok", "ok", "ok"]);
  assert.deepEqual([1, 2.99, 5.01, 10].map(of), ["doubt", "doubt", "doubt", "doubt"]);
  assert.deepEqual([0.9, 10.1].map(of), ["broken", "broken"]);
});

test("no target is never a pass", () => {
  assert.equal(judgeAll([{ id: "y", value: 4 }], [T])[0].verdict, "noTarget");
});

test("a null bound is open", () => {
  const t = { id: "x", ok: [null, 0], limit: [null, 0] };
  assert.equal(judgeAll([{ id: "x", value: -99 }], [t])[0].verdict, "ok");
  assert.equal(judgeAll([{ id: "x", value: 1 }], [t])[0].verdict, "broken");
});

test("a measure that is not a number stops the check", () => {
  for (const value of [NaN, Infinity, undefined]) assert.throws(() => judgeAll([{ id: "x", value }], [T]), /x/);
});

test("a bad targets file is refused, not skipped", () => {
  const bad = [
    { id: "typo", ok: [1, 2], limit: [0, 3] },               // no such measure
    { id: "x", ok: [5, 3], limit: [1, 10] },                 // upside down
    { id: "x", ok: [0, 5], limit: [1, 10] },                 // ok sticks out of limit
    { id: "x", ok: [null, 5], limit: [1, 10] },
    { id: "x", ok: ["3", 5], limit: [1, 10] },
    { id: "x", ok: [3, 5] },
  ];
  for (const t of bad) assert.throws(() => checkTargets([t], ["x"]), /targets/, JSON.stringify(t));
  assert.throws(() => checkTargets([T, T], ["x"]), /targets/);
  assert.doesNotThrow(() => checkTargets([T], ["x"]));
});

test("the report: worst first, an example target is called one", () => {
  const texts = { measures: { a: "А {of}: {value}", b: "Б: {value}" }, maps: { m: "малък" },
                  verdicts: { ok: "наред", doubt: "съмнително", broken: "счупено", noTarget: "няма цел" },
                  target: "цел {range}", example: "примерна", from: "от {a}", to: "до {b}", both: "{a}–{b}",
                  title: "Баланс", total: "{n} {verdict}" };
  const out = report([
    { id: "b", value: 1, verdict: "ok", target: { ok: [null, 2] } },
    { id: "a", of: "m", value: 45.812, verdict: "broken", target: { ok: [3, 5], example: true } },
  ], texts);
  const a = out.findIndex((l) => l.includes("А малък: 45,8")), b = out.findIndex((l) => l.includes("Б: 1"));
  assert.ok(a >= 0 && b > a);
  assert.match(out[a], /счупено.*цел 3–5, примерна/);
  assert.match(out[b], /наред.*цел до 2/);
  assert.doesNotMatch(out[b], /примерна/);
});

test("the real game: facts are read, every measure has its text, the targets file is good", () => {
  const ms = [...economy(readFacts()), ...speed(readFacts())];
  assert.ok(ms.length > 0);
  assert.doesNotThrow(() => checkTargets(TARGETS.targets, ms.map((m) => m.id)));
  assert.equal(judgeAll(ms, TARGETS.targets).length, ms.length);
  for (const m of ms) assert.equal(typeof TEXTS.measures[m.id], "string", m.id);
  assert.ok(report(judgeAll(ms, TARGETS.targets), TEXTS).every((l) => !/[{}]|undefined|NaN/.test(l)));
});
