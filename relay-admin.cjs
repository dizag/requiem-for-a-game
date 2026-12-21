// relay-admin.cjs — Admin page Task 1: pure helpers for the relay's admin
// login (net-server.js). No state, no I/O.
"use strict";
const crypto = require("crypto");

const sha = (s) => crypto.createHash("sha256").update(String(s), "utf8").digest();

// given matches the real password. Off (false) when real is empty; given must
// be a string. Both sides are hashed first, so timingSafeEqual compares two
// equal-length digests and the time does not tell how much matched.
function passOk(given, real) {
  if (typeof real !== "string" || real === "" || typeof given !== "string") return false;
  return crypto.timingSafeEqual(sha(given), sha(real));
}

// the password part of "Basic base64(user:pass)" (the user is ignored);
// null when the header is absent or malformed
function basicPass(authHeader) {
  const m = /^Basic\s+([A-Za-z0-9+/=]+)\s*$/i.exec(typeof authHeader === "string" ? authHeader : "");
  if (!m) return null;
  const s = Buffer.from(m[1], "base64").toString("utf8");
  const at = s.indexOf(":");
  return at < 0 ? null : s.slice(at + 1);
}

// the relay's own numbers as the admin page shows them; listMs = how often
// the relay pushes the admin room list (the rooms legend says it);
// playersMs = how often the page asks the Players list again
function relayNumbers(c) {
  return { attackCoolMs: c.ATTACK_COOL_MS, resumeMs: c.RESUME_MS, awayMs: c.AWAY_MS,
           lagCut: c.LAG_CUT, xcHoldMs: c.XC_HOLD_MS, listMs: c.ADMIN_LIST_MS, playersMs: c.ADMIN_PLAYERS_MS };
}

// /debug and /drop open without the admin password (tests and local tools
// only): exactly PAC_DEBUG_OPEN=1
function debugOpen(env) {
  return !!env && env.PAC_DEBUG_OPEN === "1";
}

/* Task 3: one row of the admin room list. h = what the relay already
   computes: h.std (the standard rules hex), h.live(r) (live seats),
   h.ownedLabel(r) (the owned maze's label, or null). Never a CID: owner is
   that label only. Each table: the first entry that holds answers. */
const KINDS = [
  [(r, h) => !!h.ownedLabel(r), "owned"],
  [(r) => r.kind === "conquest", "maze"],
  [() => true, "room"],
];
const STATES = [
  [(r) => !!r.sleeping, "asleep"],
  [(r) => !!r.started, "running"],
  [() => true, "waiting"],
];
const WHYS = [
  [(r) => !r.rules, "oldPage"],
  [(r, h) => r.rules !== h.std, "testRules"],
  [(r, h, state) => state === "waiting", "notStarted"],
];
const pick = (table, ...a) => table.find(([hit]) => hit(...a))[1];
function adminRow(r, h) {
  const kind = pick(KINDS, r, h);
  const state = pick(STATES, r);
  const no = WHYS.find(([hit]) => hit(r, h, state));
  const row = { code: r.code, map: r.map || "", kind, mode: r.mode, players: h.live(r), N: r.N,
                state, watchable: !no };
  if (no) row.why = no[1];
  if (kind === "owned") row.owner = h.ownedLabel(r);
  return row;
}

module.exports = { passOk, basicPass, relayNumbers, debugOpen, adminRow };
