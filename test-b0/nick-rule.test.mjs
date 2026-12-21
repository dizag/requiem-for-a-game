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
