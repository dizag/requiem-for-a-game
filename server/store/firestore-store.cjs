// firestore-store.cjs — openFirestoreStore: the store port over Firestore.
// The data lives in memory (the mirror, the shape of store-data.cjs) and the
// port (store-port.cjs) reads and changes only the mirror; Firestore is read
// once, at loadAll, and written behind it:
//   - loadAll reads every doc of the layout (firestore-layout.cjs) page by
//     page (orderBy(documentId()).startAfter(last).limit(pageSize)), checks
//     the result with checkData (a corrupt doc rejects with its reason) and
//     fills the mirror; loadProfiles waits for the same read;
//   - a put marks its doc dirty; a timer writes the dirty docs at most once
//     per flushMs, in WriteBatches of at most batchMax;
//   - commit(ops) changes the mirror, then writes its docs in one WriteBatch
//     right away (it resolves when Firestore has them);
//   - exportPage reads the mirror (no Firestore read).
// A failed batch (or one the daily WriteBudget refuses) leaves its docs dirty
// for the next flush, with one log line per failure streak; a failed commit
// rejects too (its caller logs it), its docs still dirty. A doc's content is
// taken from the mirror when its batch is built, and one batch is written at
// a time, so an older copy never lands after a newer one.
/* containers-login Task 9. db and documentId (FieldPath.documentId) come
   from firebase-app.cjs; this file never requires firebase-admin. Nothing
   here runs on the per-tick path: a put only marks a doc. */
"use strict";
const { checkData, emptyData } = require("./store-data.cjs");
const { makeStore } = require("./store-port.cjs");
const { COLS, toDoc, dataOf, refsOfOps, PUT_REFS } = require("./firestore-layout.cjs");

const MIRROR = Object.freeze(["squares", "records", "known", "wallets", "profiles"]);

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
  // batches of at most batchMax; a failed one marks itself and the rest dirty
  async writeAll(refs) {
    for (let i = 0; i < refs.length; i += this.batchMax) {
      try {
        await this.writeBatch(refs.slice(i, i + this.batchMax));
      } catch (e) {
        this.mark(refs.slice(i));
        throw e;
      }
    }
  }
  async writeBatch(refs) {
    if (!this.budget.take(refs.length)) throw new Error("store: daily write budget spent");
    try {
      const b = this.db.batch();
      for (const r of refs) {
        const doc = toDoc(this.data, r), at = this.db.collection(r.col).doc(r.id);
        if (doc === null) b.delete(at); else b.set(at, doc);
      }
      await b.commit();
      this.failing = false;
    } catch (e) {
      if (!this.failing) this.log("store: firestore write failed, retrying at the next flush: " + e.message);
      this.failing = true;
      throw e;
    }
  }
}

// the read docs into the mirror's own tables (the port holds them), or a
// rejection with checkData's reason (the mirror stays as it was)
function fill(data, read) {
  const fresh = dataOf(read);
  const why = checkData(fresh);
  if (why !== null) throw new Error("store: firestore: " + why + "; refused");
  for (const k of MIRROR) {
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
    commit: async (ops) => {
      await base.commit(ops);
      return writer.writeNow(refsOfOps(ops));
    },
  };
}

module.exports = { openFirestoreStore };
