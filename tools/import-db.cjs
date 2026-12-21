#!/usr/bin/env node
// tools/import-db.cjs — final fix wave I4: an export-db file (a backup) back
// into Firestore, through the Firestore store's own commit path (relay-store
// openStore with a db: its batches, its WriteBudget, its doc layout).
//
//   PAC_FIREBASE_PROJECT=<id> [PAC_FIREBASE_CREDENTIALS=<service-account file>] \
//     node tools/import-db.cjs --in pac-<time>.json [--confirm]
//
// The project and the credential path are the relay's own settings (env);
// the credential file is read by firebase-app.cjs only, never printed. The
// emulator host (FIRESTORE_EMULATOR_HOST) is read by firebase-admin itself.
//
// The backup is the truth: its squares, records and players are written as
// they are (a player: dropped, then its known list, its wallet with its
// ledger, its profile, its kit); records, players and missions in Firestore
// but not in the backup are dropped (economy Task 8: kits and missions). A square not in the backup stays (there is no
// square drop; the count is printed). Without --confirm it reads both
// sides and prints what it would write, writing nothing.
//
// Budget-aware: a restore needing more doc writes than today's import share
// (FS_DAILY_WRITES minus the account reserve, src/config/relay-numbers.cjs)
// is refused before anything is written. The relay should be stopped while
// it runs (its own writes share Firestore's daily quota). The writes go in
// commits of at most FS_BATCH_MAX docs; one that fails stops the import
// (run it again: it writes the same docs).
//
// players-admin T7: the player directory and the bans (SIDE_SECTIONS) go to
// their own collections, one put per row, each booked on the same daily
// WriteBudget as the store's commits and counted in the import share. They
// are history: rows in Firestore but not in the backup stay. The visits are
// not in the backup: tools/import-visits.cjs.
// Exit codes: 0 ok (or nothing to confirm), 1 bad usage / bad file / a
// failed write, 2 no project, 3 over the budget.
"use strict";
const nodeFs = require("node:fs");
const N = require("../src/config/relay-numbers.cjs");
const { VERSION, checkData } = require("../server/store/store-data.cjs");
const { refsOfOps } = require("../server/store/firestore-layout.cjs");
const { docSafe } = require("../server/players/pid-safe.cjs");

const EXIT = Object.freeze({ OK: 0, FAIL: 1, NO_PROJECT: 2, BUDGET: 3 });
const USAGE = "usage: node tools/import-db.cjs --in <backup.json> [--confirm]";
const PLAYER_SECTIONS = Object.freeze(["known", "wallets", "profiles", "kits", "hues"]);
// players-admin T7: backup section -> its collection (target.sides[collection].put(key, value))
const SIDE_SECTIONS = Object.freeze({ directory: "directory", bans: "bans" });

class ExitError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

// ---- the arguments: a value flag or a switch; anything else is refused
// (never echoed: it could be a secret typed by mistake)
const VALUE_FLAGS = { "--in": "in" };
const SWITCHES = { "--confirm": "confirm" };
function parseArgs(argv) {
  const opts = { confirm: false };
  for (let i = 0; i < argv.length; i++) {
    if (Object.hasOwn(SWITCHES, argv[i])) { opts[SWITCHES[argv[i]]] = true; continue; }
    if (!Object.hasOwn(VALUE_FLAGS, argv[i]) || i + 1 >= argv.length) throw new ExitError(EXIT.FAIL, USAGE);
    opts[VALUE_FLAGS[argv[i]]] = argv[++i];
  }
  if (!opts.in) throw new ExitError(EXIT.FAIL, USAGE);
  return opts;
}

// ---- the backup: JSON (a parse error quotes input: never shown) + checkData
function readBackup(fs, file) {
  let text;
  try { text = fs.readFileSync(file, "utf8"); } catch (e) {
    throw new ExitError(EXIT.FAIL, "import-db: cannot read " + file + " (" + (e.code || e.name) + ")");
  }
  let data;
  try { data = JSON.parse(text); } catch (e) {
    throw new ExitError(EXIT.FAIL, "import-db: " + file + " is not valid JSON");
  }
  const why = checkData(data);
  if (why !== null) throw new ExitError(EXIT.FAIL, "import-db: " + file + ": " + why + " (export-db v" + VERSION + ")");
  const sides = sidesOf(data);
  if (sides === null) throw new ExitError(EXIT.FAIL, "import-db: " + file + ": a directory row or a ban is malformed");
  return { ...data, profiles: data.profiles || {}, kits: data.kits || {}, hues: data.hues || {}, missions: data.missions || {},
           ...sides };
}

