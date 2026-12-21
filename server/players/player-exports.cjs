// player-exports.cjs — playerExports({directory, bans, visits}): the player
// sections of GET /export, as HttpRoutes's `exports` table
//   section -> async ({after, limit, since}) -> {items: [[key, value]], next}
//   directory  the in-memory rows (PlayerDirectory.rows()), by pid: 0 reads
//   bans       the in-memory bans (BanBook.list()), by ban id: 0 reads
//   visits     visitRecord.since(since, after, limit): end > since, by end
//              then id; after/next are the composite "<end>|<id>" cursor
// A bad argument (a limit that is not a positive integer, a since that is not
// a finite number, an after that is not a string) throws: the route's 400.
// The page cap is EXPORT_PAGE_MAX, the same as the store's sections.
/* players-admin Task 7 (ruling F5). */
"use strict";
const { EXPORT_PAGE_MAX } = require("../../src/config/relay-numbers.cjs");

const bad = (why) => { throw new Error(why); };
const CHECKS = [
  [({ after }) => after === null || typeof after === "string", "after must be a key or null"],
  [({ limit }) => Number.isInteger(limit) && limit >= 1, "limit must be a positive integer"],
  [({ since }) => Number.isFinite(since), "since must be a number"],
];
// the arguments with their defaults, checked; the limit capped
function argsOf({ after = null, limit = EXPORT_PAGE_MAX, since = 0 } = {}) {
  const a = { after, limit, since };
  for (const [ok, why] of CHECKS) if (!ok(a)) bad(why);
  return { ...a, limit: Math.min(limit, EXPORT_PAGE_MAX) };
}

// [[key, value]] -> one page by key after `after`; next only when more remain
function pageOf(entries, after, limit) {
  const rest = entries.filter(([k]) => after === null || k > after).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const items = rest.slice(0, limit);
  return { items, next: rest.length > limit ? items[items.length - 1][0] : null };
}

const rowEntry = ({ pid, ...row }) => [pid, row];
const banEntry = (ban) => [ban.id, ban];
const visitEntry = ({ id, ...visit }) => [id, visit];

function playerExports({ directory, bans, visits }) {
  return Object.freeze({
    directory: async (q) => { const a = argsOf(q); return pageOf(directory.rows().map(rowEntry), a.after, a.limit); },
    bans: async (q) => { const a = argsOf(q); return pageOf(bans.list().map(banEntry), a.after, a.limit); },
    visits: async (q) => {
      const a = argsOf(q);
      const page = await visits.since(a.since, a.after, a.limit);
      return { items: page.items.map(visitEntry), next: page.next };
    },
  });
}

module.exports = { playerExports };
