// daily-budget.cjs — dailyBudget({clock, log}): the relay's one daily
// Firestore WriteBudget with the config's caps (FS_DAILY_WRITES, FS_WARN_PCT,
// FS_ACCOUNT_RESERVE_PCT). The world store and the player records book on the
// same object, so together they stay inside the free tier.
/* players-admin Task 4: the numbers moved here from relay-store.cjs's
   firestoreStore; they still live in src/config/relay-numbers.cjs. */
"use strict";
const N = require("../../src/config/relay-numbers.cjs");
const { WriteBudget } = require("./write-budget.cjs");

const dailyBudget = ({ clock, log }) => new WriteBudget({
  max: N.FS_DAILY_WRITES, warnPct: N.FS_WARN_PCT, reservePct: N.FS_ACCOUNT_RESERVE_PCT, clock, log });

module.exports = { dailyBudget };
