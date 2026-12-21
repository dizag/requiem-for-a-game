// player-stats.test.mjs — players-admin Task 10: statsOf, the head of the
// admin Players tab (now / today / this week / countries), pure, with a
// fixed now.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { statsOf } = require("../server/admin/player-stats.cjs");

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 21, 15, 0, 0);    // 15:00 UTC
const MIDNIGHT = Date.UTC(2026, 11, 21);
const row = (pid, last, country = "") => ({ pid, last, country });

test("now counts distinct live pids (two tabs of one player are one)", () => {
  const live = [{ pid: "a", country: "BG" }, { pid: "a", country: "BG" }, { pid: "b", country: "" }];
  assert.equal(statsOf({ rows: [], live, now: NOW, days: 7 }).now, 2);
});

test("today: last since the UTC midnight, or live; the boundary is inclusive", () => {
  const rows = [row("at", MIDNIGHT), row("before", MIDNIGHT - 1), row("later", NOW - 1000), row("old", NOW - 3 * DAY)];
  const s = statsOf({ rows, live: [{ pid: "old" }, { pid: "fresh" }], now: NOW, days: 7 });
  // at, later, old (live), fresh (live, no row yet)
  assert.equal(s.today, 4);
});

test("week: the same over `days` UTC days (today and the days-1 before it)", () => {
  const start = MIDNIGHT - 6 * DAY;
  const rows = [row("in", start), row("out", start - 1), row("today", NOW), row("never", 0)];
  const s = statsOf({ rows, live: [], now: NOW, days: 7 });
  assert.equal(s.week, 2);
  assert.equal(statsOf({ rows, live: [], now: NOW, days: 1 }).week, 1);
});

test("countries: the week set by country, \"\" is \"?\", most first, then by name", () => {
  const rows = [row("a", NOW, "BG"), row("b", NOW, "BG"), row("c", NOW, ""), row("d", NOW, "DE"),
                row("e", NOW, "DE"), row("f", NOW, "BG"), row("old", NOW - 30 * DAY, "FR")];
  const live = [{ pid: "g", country: "" }, { pid: "a", country: "BG" }];
  const s = statsOf({ rows, live, now: NOW, days: 7 });
  assert.deepEqual(s.countries, [["BG", 3], ["?", 2], ["DE", 2]]);
});

test("a live pid without a row counts with the live country", () => {
  const s = statsOf({ rows: [], live: [{ pid: "x", country: "RO" }], now: NOW, days: 7 });
  assert.deepEqual(s, { now: 1, today: 1, week: 1, countries: [["RO", 1]] });
});

test("empty input gives zeros", () => {
  assert.deepEqual(statsOf({ rows: [], live: [], now: NOW, days: 7 }), { now: 0, today: 0, week: 0, countries: [] });
});
