// nick-rule.cjs — cleanNick(v) -> string | null: the one rule a nickname
// passes before the relay keeps it. Whitespace runs (tabs, new lines too)
// become one space; control characters and the direction overrides (which
// could turn the text around in another player's view) are stripped; the
// result is trimmed and cut to NICK_MAX characters (never inside a
// surrogate pair). A non-string, or nothing left, is null.
/* players-admin Task 5. */
"use strict";
const N = require("../../src/config/relay-numbers.cjs");

const SPACES = /\s+/gu;
const HIDDEN = /[\p{Cc}\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu;

function cleanNick(v, max = N.NICK_MAX) {
  if (typeof v !== "string") return null;
  const flat = v.replace(SPACES, " ").replace(HIDDEN, "").trim();
  const cut = Array.from(flat).slice(0, max).join("").trim();
  return cut || null;
}

module.exports = { cleanNick };
