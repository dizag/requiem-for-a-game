// lang.test.mjs — the language file: t(key, args) looks the key up in the
// chosen language, then in English, then returns the key itself. The chosen
// language is module state, so every test sets it first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { t, setLang, KEYS } from "../src/lang/index.js";
import en from "../src/lang/en.js";
import bg from "../src/lang/bg.js";

test("English is the default: conquest.won", () => {
  setLang("en");
  assert.equal(t("conquest.won"), "THE MAZE IS YOURS");
});

test("setLang('bg') gives today's Bulgarian text", () => {
  setLang("bg");
  try {
    assert.equal(t("conquest.won"), "ЛАБИРИНТЪТ Е ТВОЙ");
  } finally { setLang("en"); }
});

test("args fill {name} places", () => {
  setLang("en");
  assert.equal(t("siege.dots", { n: 3, need: 9 }), "DOTS 3/9");
});

test("a key missing in bg falls back to en", () => {
  const missing = KEYS.find(k => !(k in bg));
  assert.ok(missing, "the test needs a key that bg does not have");
  setLang("bg");
  try {
    assert.equal(t(missing), en[missing]);
  } finally { setLang("en"); }
});

test("an unknown key returns the key itself", () => {
  setLang("en");
  assert.equal(t("no.such.key"), "no.such.key");
});

test("an unknown language falls back to en", () => {
  setLang("xx");
  try {
    assert.equal(t("conquest.won"), "THE MAZE IS YOURS");
  } finally { setLang("en"); }
});

test("KEYS lists every en key, including the required ones", () => {
  assert.deepEqual(KEYS, Object.keys(en));
  for (const k of ["conquest.won", "classic.allDots", "attempt.failed", "classic.exitWon",
    "classic.allCaught", "death.banner", "start.prompt", "siege.dots", "siege.towers",
    "siege.mazeTaken", "siege.underAttack", "siege.attackers", "refused.rules",
    "refused.proto", "refused.cool", "refused.noId"]) assert.ok(KEYS.includes(k), k);
});

test("bg has no key that en lacks", () => {
  assert.deepEqual(Object.keys(bg).filter(k => !KEYS.includes(k)), []);
});

test("w.msgArgs travels in serialize/restore, not in tickHash", async () => {
  const Core = await import("./fixtures/core.mjs");
  const w = Core.createWorld({ seed: 7 });
  assert.equal(w.msgArgs, null);
  const h0 = w.tickHash();
  w.msg = "attempt.n"; w.msgArgs = { n: 3 };
  assert.equal(w.tickHash(), h0, "msg/msgArgs are not hashed");
  const w2 = Core.createWorld({ seed: 7 });
  w2.restore(w.serialize());
  assert.equal(w2.msg, "attempt.n");
  assert.deepEqual(w2.msgArgs, { n: 3 });
});

// bombs Task 5: the flame's death markers (deadTo keys the core emits from
// src/plugins/artifacts/fuse.js since artifacts T7, not t() literals) exist
// in both languages
test("by.bomb and by.ownBomb exist in en and bg", () => {
  setLang("en");
  assert.equal(t("by.bomb", { n: 2 }), "P2's bomb");
  assert.equal(t("by.ownBomb"), "your own bomb");
  for (const k of ["by.bomb", "by.ownBomb"]) assert.ok(k in bg, k);
});

// Market T8: the market page's keys, each in en and bg
const MARKET_KEYS = ["market.title", "market.points", "market.fee", "market.give", "market.take",
  "market.cost", "market.swap", "market.exits", "market.exit.go", "market.exit.closed", "market.exit.market",
  "market.home", "market.packEmpty", "market.count", "market.side.N", "market.side.E", "market.side.S", "market.side.W"];
test("Market T8: every market.* key has en and bg", () => {
  for (const k of MARKET_KEYS) {
    assert.ok(Object.hasOwn(en, k), "en " + k);
    assert.ok(Object.hasOwn(bg, k), "bg " + k);
  }
  assert.deepEqual(KEYS.filter((k) => k.startsWith("market.") && !Object.hasOwn(bg, k)), [], "no market key only in en");
});
