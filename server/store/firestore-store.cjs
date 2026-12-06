// firestore-store.cjs — openFirestoreStore: the store port over Firestore.
// The data lives in memory (the mirror, the shape of store-data.cjs) and the
// port (store-port.cjs) reads and changes only the mirror; Firestore is read
// once, at loadAll, and written behind it:
//   - loadAll reads every doc of the layout (firestore-layout.cjs) page by
//     page (orderBy(documentId()).startAfter(last).limit(pageSize)), checks
//     the result with checkData (a corrupt doc rejects with its reason) and
//     fills the mirror; loadProfiles, loadKits and loadHues wait for the same read;
//     loadMissions reads the missions collection once, on its own;
//   - a put marks its doc dirty; a timer writes the dirty docs at most once
//     per flushMs, in WriteBatches of at most batchMax;
//   - commit(ops) changes the mirror, then writes its docs in one WriteBatch
//     right away (it resolves when Firestore has them);
//   - exportPage reads the mirror (no Firestore read).
// A failed batch (or one the daily WriteBudget refuses) leaves its docs dirty
// for the next flush, with one log line per failure streak; a failed commit
// rejects too (its caller logs it), its docs still dirty. A doc Firestore
// refuses for good (INVALID_ARGUMENT, or refused while building the batch)
// is set aside with one log line naming its path, and the others are written. A doc's content is
// taken from the mirror when its batch is built, and one batch is written at
// a time, so an older copy never lands after a newer one.
/* containers-login Task 9. db and documentId (FieldPath.documentId) come
   from firebase-app.cjs; this file never requires firebase-admin. Nothing
   here runs on the per-tick path: a put only marks a doc. */
"use strict";
const { checkData, emptyData } = require("./store-data.cjs");
const { makeStore } = require("./store-port.cjs");
const { COLS, MISSION_COL, toDoc, dataOf, refsOfOps, PUT_REFS, isAccountRef } = require("./firestore-layout.cjs");

// the mirror's sections loadAll fills; missions are filled by loadMissions
const MIRROR = Object.freeze(["squares", "records", "known", "wallets", "profiles", "kits", "hues"]);

// every doc of the layout, page by page: {col: [[id, docData], ...]}
class DocReader {
  constructor({ db, documentId, pageSize }) {
    this.db = db;
    this.documentId = documentId;
    this.pageSize = pageSize;
  }
  async readAll() {
    const read = {};
    for (const col of COLS) read[col] = await this.readCol(col);
    return read;
  }
  async readCol(col) {
    const rows = [];
    let after = null;
    for (;;) {
      let q = this.db.collection(col).orderBy(this.documentId());
      if (after !== null) q = q.startAfter(after);
      const snap = await q.limit(this.pageSize).get();
      for (const d of snap.docs) rows.push([d.id, d.data()]);
      if (snap.docs.length < this.pageSize) return rows;
      after = snap.docs[snap.docs.length - 1].id;
    }
  }
}

// the dirty docs, the flush timer and the batches, one batch at a time
class DocWriter {
  constructor({ db, data, flushMs, batchMax, budget, clock, log }) {
    this.db = db;
    this.data = data;           // the mirror
    this.flushMs = flushMs;
    this.batchMax = batchMax;
    this.budget = budget;       // WriteBudget
    this.clock = clock;
    this.log = log;
    this.dirty = new Map();     // "col/id" -> ref
    this.timer = null;
    this.stopped = false;
    this.failing = false;       // in a failure streak (its line is logged)
    this.refused = new Set();   // keys set aside (their line is logged)
    this.chain = Promise.resolve();
  }

  mark(refs) {
    for (const r of refs) if (!this.dirty.has(r.key)) this.dirty.set(r.key, r);
    this.schedule();
  }
  schedule() {
    if (this.timer || this.stopped || !this.dirty.size) return;
    this.timer = this.clock.setTimeout(() => this.tick(), this.flushMs);
    if (this.timer && this.timer.unref) this.timer.unref();
  }
  tick() {
    this.timer = null;
    this.flushAll().catch(() => this.schedule());
  }
  stop() {
    this.stopped = true;
    if (this.timer) this.clock.clearTimeout(this.timer);
    this.timer = null;
  }

  // the docs dirty now (later marks wait for the next flush)
  flushAll() {
    return this.queue(() => {
      const refs = [...this.dirty.values()];
      this.dirty.clear();
      return this.writeAll(refs);
    });
  }
  // these docs now, whatever the timer (commit)
  writeNow(refs) {
    const one = new Map(refs.map((r) => [r.key, r]));
    for (const k of one.keys()) this.dirty.delete(k);
    return this.queue(() => this.writeAll([...one.values()]));
  }