// the side sections, absent = empty; null when a key is not a safe doc id or a value not an object
const isRow = ([k, v]) => docSafe(k) && v !== null && typeof v === "object" && !Array.isArray(v);
function sidesOf(data) {
  const sides = Object.fromEntries(Object.keys(SIDE_SECTIONS).map((s) => [s, data[s] || {}]));
  const ok = Object.values(sides).every((t) => typeof t === "object" && !Array.isArray(t) && Object.entries(t).every(isRow));
  return ok ? sides : null;
}
const sideCount = (backup) => Object.keys(SIDE_SECTIONS).reduce((n, s) => n + Object.keys(backup[s]).length, 0);

// one put per side row, booked as "account" on the shared budget first;
// a refused one stops the import (run it again: it writes the same docs)
async function writeSides(target, backup) {
  for (const [section, col] of Object.entries(SIDE_SECTIONS)) {
    for (const [key, value] of Object.entries(backup[section])) {
      if (!target.budget.take(1, "account")) throw new ExitError(EXIT.BUDGET, "import-db: " + col + ": over today's budget; run it again tomorrow");
      await target.sides[col].put(key, value).catch((e) => {
        throw new ExitError(EXIT.FAIL, "import-db: " + col + ": a write failed (" + (e.code || e.name) + "); run it again");
      });
    }
  }
}

// ---- what is in Firestore now: every key of a section (the store's mirror)
async function keysOf(store, section) {
  const keys = [];
  let after = null;
  do {
    const page = await store.exportPage(section, after, N.EXPORT_PAGE_MAX);
    keys.push(...page.items.map(([k]) => k));
    after = page.next;
  } while (after !== null);
  return keys;
}
async function currentOf(store) {
  await store.loadAll();
  const players = new Set();
  for (const s of PLAYER_SECTIONS) for (const pid of await keysOf(store, s)) players.add(pid);
  return { squares: await keysOf(store, "squares"), records: await keysOf(store, "records"), players,
           missions: await store.loadMissions().then(() => keysOf(store, "missions")) };
}

// ---- the plan: groups of ops, one group per doc (a player's ops together)
const playersOf = (d) => new Set(PLAYER_SECTIONS.flatMap((s) => Object.keys(d[s])));
// a player's section -> its op
const PLAYER_OP = {
  known: (pid, v) => ({ k: "known", pid, cells: v }),
  wallets: (pid, v) => ({ k: "wallet", pid, w: v }),
  profiles: (pid, v) => ({ k: "profile", pid, p: v }),
  kits: (pid, v) => ({ k: "kit", pid, kit: v }),
  hues: (pid, v) => ({ k: "hue", pid, sq: v }),
};
function planOf(backup, now) {
  const players = playersOf(backup);
  const playerOps = (pid) => [{ k: "dropPlayer", pid },
    ...PLAYER_SECTIONS.filter((s) => Object.hasOwn(backup[s], pid)).map((s) => PLAYER_OP[s](pid, backup[s][pid]))];
  const dropRecords = now.records.filter((code) => !Object.hasOwn(backup.records, code));
  const dropPlayers = [...now.players].filter((pid) => !players.has(pid));
  const dropMissions = now.missions.filter((id) => !Object.hasOwn(backup.missions, id));
  const groups = [
    ...Object.values(backup.squares).map((sq) => [{ k: "square", sq }]),
    ...Object.values(backup.records).map((rec) => [{ k: "record", rec }]),
    ...[...players].map(playerOps),
    ...Object.entries(backup.missions).map(([id, m]) => [{ k: "mission", id, m }]),
    ...dropRecords.map((code) => [{ k: "dropRecord", code }]),
    ...dropPlayers.map((pid) => [{ k: "dropPlayer", pid }]),
    ...dropMissions.map((id) => [{ k: "dropMission", id }]),
  ];
  const squaresLeft = now.squares.filter((k) => !Object.hasOwn(backup.squares, k)).length;
  return { groups, writes: new Set(refsOfOps(groups.flat()).map((r) => r.key)).size,
           counts: { squares: Object.keys(backup.squares).length, records: Object.keys(backup.records).length,
                     players: players.size, dropRecords: dropRecords.length, dropPlayers: dropPlayers.length,
                     missions: Object.keys(backup.missions).length, dropMissions: dropMissions.length,
                     squaresLeft } };
}

// today's import share: the guest share of the daily budget (write-budget.cjs)
const importShare = () => N.FS_DAILY_WRITES - Math.ceil(N.FS_DAILY_WRITES * N.FS_ACCOUNT_RESERVE_PCT / 100);

