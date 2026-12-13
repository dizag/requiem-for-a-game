// store-port.cjs — the storage port over one in-memory data object (the
// shape in store-data.cjs). Every adapter builds its store with makeStore and
// hooks its own persistence in: onChange() after every change (the file
// adapter marks itself dirty there), persist() = the adapter's flush, stop()
// on close, broken = an Error every method rejects with (a refused file).
//
// containers-login Task 1: player profiles (loadProfiles / getProfile /
// putProfile), an all-or-nothing commit(ops) and a paged exportPage.
// Economy Task 8: kits and missions (ops kit / mission / dropMission; read
// with loadKits / loadMissions).
"use strict";
const { SECTIONS, OPTIONAL, checkOp, table, isPid, isCells, isSquare, isRecord,
        isProfile } = require("./store-data.cjs");

const copy = (v) => structuredClone(v);
const cellKey = (sq) => sq.x + "," + sq.y;
const fail = (why) => Promise.reject(new Error("store: " + why));
const has = (t, k) => Object.prototype.hasOwnProperty.call(t, k);
const EXPORTABLE = Object.freeze([...SECTIONS, ...OPTIONAL]);

// a null-prototype table as an ordinary object for a caller; defineProperty
// keeps a "__proto__" key an own data property
const plain = (t) => {
  const o = {};
  for (const k of Object.keys(t)) Object.defineProperty(o, k, { value: copy(t[k]), enumerable: true,
                                                                writable: true, configurable: true });
  return o;
};

// The writes on the tables, each taking values the caller already copied.
// They never check and never call onChange: the port does both.
function tableWrites(data, { ledgerKeep, historyKeep, achievementsKeep }) {
  const balance = (pid) => has(data.wallets, pid) ? data.wallets[pid].points : 0;
  const w = {
    balance,
    square: (sq) => { data.squares[cellKey(sq)] = { ...sq, fee: sq.fee === undefined ? null : sq.fee }; },
    record: (rec) => { data.records[rec.code] = rec; },
    dropRecord: (code) => { delete data.records[code]; },
    dropSquare: (x, y) => { delete data.squares[x + "," + y]; },
    known: (pid, cells) => { data.known[pid] = cells.slice(); },
    // the caller has checked that the balance stays >= 0
    points: (pid, delta, why, ref) => {
      const wal = has(data.wallets, pid) ? data.wallets[pid] : (data.wallets[pid] = { points: 0, ledger: [] });
      wal.points += delta;
      wal.ledger.push({ delta, why, ref: ref === undefined ? null : ref, at: Date.now() });
      if (wal.ledger.length > ledgerKeep) wal.ledger.splice(0, wal.ledger.length - ledgerKeep);
      return wal.points;
    },
    dropPlayer: (pid) => {
      delete data.known[pid]; delete data.wallets[pid]; delete data.profiles[pid]; delete data.kits[pid];
      delete data.hues[pid];
    },
    // final fix I4: a restored wallet, its newest ledgerKeep entries
    wallet: (pid, wal) => { data.wallets[pid] = { points: wal.points, ledger: wal.ledger.slice(-ledgerKeep) }; },
    // the newest HISTORY_KEEP / ACHIEVEMENTS_KEEP entries are kept
    profile: (pid, p) => {
      data.profiles[pid] = { ...p, history: p.history.slice(-historyKeep),
                             achievements: p.achievements.slice(-achievementsKeep) };
    },
    // economy Task 8: a paid kit set exactly (artifacts T10: {pack, hp,
    // rescue}, each slot copied); a mission kept whole
    kit: (pid, kit) => {
      data.kits[pid] = { pack: kit.pack.map((s) => ({ ...s })), hp: kit.hp, rescue: kit.rescue };
    },
    hue: (pid, sq) => { data.hues[pid] = { x: sq.x, y: sq.y }; },
    mission: (id, m) => { data.missions[id] = m; },
    dropMission: (id) => { delete data.missions[id]; },
  };
  // commit's op kind -> its write
  w.APPLY = {
    square: (op) => w.square(op.sq),
    record: (op) => w.record(op.rec),
    dropRecord: (op) => w.dropRecord(op.code),
    dropSquare: (op) => w.dropSquare(op.x, op.y),
    known: (op) => w.known(op.pid, op.cells),
    points: (op) => w.points(op.pid, op.delta, op.why, op.ref),
    dropPlayer: (op) => w.dropPlayer(op.pid),
    wallet: (op) => w.wallet(op.pid, op.w),
    profile: (op) => w.profile(op.pid, op.p),
    kit: (op) => w.kit(op.pid, op.kit),
    hue: (op) => w.hue(op.pid, op.sq),
    mission: (op) => w.mission(op.id, op.m),
    dropMission: (op) => w.dropMission(op.id),
  };
  return w;
}