  queue(job) {
    const p = this.chain.then(job);
    this.chain = p.catch(() => {});
    return p;
  }
  /* batches of at most batchMax. A transient failure (or the spent budget)
     marks that batch and the rest dirty and stops: the next flush retries.
     A doc Firestore refuses for good (refusedFor) is written alone, and one
     that still fails alone is set aside (one log line, by path), so it never
     holds the other docs back; it is written again when it changes. Rejects
     after the rest is written when a doc was set aside. Final fix I1: the
     account docs go first, so a guest batch the budget refuses never holds
     an account doc back. */
  async writeAll(all) {
    const refs = [...all.filter((r) => this.isAccount(r)), ...all.filter((r) => !this.isAccount(r))];
    const aside = [];
    for (let i = 0; i < refs.length; i += this.batchMax) {
      const batch = refs.slice(i, i + this.batchMax);
      try {
        aside.push(...await this.writeOrSplit(batch));
      } catch (e) {
        this.mark(refs.slice(i + batch.length));
        throw e;
      }
    }
    if (aside.length) throw new Error("store: firestore refused " + aside.join(", ") + "; set aside");
  }
  // one batch, or doc by doc when Firestore refuses it; -> the keys set aside
  async writeOrSplit(batch) {
    try {
      return await this.writeBatch(batch);
    } catch (e) {
      if (!refusedFor(e) || batch.length === 1) return this.failed(batch, e);
    }
    const aside = [];
    for (let j = 0; j < batch.length; j++) {
      try {
        aside.push(...await this.writeBatch([batch[j]]));
      } catch (e) {
        if (!refusedFor(e)) return this.failed(batch.slice(j), e);
        aside.push(this.setAside(batch[j], e));
      }
    }
    return aside;
  }
  // a batch that failed: a lone refused doc is set aside, else all dirty
  failed(batch, e) {
    if (refusedFor(e)) return [this.setAside(batch[0], e)];
    this.mark(batch);
    if (!e.budget && !this.failing) this.log("store: firestore write failed, retrying at the next flush: " + e.message);
    if (!e.budget) this.failing = true;
    throw e;
  }
  // the log line names the doc and the error code, never its content
  setAside(r, e) {
    if (!this.refused.has(r.key)) this.log("store: firestore refused " + r.key + " (" + codeOf(e) + "); set aside until it changes");
    this.refused.add(r.key);
    return r.key;
  }
  isAccount(r) { return isAccountRef(this.data, r); }
  // -> [] (written) or the keys of the docs Firestore refused while building
  // it. A batch with an account doc is booked as "account", else "guest";
  // M4: a commit that fails gives its writes back
  async writeBatch(refs) {
    const kind = refs.some((r) => this.isAccount(r)) ? "account" : "guest";
    if (!this.budget.take(refs.length, kind)) throw Object.assign(new Error("store: daily write budget spent"), { budget: true });
    const b = this.db.batch(), aside = [], put = [];
    for (const r of refs) {
      try {
        const doc = toDoc(this.data, r), at = this.db.collection(r.col).doc(r.id);
        if (doc === null) b.delete(at); else b.set(at, doc);
        put.push(r);
      } catch (e) {
        aside.push(this.setAside(r, Object.assign(e, { code: e.code === undefined ? "client" : e.code })));
      }
    }
    if (put.length) await b.commit().catch((e) => { this.budget.refund(refs.length); throw e; });
    this.failing = false;
    for (const r of put) this.refused.delete(r.key);
    return aside;
  }
}

/* Firestore's refusal of the data itself (gRPC INVALID_ARGUMENT, 3: a doc
   over 1 MiB, too deep, a reserved field name); every other error (no
   connection, a deadline, credentials) is transient: the batch is retried */
const INVALID_ARGUMENT = 3;
const codeOf = (e) => typeof e.code === "number" || typeof e.code === "string" ? e.code
  : (/^(\d+) /.exec(String(e && e.message)) || [])[1];
const refusedFor = (e) => Number(codeOf(e)) === INVALID_ARGUMENT;

// the read docs into the mirror's own tables (the port holds them), or a
// rejection with checkData's reason (the mirror stays as it was)
function fill(data, read, sections = MIRROR) {
  const fresh = dataOf(read);
  const why = checkData(fresh);
  if (why !== null) throw new Error("store: firestore: " + why + "; refused");
  for (const k of sections) {
    for (const key of Object.keys(data[k])) delete data[k][key];
    Object.assign(data[k], fresh[k]);
  }
}

function openFirestoreStore({ db, documentId, flushMs, ledgerKeep, historyKeep, achievementsKeep, exportMax,
                              clock, pageSize, batchMax, budget, log }) {
  const data = emptyData();
  const reader = new DocReader({ db, documentId, pageSize });
  const writer = new DocWriter({ db, data, flushMs, batchMax, budget, clock, log });
  const base = makeStore(data, { ledgerKeep, historyKeep, achievementsKeep, exportMax, broken: null,
                                 onChange: () => {}, persist: () => writer.flushAll(),
                                 stop: () => writer.stop() });
  // one read for loadAll and loadProfiles; a failed read is tried again
  let loading = null;
  const load = () => loading || (loading = reader.readAll().then((read) => fill(data, read))
    .catch((e) => { loading = null; throw e; }));
  // economy Task 8: the missions collection, read once, on its own (the
  // relay calls loadMissions at start, before any mission op)
  let loadingMissions = null;
  const loadMissions = () => loadingMissions || (loadingMissions = reader.readCol(MISSION_COL)
    .then((rows) => fill(data, { [MISSION_COL]: rows }, [MISSION_COL]))
    .catch((e) => { loadingMissions = null; throw e; }));
  // a put, then its docs marked dirty (a refused put marks nothing)
  const marked = (name) => async (...a) => {
    const v = await base[name](...a);
    writer.mark(PUT_REFS[name](...a));
    return v;
  };
  return {
    ...base,
    ...Object.fromEntries(Object.keys(PUT_REFS).map((name) => [name, marked(name)])),
    loadAll: async () => { await load(); return base.loadAll(); },
    loadProfiles: async () => { await load(); return base.loadProfiles(); },
    loadKits: async () => { await load(); return base.loadKits(); },
    loadHues: async () => { await load(); return base.loadHues(); },
    loadMissions: async () => { await loadMissions(); return base.loadMissions(); },
    commit: async (ops) => {
      await base.commit(ops);
      return writer.writeNow(refsOfOps(ops));
    },
  };
}

module.exports = { openFirestoreStore };
