// relay-numbers.cjs — the relay's own numbers (net-server.js). Not part of
// the game rules: kept out of numbers.js, whose every key enters DEFAULTS and
// so the rules hash (sessionHash). Change them here.
"use strict";

const N = Object.freeze({
  OPEN_MAZE_GHOSTS: 4, // the ghosts of an open square (ENTER's maze, a cold square), however many seats (owner 2026-11-28: "духовете почти не гонят"); at most ghosts.max
  HOME_MAX: 1024,      // records kept (code -> record); a square's record is never dropped
  SWEEP_DIV: 3,        // the world sweep runs every RESUME_MS / SWEEP_DIV ...
  SWEEP_MIN_MS: 50,    // ... but never more often than this (ms) ...
  SWEEP_MAX_MS: 1000,  // ... and never less often than this (ms)
  COOL_MIN: 20,        // an old-page room's coolTicks from the client: at least (ticks, 1 s)
  COOL_MAX: 6000,      // ... and at most (ticks, 5 min)
  HISTORY_KEEP: 200,       // a profile keeps its newest N history entries (store)
  ACHIEVEMENTS_KEEP: 500,  // ... and its newest N achievements
  EXPORT_PAGE_MAX: 1000,   // the most items one exportPage returns
  SMOKE_STEP_MS: 15000,    // tools/dev-smoke.cjs: the longest one step (a reply, a request) may take
  GUEST_ID_BYTES: 16,          // random bytes of a guest id ("g-" + 22 base64url)
  ACCOUNT_TICKET_MS: 43200000, // an account's id ticket lasts 12 h
  TAB_MAX: 64,                 // the longest tab token of {t:"ident"}
  KEY_MAX: 200,                // the longest id ticket of {t:"ident"}
  IDENT_PER_MIN: 30,           // new guests (POST /ident or a keyless socket ident) per client address per minute
  CLOSE_ELSEWHERE: 4001,       // the close code of a socket whose id opened in a newer tab
  SEEN_STEP_MS: 60000,         // a profile's lastSeen is written at most once a minute
  TOKEN_MAX: 4096,             // the longest sign-in token of {t:"auth"}
  AUTH_PER_MIN: 10,            // {t:"auth"} per socket per minute
  FS_BATCH_MAX: 500,           // Firestore: the most doc writes in one WriteBatch
  FS_PAGE: 300,                // ... docs per page of the start-up read (loadAll)
  FS_DAILY_WRITES: 20000,      // ... doc writes per UTC day (the free tier's cap)
  FS_WARN_PCT: 80,             // ... one log line when the day's writes reach this %
  FS_ACCOUNT_RESERVE_PCT: 25,  // ... this % of the day's writes only account docs may use (guests stop before it)
  ADMIN_FAIL_FREE: 5,          // admin login: wrong passwords a client address may try before it waits (= ADMIN_TRIES: one socket's worth; a reconnect waits)
  ADMIN_BACKOFF_MS: 2000,      // ... its first wait; doubled for each further wrong one
  ADMIN_BACKOFF_MAX_MS: 3600000, // ... and at most this (1 h)
  ADMIN_GLOBAL_PER_MIN: 30,    // ... wrong passwords from all clients in a minute that lock the login for everyone
  ADMIN_GLOBAL_LOCK_MS: 300000,  // ... for this long (5 min)
  ADMIN_FORGET_MS: 86400000,   // ... a client's count is forgotten this long after its last wrong one
  REPORT_OPEN_MAX: 256,        // economy Task 6: the most open mission reports {t:"K"} a room keeps
  SHOP_BUY_MAX: 9,             // economy Task 9: the most of one ware one {t:"buy"} may ask for
  MISSION_HAND_MS: 10000,      // economy Task 11 (pre-flight F6): a carrier who left a maze alive keeps the package this long for the next maze (a portal hop), then it drops where they stood
  ADMIN_TOKEN_MAX: 4096,       // players-admin Task 2: the longest admin login token (the same as TOKEN_MAX, tuned apart)
  ADMIN_VERIFY_MS: 15000,      // final fix wave T2: the most ms an admin login's token check may take; past it the socket is freed ("wait")
  NICK_MAX: 20,                // players-admin Task 1: the longest nickname (and the Google first-name seed)
  NICK_PER_MIN: 6,             // players-admin Task 5: the most {t:"nick"} one player may send in a minute (then "busy")
  PLAYERS_FLUSH_MS: 60000,     // players-admin Task 5 (Task 9 shares it): ms between two flushes of the player records' write queue
  GEO_RECHECK_MS: 3600000,     // players-admin Task 6: ms between two looks at the geo database file's mtime (a new monthly file is then reopened)
  GEO_MAX_AGE_MS: 2160000000,  // players-admin Task 6: a geo database file younger than this (25 days) is not downloaded again
  GEO_FETCH_MS: 120000,        // players-admin Task 6: the most ms the geo database download may take
  GEO_MAX_BYTES: 268435456,    // players-admin Task 6: the most bytes the geo database may inflate to (256 MiB)
  VISITS_REREAD_MS: 93600000,  // players-admin Task 7 (fix round 1 ruling): tools/export-visits.cjs re-reads this many ms (26 h) before its cursor: a visit whose write waited for the next day's budget is still caught
  BAN_DAYS: Object.freeze([1, 7, 0]), // players-admin Task 8: the ban lengths the owner may pick, in days; 0 = forever
  BAN_DAY_MS: 86400000,        // players-admin Task 8: ms in one ban day
  VISIT_GRACE_MS: 60000,       // players-admin Task 9: a tab that reconnects within this many ms of its last close stays one visit (the visit then ends at that close)
  ADMIN_PLAYERS_MAX: 2000,     // players-admin Task 10: the most rows one {t:"adminPlayers"} reply carries (newest first; more:true when cut)
  VISITS_PAGE: 20,             // players-admin Task 10: visits per {t:"adminVisits"} page (newest first)
  STATS_DAYS: 7,               // players-admin Task 10: the admin Players tab's "week": this many UTC days, today included
  ADMIN_ID_MAX: 128,           // players-admin Task 10: the longest pid / ban id an admin Players message takes (and echoes back); docSafe's limit
  UTC_DAY_MS: 86400000,        // players-admin Task 10: ms in one UTC calendar day (the Players tab's today / week)
  MISSION_SWEEP_MS: 1000,      // economy Task 11: ms between two looks at the missions' deadline and hand window
});

// the period of the world sweep for a resume window of resumeMs
const sweepMs = (resumeMs) =>
  Math.max(N.SWEEP_MIN_MS, Math.min(N.SWEEP_MAX_MS, Math.round(resumeMs / N.SWEEP_DIV)));

module.exports = Object.freeze({ ...N, sweepMs });
