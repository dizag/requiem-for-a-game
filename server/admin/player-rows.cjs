// player-rows.cjs — the rows of the admin Players table. Pure.
//   mergedRows(rows, live)  directory rows plus the live players: a live
//                           pid's row is live:true and takes the live
//                           address and place (where the player is now); a
//                           live pid with no row yet is listed (first = its
//                           start, last 0); live rows first, then last desc,
//                           then pid
//   matching(rows, q)       a case-insensitive part of nick, pid, ip,
//                           country or city ("" = all)
//   capped(rows, max)       -> {rows, more}: the first max, more when cut
// The ban column is the caller's (BanBook.activeFor).
/* players-admin Task 10. */
"use strict";

const blank = (v) => ({ pid: v.pid, nick: "", kind: v.kind, first: v.start, last: 0, ip: "", country: "", city: "",
                        totalMs: 0, visits: 0 });
const pick = ({ pid, nick, kind, first, last, ip, country, city, totalMs, visits }) =>
  ({ pid, nick, kind, first, last, ip, country, city, totalMs, visits });
const or = (now, was) => now || was;

// the newest live visit of each pid (two tabs: the later one)
function liveByPid(live) {
  const by = new Map();
  for (const v of live) if (!by.has(v.pid) || v.start > by.get(v.pid).start) by.set(v.pid, v);
  return by;
}

const liveRow = (row, v) => ({ ...row, nick: or(row.nick, v.nick), ip: or(v.ip, row.ip),
                               country: or(v.country, row.country), city: or(v.city, row.city), live: true });

const order = (a, b) => Number(b.live) - Number(a.live) || b.last - a.last || (a.pid < b.pid ? -1 : a.pid > b.pid ? 1 : 0);

function mergedRows(rows, live) {
  const now = liveByPid(live);
  const out = rows.map((r) => (now.has(r.pid) ? liveRow(pick(r), now.get(r.pid)) : { ...pick(r), live: false }));
  const listed = new Set(rows.map((r) => r.pid));
  for (const [pid, v] of now) if (!listed.has(pid)) out.push(liveRow(blank(v), v));
  return out.sort(order);
}

const FIELDS = ["nick", "pid", "ip", "country", "city"];
function matching(rows, q) {
  const low = q.toLowerCase();
  if (!low) return rows;
  return rows.filter((r) => FIELDS.some((k) => String(r[k] || "").toLowerCase().includes(low)));
}

const capped = (rows, max) => ({ rows: rows.slice(0, max), more: rows.length > max });

module.exports = { mergedRows, matching, capped };