// the groups in commits of at most batchMax docs
function* chunksOf(groups, batchMax) {
  let chunk = [], docs = 0;
  for (const g of groups) {
    const n = new Set(refsOfOps(g).map((r) => r.key)).size;
    if (chunk.length && docs + n > batchMax) { yield [chunk, docs]; chunk = []; docs = 0; }
    chunk.push(...g); docs += n;
  }
  if (chunk.length) yield [chunk, docs];
}

// the side collections over one Firestore: {collection: {put(key, value)}}
function firestoreSides({ db, documentId }) {
  const { firestoreDirectoryRecord } = require("../server/players/directory-record.cjs");
  const { firestoreBanRecord } = require("../server/players/ban-record.cjs");
  const directory = firestoreDirectoryRecord({ db, documentId });
  const bans = firestoreBanRecord({ db, documentId });
  return { directory: { put: (pid, row) => directory.put(pid, row) },
           bans: { put: (id, ban) => bans.put({ ...ban, id }) } };
}

// the relay's own Firebase wiring: one app, its Firestore, ONE daily budget,
// the store and the side collections over it -> {store, sides, budget}
function openFirestoreTarget({ projectId, credentialsPath }, fs) {
  const { openFirebase, loadFirebaseAdmin } = require("../server/firebase/firebase-app.cjs");
  const { openStore } = require("../relay-store.cjs");
  const { dailyBudget } = require("../server/store/daily-budget.cjs");
  const log = (m) => console.log(m);
  const fb = openFirebase({ projectId, credentialsPath, fs, admin: loadFirebaseAdmin() });
  const budget = dailyBudget({ clock: { now: () => Date.now() }, log });
  return { store: openStore({ db: fb.db, documentId: fb.documentId, budget, log }),
           sides: firestoreSides({ db: fb.db, documentId: fb.documentId }), budget };
}

const describe = (c, writes) => c.squares + " squares, " + c.records + " records, " + c.players + " players, "
  + c.missions + " missions; dropped " + c.dropRecords + " records, " + c.dropPlayers + " players, "
  + c.dropMissions + " missions; " + c.sides + " directory rows and bans; " + writes + " writes"
  + (c.squaresLeft ? "; " + c.squaresLeft + " squares not in the backup stay" : "");

async function importDb({ argv, env, fs = nodeFs, log = (m) => console.log(m),
                          openTarget = (settings) => openFirestoreTarget(settings, fs) }) {
  const opts = parseArgs(argv);
  const backup = readBackup(fs, opts.in);
  const projectId = String(env.PAC_FIREBASE_PROJECT || "");
  if (!projectId) throw new ExitError(EXIT.NO_PROJECT, "import-db: no PAC_FIREBASE_PROJECT");
  const target = openTarget({ projectId, credentialsPath: String(env.PAC_FIREBASE_CREDENTIALS || "") });
  const store = target.store;
  try {
    const plan = planOf(backup, await currentOf(store).catch((e) => {
      throw new ExitError(EXIT.FAIL, "import-db: cannot read Firestore (" + (e.code || e.name) + ")");
    }));
    const writes = plan.writes + sideCount(backup);
    const what = describe({ ...plan.counts, sides: sideCount(backup) }, writes);
    if (writes > importShare()) {
      throw new ExitError(EXIT.BUDGET, "import-db: " + what + ": over today's import share of "
                                       + importShare() + " writes; nothing written");
    }
    if (!opts.confirm) { log("import-db: would write " + what + ". Add --confirm to write it."); return; }
    let done = 0;
    for (const [ops, docs] of chunksOf(plan.groups, N.FS_BATCH_MAX)) {
      await store.commit(ops).catch((e) => {
        throw new ExitError(EXIT.FAIL, "import-db: stopped after " + done + " of " + plan.writes
                                       + " writes (" + (e.code || e.name) + "); run it again");
      });
      done += docs;
    }
    await writeSides(target, backup);
    log("import-db: wrote " + what);
  } finally {
    await store.close().catch(() => {});
  }
}

if (require.main === module) {
  importDb({ argv: process.argv.slice(2), env: process.env }).then(
    () => process.exit(EXIT.OK),
    (e) => {
      // only our own messages are printed; they never hold a secret
      console.error(e instanceof ExitError ? e.message : "import-db: failed (" + (e.code || e.name) + ")");
      process.exit(e instanceof ExitError ? e.code : EXIT.FAIL);
    });
}

module.exports = { importDb, importShare, firestoreSides, EXIT };
