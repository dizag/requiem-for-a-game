// visit-scan.cjs — page and since over a plain list of stored visits
// ({id, ...visit}), the same answers the Firestore queries give; used by the
// memory and file adapters of visit-record.cjs.
//   pageOf(list, pid, before, n)  -> {items, next}: the pid's visits, newest
//     first (ids ascend, the start is inverted in the id), ids after before (null = from the newest); next = the last id,
//     or null when fewer than n came back;
//   sinceOf(list, endMs, after, n) -> {items, next}: visits with end > endMs,
//     by end then id, after the "<end>|<id>" cursor (null = from the start);
//     next = the last one's cursor, or null when fewer than n came back.
/* players-admin Task 4 (rulings F5, F7). */
"use strict";
const { sinceCursor, parseCursor } = require("./visit-keys.cjs");

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byEndId = (a, b) => cmp(a.end, b.end) || cmp(a.id, b.id);

const pidRange = (pid) => [pid + "~", pid + "~\uf8ff"];

function pageOf(list, pid, before, n) {
  const [lo, hi] = pidRange(pid);
  const items = list.filter((v) => v.id >= lo && v.id <= hi && (before == null || v.id > before))
    .sort((a, b) => cmp(a.id, b.id)).slice(0, n);
  return { items, next: items.length === n && n > 0 ? items[items.length - 1].id : null };
}

function sinceOf(list, endMs, after, n) {
  const c = parseCursor(after);
  const items = list.filter((v) => v.end > endMs && (c === null || byEndId(v, c) > 0))
    .sort(byEndId).slice(0, n);
  const last = items[items.length - 1];
  return { items, next: items.length === n && n > 0 ? sinceCursor(last.end, last.id) : null };
}

module.exports = { pageOf, sinceOf, pidRange };
