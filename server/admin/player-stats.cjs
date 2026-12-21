// player-stats.cjs — statsOf({rows, live, now, days}) -> {now, today, week,
// countries}: the head of the admin Players tab. Pure.
//   now       distinct pids in live (tracker.live(): two tabs are one player)
//   today     pids whose row's last is at or after today's UTC midnight, or live
//   week      the same from the UTC midnight days-1 days before today
//   countries the week's pids by country ("" -> "?"), as [[cc, n]], most
//             first, then by cc
// rows = directory rows {pid, last, country}; a live pid with no row yet
// counts with its live country.
/* players-admin Task 10. */
"use strict";
const { UTC_DAY_MS: DAY_MS } = require("../../src/config/relay-numbers.cjs");
const NO_COUNTRY = "?";

const midnightOf = (now) => now - (((now % DAY_MS) + DAY_MS) % DAY_MS);
const byCount = ([a, n], [b, m]) => m - n || (a < b ? -1 : a > b ? 1 : 0);

// pid -> country of everyone seen at or after `since`, or live
function seenSince(rows, live, since) {
  const seen = new Map();
  for (const r of rows) if (r.last >= since) seen.set(r.pid, r.country);
  for (const v of live) if (!seen.has(v.pid)) seen.set(v.pid, v.country);
  return seen;
}

function countriesOf(seen) {
  const n = new Map();
  for (const cc of seen.values()) { const k = cc || NO_COUNTRY; n.set(k, (n.get(k) || 0) + 1); }
  return [...n].sort(byCount);
}

function statsOf({ rows, live, now, days }) {
  const midnight = midnightOf(now);
  const week = seenSince(rows, live, midnight - (days - 1) * DAY_MS);
  return {
    now: new Set(live.map((v) => v.pid)).size,
    today: seenSince(rows, live, midnight).size,
    week: week.size,
    countries: countriesOf(week),
  };
}

module.exports = { statsOf };
