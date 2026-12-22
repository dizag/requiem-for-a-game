// src/app/admin/players/model.js — players-admin Task 11: the Players tab's
// pure model. No DOM, no socket, no clock of its own (`now` comes in).
//   sortRows(rows, key, dir) -> a sorted copy (key: a SORT_BY name; dir asc|desc)
//   nextSort(cur, key)        -> the sort after a header click
//   filterRows(rows, q)       -> the rows whose nick, pid, ip, country or city hold q
//   liveRows(rows, on)        -> on: only the rows in a room now; off: all
//   liveCount(rows)           -> how many rows are in a room now
//   fmtDuration(ms)           -> "1d 2h" | "1h 2m" | "3m" | "4s"
//   placeOf(row)              -> "BG · Sofia" | "BG" | "Sofia" | "?"
//   banLabel(ban, now)        -> {key, until}: forever / until a time / lifted
//   banActive(ban, now)       -> it still bites (not lifted, not run out)

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const UNKNOWN = "?";
const known = (s) => typeof s === "string" && s !== "" && s !== UNKNOWN;

function placeOf(row){
  const parts = [row.country, row.city].filter(known);
  return parts.length ? parts.join(" · ") : UNKNOWN;
}

// a column -> how two rows compare (ascending) and where it starts on a first click
const text = (f) => (a, b) => collator.compare(f(a), f(b));
const num = (f) => (a, b) => f(a) - f(b);
const lastSeen = (r) => (r.live ? Infinity : Number(r.last) || 0);
const SORT_BY = Object.freeze({
  nick:   { cmp: text((r) => String(r.nick ?? "")), dir: "asc" },
  kind:   { cmp: text((r) => String(r.kind ?? "")), dir: "asc" },
  place:  { cmp: text(placeOf), dir: "asc" },
  ip:     { cmp: text((r) => String(r.ip ?? "")), dir: "asc" },
  last:   { cmp: (a, b) => { const x = lastSeen(a), y = lastSeen(b); return x === y ? 0 : x < y ? -1 : 1; }, dir: "desc" },
  total:  { cmp: num((r) => Number(r.totalMs) || 0), dir: "desc" },
  visits: { cmp: num((r) => Number(r.visits) || 0), dir: "desc" },
});
const SORT0 = Object.freeze({ key: "last", dir: "desc" });
const FACTOR = Object.freeze({ asc: 1, desc: -1 });

function sortRows(rows, key, dir){
  const copy = [...rows];
  if (!Object.hasOwn(SORT_BY, key)) return copy;
  const f = Object.hasOwn(FACTOR, dir) ? FACTOR[dir] : 1;
  const cmp = SORT_BY[key].cmp;
  return copy.sort((a, b) => f * cmp(a, b));   // stable: equal rows keep their order
}

const FLIP = Object.freeze({ asc: "desc", desc: "asc" });
function nextSort(cur, key){
  if (!Object.hasOwn(SORT_BY, key)) return cur;
  if (cur.key === key) return { key, dir: FLIP[cur.dir] || SORT_BY[key].dir };
  return { key, dir: SORT_BY[key].dir };
}

const FIELDS = ["nick", "pid", "ip", "country", "city"];
function filterRows(rows, q){
  const needle = String(q ?? "").trim().toLowerCase();
  if (!needle) return [...rows];
  return rows.filter((r) => FIELDS.some((f) => String(r[f] ?? "").toLowerCase().includes(needle)));
}

const isLive = (r) => r.live === true;
const liveRows = (rows, on) => (on ? rows.filter(isLive) : rows);
const liveCount = (rows) => rows.filter(isLive).length;

const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, DAY = 24 * HOUR;
// the largest unit first, two units at most
const SPANS = [
  [DAY, (ms) => Math.floor(ms / DAY) + "d " + Math.floor((ms % DAY) / HOUR) + "h"],
  [HOUR, (ms) => Math.floor(ms / HOUR) + "h " + Math.floor((ms % HOUR) / MIN) + "m"],
  [MIN, (ms) => Math.floor(ms / MIN) + "m"],
  [0, (ms) => Math.floor(ms / SEC) + "s"],
];
function fmtDuration(ms){
  const v = Number.isFinite(ms) && ms > 0 ? ms : 0;
  return SPANS.find(([floor]) => v >= floor)[1](v);
}

const lifted = (ban) => ban.lifted != null;
const forever = (ban) => ban.until == null;
// the first that holds names the ban's label
const BAN_LABEL = [
  [lifted, () => ({ key: "admin.players.bans.lifted", until: null })],
  [forever, () => ({ key: "admin.players.bans.forever", until: null })],
  [() => true, (ban) => ({ key: "admin.players.bans.until", until: ban.until })],
];
const banLabel = (ban) => BAN_LABEL.find(([hit]) => hit(ban))[1](ban);
const banActive = (ban, now) => !lifted(ban) && (forever(ban) || ban.until > now);

export { sortRows, nextSort, filterRows, liveRows, liveCount, fmtDuration, placeOf, banLabel, banActive, SORT0, SORT_BY };
