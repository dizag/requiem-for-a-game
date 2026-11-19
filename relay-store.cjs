// relay-store.cjs — world-map Task 4: the storage controller. One port with
// async methods (a future database is async), keyed by player id (today the
// tab's CID), and two adapters behind it:
//   - memory (no path; the relay without PAC_DATA): never touches the disk;
//   - JSON file (path = PAC_DATA): loads once at open, puts only mark it
//     dirty, a timer writes at most once per flushMs (.tmp, fsync, rename).
// Only this file knows the storage is JSON. It holds the points wallets too
// (rulings R12): getWallet / addPoints / getLedger are the only way to a balance.
//
// File format (v 1):
//   {v: 1, squares: {"x,y": sq}, records: {code: rec},
//    known: {pid: ["x,y", ...]}, wallets: {pid: {points, ledger: [entry, ...]}}}
// A square carries its fee slot (null = the config default). A ledger entry
// is {delta, why, ref, at}.
"use strict";
const nodeFs = require("node:fs");
const { DEFAULTS } = require("./src/config/numbers.js");

const VERSION = 1;
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const copy = (v) => structuredClone(v);
const cellKey = (sq) => sq.x + "," + sq.y;
const fail = (why) => Promise.reject(new Error("store: " + why));

const emptyData = () => ({ v: VERSION, squares: {}, records: {}, known: {}, wallets: {} });

// Each check: data -> why|null; the first why wins (a file we cannot read
// exactly is refused, never repaired or overwritten).
const DATA_CHECKS = [
  (d) => isObj(d) ? null : "not an object",
  (d) => d.v === VERSION ? null : "version " + JSON.stringify(d.v) + " is not " + VERSION,
  (d) => ["squares", "records", "known", "wallets"].find((k) => !isObj(d[k])) === undefined
    ? null : "a section is missing or not an object",
  (d) => Object.values(d.known).every((l) => Array.isArray(l) && l.every((c) => typeof c === "string"))
    ? null : "known lists must hold strings",
  (d) => Object.values(d.wallets).every((w) => isObj(w) && Number.isInteger(w.points) && w.points >= 0
                                               && Array.isArray(w.ledger))
    ? null : "a wallet is malformed",
];

function checkData(d) {
  for (const check of DATA_CHECKS) {
    const why = check(d);
    if (why !== null) return why;
  }
  return null;
}

// The port over one in-memory data object. onChange() is called after every
// put (the file adapter marks itself dirty there); persist() is the adapter's
// flush; broken = an Error every method rejects with (a refused file).
function makeStore(data, { ledgerKeep, onChange, persist, stop, broken }) {
  const guard = (fn) => (...a) => broken ? Promise.reject(broken) : fn(...a);
  const changed = (v) => { onChange(); return Promise.resolve(v); };

  const wallet = (pid) => data.wallets[pid] || (data.wallets[pid] = { points: 0, ledger: [] });

  return {
    loadAll: guard(async () => ({
      squares: Object.values(data.squares).map(copy),
      records: Object.values(data.records).map(copy),
      known: copy(data.known),
    })),
    putSquare: guard((sq) => {
      if (!isObj(sq) || !Number.isInteger(sq.x) || !Number.isInteger(sq.y))
        return fail("a square needs integer x and y");
      data.squares[cellKey(sq)] = { ...copy(sq), fee: sq.fee === undefined ? null : sq.fee };
      return changed();
    }),
    putRecord: guard((rec) => {
      if (!isObj(rec) || typeof rec.code !== "string") return fail("a record needs a string code");
      data.records[rec.code] = copy(rec);
      return changed();
    }),
    dropRecord: guard((code) => {
      if (!Object.prototype.hasOwnProperty.call(data.records, code)) return Promise.resolve();
      delete data.records[code];
      return changed();
    }),
    getKnown: guard(async (pid) => copy(data.known[pid] || [])),
    putKnown: guard((pid, cells) => {
      if (!Array.isArray(cells) || !cells.every((c) => typeof c === "string"))
        return fail("known cells must be \"x,y\" strings");
      data.known[pid] = cells.slice();
      return changed();
    }),
    getWallet: guard(async (pid) => ({ points: data.wallets[pid] ? data.wallets[pid].points : 0 })),
    // R12: refuses a delta that would take the balance below 0; keeps the
    // last ledgerKeep entries per pid.
    addPoints: guard((pid, delta, why, ref) => {
      if (!Number.isInteger(delta)) return fail("delta must be an integer");
      const have = data.wallets[pid] ? data.wallets[pid].points : 0;
      if (have + delta < 0) return fail("not enough points (" + have + ", delta " + delta + ")");
      const w = wallet(pid);
      w.points = have + delta;
      w.ledger.push({ delta, why, ref: ref === undefined ? null : ref, at: Date.now() });
      if (w.ledger.length > ledgerKeep) w.ledger.splice(0, w.ledger.length - ledgerKeep);
      return changed(w.points);
    }),
    getLedger: guard(async (pid) => copy(data.wallets[pid] ? data.wallets[pid].ledger : [])),
    flush: guard(() => persist()),
    close: () => { stop(); return broken ? Promise.resolve() : persist(); },
  };
}

function memoryStore(ledgerKeep) {
  const none = () => {};
  return makeStore(emptyData(), {
    ledgerKeep, onChange: none, persist: () => Promise.resolve(), stop: none, broken: null,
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
  return why === null ? [d, null]
    : [null, new Error("store: " + path + ": " + why + "; refused, left untouched")];
}

// write <path>.tmp, fsync, then rename over <path>
async function writeFile(fs, path, data) {
  const tmp = path + ".tmp";
  const h = await fs.promises.open(tmp, "w");
  try {
    await h.writeFile(JSON.stringify(data));
    await h.sync();
  } finally {
    await h.close();
  }
  await fs.promises.rename(tmp, path);
}

function fileStore(path, flushMs, ledgerKeep, fs) {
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
    ledgerKeep, broken,
    onChange: () => { dirty = true; schedule(); },
    persist,
    stop: () => { stopped = true; if (timer) clearTimeout(timer); timer = null; },
  });
}

// path = the data file (PAC_DATA); none = the memory adapter. fs is
// injectable for the tests; the memory adapter never touches it.
function openStore({ path, flushMs = DEFAULTS.WORLD_FLUSH_MS, ledgerKeep = DEFAULTS.WALLET_LEDGER_KEEP,
                     fs = nodeFs } = {}) {
  return path ? fileStore(path, flushMs, ledgerKeep, fs) : memoryStore(ledgerKeep);
}

module.exports = { openStore };
