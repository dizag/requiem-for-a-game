// visit-record.cjs — where the visits are kept: Firestore collection
// "visits" (doc id = visitId), the file <PAC_DATA>.visits.jsonl (appended;
// page/since scan it, for local use only), or memory. Each adapter is
//   { kind, append(visit), page(pid, before, n) -> {items, next},
//     since(endMs, after, n) -> {items, next} }
// with items = [{id, ...visit}] (see visit-scan.cjs for the order and the
// cursors). Appending a visit id again replaces it (one visit, one doc).
// visit = {pid, kind, nick, ip, country, city, start, end, ms} (+ tab, kept
// only as the tag in its id). Firestore queries need no composite index:
// page is an ascending documentId range (newest first, the id inverts the start), since orders by the single field end and then
// documentId.
/* players-admin Task 4 (rulings F5, F7). The caller books writes. */
"use strict";
const { visitId, storedVisit, sinceCursor, parseCursor } = require("./visit-keys.cjs");
const { pageOf, sinceOf, pidRange } = require("./visit-scan.cjs");

const COL = "visits";
const stored = (v) => ({ id: visitId(v), ...storedVisit(v) });

function memoryVisitRecord() {
  const visits = new Map();
  const list = () => [...visits.values()].map((v) => structuredClone(v));
  return {
    kind: "memory",
    append: async (v) => { const s = stored(v); visits.set(s.id, s); },
    page: async (pid, before, n) => pageOf(list(), pid, before, n),
    since: async (endMs, after, n) => sinceOf(list(), endMs, after, n),
  };
}

// a torn last line (a crash mid-append) is skipped; the newest line of an id wins
function fileVisitRecord({ path, fs }) {
  const list = async () => {
    let text;
    try { text = await fs.promises.readFile(path, "utf8"); }
    catch (e) { if (e.code === "ENOENT") return []; throw e; }
    const byId = new Map();
    for (const line of text.split("\n")) {
      if (!line) continue;
      try { const v = JSON.parse(line); byId.set(v.id, v); } catch { /* torn line */ }
    }
    return [...byId.values()];
  };
  return {
    kind: "file",
    path,
    append: (v) => fs.promises.appendFile(path, JSON.stringify(stored(v)) + "\n"),
    page: async (pid, before, n) => pageOf(await list(), pid, before, n),
    since: async (endMs, after, n) => sinceOf(await list(), endMs, after, n),
  };
}

function firestoreVisitRecord({ db, documentId }) {
  const col = () => db.collection(COL);
  const itemsOf = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return {
    kind: "firestore",
    append: (v) => col().doc(visitId(v)).set(storedVisit(v)),
    async page(pid, before, n) {
      const [lo, hi] = pidRange(pid);
      let q = col().where(documentId(), ">=", lo).where(documentId(), "<=", hi).orderBy(documentId());
      if (before != null) q = q.startAfter(before);
      const items = itemsOf(await q.limit(n).get());
      return { items, next: items.length === n && n > 0 ? items[items.length - 1].id : null };
    },
    async since(endMs, after, n) {
      let q = col().where("end", ">", endMs).orderBy("end").orderBy(documentId());
      const c = parseCursor(after);
      if (c !== null) q = q.startAfter(c.end, c.id);
      const items = itemsOf(await q.limit(n).get());
      const last = items[items.length - 1];
      return { items, next: items.length === n && n > 0 ? sinceCursor(last.end, last.id) : null };
    },
  };
}

// the same choice as the world's store: Firestore, else PAC_DATA, else memory
const PICK = [
  [({ db }) => !!db, (o) => firestoreVisitRecord(o)],
  [({ dataPath }) => !!dataPath, ({ dataPath, fs }) => fileVisitRecord({ path: dataPath + ".visits.jsonl", fs })],
  [() => true, () => memoryVisitRecord()],
];
const pickVisitRecord = (o) => PICK.find(([when]) => when(o))[1](o);

module.exports = { memoryVisitRecord, fileVisitRecord, firestoreVisitRecord, pickVisitRecord };
