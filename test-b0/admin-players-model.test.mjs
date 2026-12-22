// admin-players-model.test.mjs — players-admin Task 11: the Players tab's
// pure model (src/app/admin/players/model.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { sortRows, filterRows, fmtDuration, placeOf, banLabel, banActive, nextSort, SORT0 }
  from "../src/app/admin/players/model.js";

const row = (o) => ({ pid: "p", nick: "", kind: "guest", first: 0, last: 0, ip: "", country: "", city: "",
                      totalMs: 0, visits: 0, live: false, ban: null, ...o });
const ROWS = [
  row({ pid: "a", nick: "zed", kind: "account", last: 100, totalMs: 5, visits: 3, country: "BG", city: "Sofia" }),
  row({ pid: "b", nick: "Amy", kind: "guest", last: 300, totalMs: 9, visits: 1, country: "DE", city: "Berlin" }),
  row({ pid: "c", nick: "bob", kind: "guest", last: 0, live: true, totalMs: 1, visits: 2 }),
  row({ pid: "d", nick: "amy2", kind: "account", last: 200, totalMs: 7, visits: 10, ip: "10.0.0.9" }),
];
const pids = (rows) => rows.map((r) => r.pid).join("");

test("sortRows: the default is last seen, newest first, a live player on top", () => {
  assert.deepEqual(SORT0, { key: "last", dir: "desc" });
  assert.equal(pids(sortRows(ROWS, SORT0.key, SORT0.dir)), "cbda");
  assert.equal(pids(sortRows(ROWS, "last", "asc")), "adbc");
});

test("sortRows: text columns by collation (case aside, numbers in order), numbers as numbers", () => {
  assert.equal(pids(sortRows(ROWS, "nick", "asc")), "bdca");
  assert.equal(pids(sortRows(ROWS, "nick", "desc")), "acdb");
  assert.equal(pids(sortRows(ROWS, "visits", "desc")), "dacb");
  assert.equal(pids(sortRows(ROWS, "total", "asc")), "cadb");
  assert.equal(pids(sortRows(ROWS, "kind", "asc")), "adbc");   // stable within a kind
  assert.equal(pids(sortRows(ROWS, "place", "asc")), "cdab");  // "?" first, then BG · Sofia, DE · Berlin
  const ips = [row({ pid: "x", ip: "10.0.0.20" }), row({ pid: "y", ip: "10.0.0.9" }), row({ pid: "z", ip: "9.1.1.1" })];
  assert.equal(pids(sortRows(ips, "ip", "asc")), "zyx", "an address sorts by its numbers");
});

test("sortRows: does not touch its input; an unknown key keeps the order", () => {
  const before = pids(ROWS);
  sortRows(ROWS, "nick", "asc");
  assert.equal(pids(ROWS), before);
  assert.equal(pids(sortRows(ROWS, "toString", "asc")), before);
});

test("nextSort: the same column flips; a new column starts at its own direction", () => {
  assert.deepEqual(nextSort(SORT0, "last"), { key: "last", dir: "asc" });
  assert.deepEqual(nextSort({ key: "last", dir: "asc" }, "last"), { key: "last", dir: "desc" });
  assert.deepEqual(nextSort(SORT0, "nick"), { key: "nick", dir: "asc" });
  assert.deepEqual(nextSort(SORT0, "visits"), { key: "visits", dir: "desc" });
  assert.deepEqual(nextSort(SORT0, "bogus"), SORT0);
});

test("filterRows: a case-insensitive part of nick, pid, ip, country or city; blank = all", () => {
  assert.equal(pids(filterRows(ROWS, "AMY")), "bd");
  assert.equal(pids(filterRows(ROWS, "sofia")), "a");
  assert.equal(pids(filterRows(ROWS, "10.0.")), "d");
  assert.equal(pids(filterRows(ROWS, "de")), "b");
  assert.equal(pids(filterRows(ROWS, "c")), "c");
  assert.equal(pids(filterRows(ROWS, "  ")), "abcd");
  assert.equal(pids(filterRows(ROWS, undefined)), "abcd");
});

test("fmtDuration: days, hours, minutes; seconds under a minute", () => {
  assert.equal(fmtDuration(3723000), "1h 2m");
  assert.equal(fmtDuration(0), "0s");
  assert.equal(fmtDuration(59000), "59s");
  assert.equal(fmtDuration(60000), "1m");
  assert.equal(fmtDuration(90061000), "1d 1h");
  assert.equal(fmtDuration(-5), "0s");
  assert.equal(fmtDuration(NaN), "0s");
});

test("placeOf: country · city, either alone, or ? when none", () => {
  assert.equal(placeOf({ country: "BG", city: "Sofia" }), "BG · Sofia");
  assert.equal(placeOf({ country: "BG", city: "" }), "BG");
  assert.equal(placeOf({ country: "?", city: "" }), "?");
  assert.equal(placeOf({}), "?");
});

test("banLabel and banActive: forever, until a time, lifted; an expired ban is not active", () => {
  const now = 1000;
  assert.deepEqual(banLabel({ until: null, lifted: null }, now), { key: "admin.players.bans.forever", until: null });
  assert.deepEqual(banLabel({ until: 5000, lifted: null }, now), { key: "admin.players.bans.until", until: 5000 });
  assert.deepEqual(banLabel({ until: null, lifted: 900 }, now), { key: "admin.players.bans.lifted", until: null });
  assert.equal(banActive({ until: null, lifted: null }, now), true);
  assert.equal(banActive({ until: 5000, lifted: null }, now), true);
  assert.equal(banActive({ until: 500, lifted: null }, now), false);
  assert.equal(banActive({ until: null, lifted: 900 }, now), false);
});

import { liveRows, liveCount } from "../src/app/admin/players/model.js";
test("liveRows: off keeps all, on keeps only live === true; liveCount counts them", () => {
  const rows = [{ pid: "a", live: true }, { pid: "b", live: false }, { pid: "c" }, { pid: "d", live: "yes" }];
  assert.deepEqual(liveRows(rows, false), rows);
  assert.deepEqual(liveRows(rows, true).map((r) => r.pid), ["a"]);
  assert.equal(liveCount(rows), 1);
  assert.equal(liveCount([]), 0);
});
