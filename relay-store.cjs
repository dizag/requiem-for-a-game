// relay-store.cjs — world-map Task 4: the storage controller. One port with
// async methods (a future database is async), keyed by player id (today the
// tab's CID), and three adapters behind it:
//   - memory (no path; the relay without PAC_DATA): never touches the disk;
//   - JSON file (path = PAC_DATA): loads once at open, puts only mark it
//     dirty, a timer writes at most once per flushMs (.tmp, fsync, rename);
//   - Firestore (db given; containers-login Task 9): the same, by doc, in
//     server/store/firestore-store.cjs.
// Only this file knows the file storage is JSON. It holds the points wallets too
// (rulings R12): getWallet / addPoints / getLedger are the only way to a balance.
// The port itself is server/store/store-port.cjs; the data shape and its
// checks are server/store/store-data.cjs (containers-login Task 1).
//
// File format (v 1):
//   {v: 1, squares: {"x,y": sq}, records: {code: rec},
//    known: {pid: ["x,y", ...]}, wallets: {pid: {points, ledger: [entry, ...]}},
//    profiles?: {pid: Profile}, kits?: {pid: {bombs, rescue}}, hues?: {pid: {x, y}}, missions?: {id: m}}
// A square carries its fee slot (null = the config default). A ledger entry
// is {delta, why, ref, at}. profiles is optional: absent = none, and it is
// written only when there is at least one (a file without profiles is
// byte-for-byte what it was before them); kits and missions alike (economy T8).
"use strict";
const nodeFs = require("node:fs");
const { DEFAULTS } = require("./src/config/numbers.js");
const RelayNumbers = require("./src/config/relay-numbers.cjs");
const { VERSION, OPTIONAL, checkData, table, emptyData } = require("./server/store/store-data.cjs");
const { makeStore } = require("./server/store/store-port.cjs");
const { openFirestoreStore } = require("./server/store/firestore-store.cjs");
const { WriteBudget } = require("./server/store/write-budget.cjs");

const realClock = { now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms),
                    clearTimeout: (t) => clearTimeout(t) };

// file data -> the in-memory shape (fresh null-prototype tables; wallets rebuilt)
const fromFile = (d) => ({
  v: VERSION,
  squares: table(Object.entries(d.squares)),
  records: table(Object.entries(d.records)),
  known: table(Object.entries(d.known)),
  wallets: table(Object.entries(d.wallets).map(([k, w]) => [k, { points: w.points, ledger: w.ledger }])),
  profiles: table(Object.entries(d.profiles || {})),
  kits: table(Object.entries(d.kits || {})),
  hues: table(Object.entries(d.hues || {})),
  missions: table(Object.entries(d.missions || {})),
});
// the in-memory shape -> what the file holds (an optional section only
// when it is not empty)
const toFile = (data) => {
  const out = { ...data };
  for (const k of OPTIONAL) if (!Object.keys(data[k]).length) delete out[k];
  return out;
};

function memoryStore(keeps) {
  const none = () => {};
  return makeStore(emptyData(), {
    ...keeps, onChange: none, persist: () => Promise.resolve(), stop: none, broken: null,
  });
}

// [data, broken]: the file's data (empty when the file does not exist yet),
// or broken = an Error naming the path; the file itself is left as it is.
function readFile(fs, path) {
  let text;
  try {
    text = fs.readFileSync(path, "utf8");
  } catch (e) {
    if (e && e.code === "ENOENT") return [emptyData(), null];
    return [null, new Error("store: cannot read " + path + ": " + e.message)];
  }
  let d;
  try {
    d = JSON.parse(text);
  } catch (e) {
    return [null, new Error("store: " + path + " is not valid JSON (" + e.message + "); refused, left untouched")];
  }
  const why = checkData(d);
  return why === null ? [fromFile(d), null]
    : [null, new Error("store: " + path + ": " + why + "; refused, left untouched")];
}

// write <path>.tmp, fsync, then rename over <path>
async function writeFile(fs, path, data) {
  const tmp = path + ".tmp";
  const h = await fs.promises.open(tmp, "w");
  try {
    await h.writeFile(JSON.stringify(toFile(data)));
    await h.sync();
  } finally {
    await h.close();
  }
  await fs.promises.rename(tmp, path);
}

function fileStore(path, flushMs, keeps, fs) {
  const [data, broken] = readFile(fs, path);
  let dirty = false, timer = null, writing = null, stopped = false;

  // one write at a time; a put during a write leaves it dirty for the next one
  const persist = async () => {
    while (writing) await writing.catch(() => {});
    if (!dirty) return;
    dirty = false;
    writing = writeFile(fs, path, data);
    try {
      await writing;
    } catch (e) {
      dirty = true;   // the old file is intact; the next flush tries again
      throw e;
    } finally {
      writing = null;
    }
  };

  // a write still in flight waits for the next tick; a failed one stays
  // dirty and is tried again a tick later (flush()/close() report the error)
  const tick = () => {
    timer = null;
    if (writing) return schedule();
    persist().catch(() => schedule());
  };
  function schedule() {
    if (timer || stopped) return;
    timer = setTimeout(tick, flushMs);
    if (timer.unref) timer.unref();
  }

  return makeStore(data || emptyData(), {
    ...keeps, broken,
    onChange: () => { dirty = true; schedule(); },
    persist,
    stop: () => { stopped = true; if (timer) clearTimeout(timer); timer = null; },
  });
}

// containers-login Task 9: Firestore (server/store/firestore-store.cjs) with
// its daily WriteBudget; the FS_* numbers are the config's
function firestoreStore({ db, documentId, flushMs, keeps, clock, log }) {
  const budget = new WriteBudget({ max: RelayNumbers.FS_DAILY_WRITES, warnPct: RelayNumbers.FS_WARN_PCT,
                                   reservePct: RelayNumbers.FS_ACCOUNT_RESERVE_PCT, clock, log });
  return openFirestoreStore({ db, documentId, flushMs, ...keeps, clock, log, budget,
                              pageSize: RelayNumbers.FS_PAGE, batchMax: RelayNumbers.FS_BATCH_MAX });
}

// db = a Firestore (with documentId = FieldPath.documentId) wins; else path =
// the data file (PAC_DATA); none = the memory adapter. fs and clock are
// injectable for the tests; the memory adapter never touches them. The keeps
// (ledger, profile history, achievements) and the export page cap default to
// the config.
function openStore({ path, db, documentId, flushMs = DEFAULTS.WORLD_FLUSH_MS,
                     ledgerKeep = DEFAULTS.WALLET_LEDGER_KEEP,
                     historyKeep = RelayNumbers.HISTORY_KEEP, achievementsKeep = RelayNumbers.ACHIEVEMENTS_KEEP,
                     exportMax = RelayNumbers.EXPORT_PAGE_MAX, fs = nodeFs, clock = realClock,
                     log = (m) => console.log(m) } = {}) {
  const keeps = { ledgerKeep, historyKeep, achievementsKeep, exportMax };
  if (db) return firestoreStore({ db, documentId, flushMs, keeps, clock, log });
  return path ? fileStore(path, flushMs, keeps, fs) : memoryStore(keeps);
}

module.exports = { openStore };
