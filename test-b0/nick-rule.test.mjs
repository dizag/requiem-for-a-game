// nick-rule.test.mjs — players-admin Task 5: cleanNick, the one rule for a nickname.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { cleanNick } = require("../server/players/nick-rule.cjs");
const N = require("../src/config/relay-numbers.cjs");

test("relay numbers: NICK_MAX 20, NICK_PER_MIN 6", () => {
  assert.equal(N.NICK_MAX, 20);
  assert.equal(N.NICK_PER_MIN, 6);
});

test("trims and collapses whitespace", () => {
  assert.equal(cleanNick("  Ana   Maria "), "Ana Maria");
  assert.equal(cleanNick("a\tb\nc"), "a b c");
});

test("a 30-character input is cut to NICK_MAX", () => {
  assert.equal(cleanNick("x".repeat(30)), "x".repeat(20));
  assert.equal(cleanNick("y".repeat(19) + " zzzz"), "y".repeat(19), "no trailing space after the cut");
});

test("control and direction characters are stripped", () => {
  assert.equal(cleanNick("\u0007x"), "x");
  assert.equal(cleanNick("a\u0000b\u007f"), "ab");
  assert.equal(cleanNick("\u202Eevil"), "evil");
});

test("the cut never splits a surrogate pair", () => {
  const s = "a".repeat(19) + "😀😀";
  assert.equal(cleanNick(s), "a".repeat(19) + "😀");
});

test("a non-string or an empty result is null", () => {
  for (const v of [42, null, undefined, {}, [], true]) assert.equal(cleanNick(v), null);
  assert.equal(cleanNick(""), null);
  assert.equal(cleanNick("   "), null);
  assert.equal(cleanNick("\u0007\u0008"), null);
});

// ---- fix round 1: lone surrogates never pass ----
const LONE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

test("a lone surrogate from the client is stripped", () => {
  assert.equal(cleanNick("x\ud800y"), "xy");
  assert.equal(cleanNick("x\udc00y"), "xy");
  assert.equal(cleanNick("\ud83d"), null);
  assert.equal(cleanNick("ok😀"), "ok😀");   // a whole pair stays
});

test("firstNameOf's code-unit cut leaves a dangling high surrogate; cleanNick drops it", () => {
  const { firstNameOf } = require("../server/auth/auth-port.cjs");
  const first = firstNameOf("a".repeat(19) + "😀 Smith");
  assert.ok(LONE.test(first), "the precondition: a dangling half");
  const nick = cleanNick(first);
  assert.equal(nick, "a".repeat(19));
  assert.ok(!LONE.test(nick));
});

test("the NICK_MAX cut never leaves half a pair", () => {
  for (const s of ["😀".repeat(25), "a" + "😀".repeat(25), "ab\ud800" + "😀".repeat(25)]) {
    const nick = cleanNick(s);
    assert.ok(!LONE.test(nick), JSON.stringify(nick));
    assert.ok(Array.from(nick).length <= N.NICK_MAX);
  }
});
