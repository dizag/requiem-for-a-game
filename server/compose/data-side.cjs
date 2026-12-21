// server/compose/data-side.cjs — players-admin pre-review: where the relay's
// data lives, moved out of net-server.js as is (no behaviour change). One job:
// build the ONE daily write budget (players-admin T4) and the stores that
// share it — the world store (Firestore with a project, else PAC_DATA, else
// memory), the players side (T5, T9: directory, bans, visits; geoPath =
// PAC_GEO_DB, "" = no geo) and the wallets over the world store.
"use strict";
const { openStore } = require("../../relay-store.cjs");
const Wallet = require("../../relay-wallet.cjs");
const { dailyBudget } = require("../store/daily-budget.cjs");
const { buildPlayersSide } = require("./players-side.cjs");
const { walletErr } = require("../util.cjs");

/**
 * @param {{fb:object|null, dataPath:string, flushMs:number, fs:object, clock:object,
 *          events:object, geoPath?:string, log?:Function}} o
 * @returns {{budget:object, store:object, players:object, wallets:object}}
 */
function buildDataSide({ fb, dataPath, flushMs, fs, clock, events, geoPath = "", log = console.log }) {
  const db = fb && fb.db, documentId = fb && fb.documentId;
  const budget = dailyBudget({ clock, log });   // the ONE daily write budget
  const store = openStore({ path: dataPath || undefined, flushMs, db, documentId, budget });
  const players = buildPlayersSide({ db, documentId, dataPath, fs, clock, budget, events, log, geoPath });
  const wallets = Wallet.createWallets(store, walletErr, (cid) => events.emit("walletMoved", cid));
  return { budget, store, players, wallets };
}

module.exports = { buildDataSide };