// commit's first pass: every op checked and copied, and the balances it
// would leave simulated in order; [ops, null] or [null, why]. Nothing applied.
function stageOps(ops, balance) {
  const bal = new Map();
  const staged = [];
  for (let i = 0; i < ops.length; i++) {
    const bad = (why) => [null, "bad op " + i + " (" + why + ")"];
    const why = checkOp(ops[i]);
    if (why !== null) return bad(why);
    let op;
    try { op = copy(ops[i]); } catch (e) { return bad(e.message); }
    if (op.k === "dropPlayer") bal.set(op.pid, 0);
    if (op.k === "wallet") bal.set(op.pid, op.w.points);
    if (op.k === "points") {
      const have = bal.has(op.pid) ? bal.get(op.pid) : balance(op.pid);
      if (have + op.delta < 0) return bad("not enough points (" + have + ", delta " + op.delta + ")");
      bal.set(op.pid, have + op.delta);
    }
    staged.push(op);
  }
  return [staged, null];
}

// one sorted page of a section: keys after `after`, at most n of them
function page(t, after, n) {
  const keys = Object.keys(t).sort().filter((k) => after === null || k > after);
  const items = keys.slice(0, n).map((k) => [k, copy(t[k])]);
  return { items, next: keys.length > n ? items[items.length - 1][0] : null };
}

function makeStore(data, { ledgerKeep, historyKeep, achievementsKeep, exportMax, onChange, persist, stop, broken }) {
  // async: every method returns a Promise, and any throw (a bad argument, a
  // value structuredClone cannot copy) becomes a rejection
  const guard = (fn) => async (...a) => {
    if (broken) throw broken;
    return fn(...a);
  };
  const pidOk = (fn) => (pid, ...a) =>
    isPid(pid) ? fn(pid, ...a) : fail("a player id must be a non-empty string");
  const changed = (v) => { onChange(); return Promise.resolve(v); };
  const w = tableWrites(data, { ledgerKeep, historyKeep, achievementsKeep });

  return {
    loadAll: guard(async () => ({
      squares: Object.values(data.squares).map(copy),
      records: Object.values(data.records).map(copy),
      known: plain(data.known),
      // world-map Task 9: {pid: points} — the relay holds the balances in
      // memory from here (relay-wallet.cjs) and moves them by addPoints
      wallets: plain(table(Object.keys(data.wallets).map((k) => [k, data.wallets[k].points]))),
    })),
    putSquare: guard((sq) => {
      if (!isSquare(sq)) return fail("a square needs integer x and y");
      w.square(copy(sq));
      return changed();
    }),
    putRecord: guard((rec) => {
      if (!isRecord(rec)) return fail("a record needs a string code");
      w.record(copy(rec));
      return changed();
    }),
    dropRecord: guard((code) => {
      if (!has(data.records, code)) return Promise.resolve();
      w.dropRecord(code);
      return changed();
    }),
    getKnown: guard(pidOk(async (pid) => copy(data.known[pid] || []))),
    putKnown: guard(pidOk((pid, cells) => {
      if (!isCells(cells)) return fail("known cells must be \"x,y\" strings");
      w.known(pid, cells);
      return changed();
    })),
    getWallet: guard(pidOk(async (pid) => ({ points: w.balance(pid) }))),
    // R12: refuses a delta that would take the balance below 0; keeps the
    // last ledgerKeep entries per pid.
    addPoints: guard(pidOk((pid, delta, why, ref) => {
      if (!Number.isInteger(delta)) return fail("delta must be an integer");
      const have = w.balance(pid);
      if (have + delta < 0) return fail("not enough points (" + have + ", delta " + delta + ")");
      return changed(w.points(pid, delta, why, ref));
    })),
    getLedger: guard(pidOk(async (pid) => copy(has(data.wallets, pid) ? data.wallets[pid].ledger : []))),
    loadProfiles: guard(async () => plain(data.profiles)),
    getProfile: guard(pidOk(async (pid) => has(data.profiles, pid) ? copy(data.profiles[pid]) : null)),
    // economy Task 8 (coordinator ruling: beside loadAll, like profiles):
    // {pid: {bombs, rescue}} and {id: m}; written only by commit
    loadKits: guard(async () => plain(data.kits)),
    loadHues: guard(async () => plain(data.hues)),
    loadMissions: guard(async () => plain(data.missions)),
    putProfile: guard(pidOk((pid, p) => {
      if (!isProfile(p)) return fail("a profile is malformed");
      w.profile(pid, copy(p));
      return changed();
    })),
    // all or nothing: every op is checked first (shape, balance); one bad op
    // rejects "bad op <i>" and changes nothing; then one onChange()
    commit: guard((ops) => {
      if (!Array.isArray(ops)) return fail("commit needs an array of ops");
      const [staged, why] = stageOps(ops, w.balance);
      if (why !== null) return fail(why);
      for (const op of staged) w.APPLY[op.k](op);
      return staged.length ? changed() : Promise.resolve();
    }),
    // {items: [[key, value]], next}: keys in sorted order after `after`
    // (null = from the start), at most min(limit, exportMax) of them
    exportPage: guard((section, after = null, limit = exportMax) => {
      if (!EXPORTABLE.includes(section)) return fail("unknown section " + JSON.stringify(section));
      if (after !== null && typeof after !== "string") return fail("after must be a key or null");
      if (!Number.isInteger(limit) || limit < 1) return fail("limit must be a positive integer");
      return Promise.resolve(page(data[section], after, Math.min(limit, exportMax)));
    }),
    flush: guard(() => persist()),
    close: async () => { stop(); if (!broken) await persist(); },
  };
}

module.exports = { makeStore };
