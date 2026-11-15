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
