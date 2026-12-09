// clan-record.cjs — where the clans' one record {state, ids, delivered} is
// kept: Firestore doc clans/main (each field as JSON text, so nested arrays
// are fine), a file next to PAC_DATA, or memory. Each adapter is
// { kind, read() -> record | null, write(record) }; read rejects on data it
// cannot understand (the caller then keeps the clans closed).
"use strict";

const copy = (v) => structuredClone(v);
const FIELDS = ["state", "ids", "delivered"];

function memoryClanRecord() {
  let kept = null;
  return {
    kind: "memory",
    read: async () => (kept ? copy(kept) : null),
    write: async (rec) => { kept = copy(rec); },
  };
}

// the file is replaced whole: written to a temp file, then renamed over
function fileClanRecord({ path, fs }) {
  return {
    kind: "file",
    path,
    async read() {
      let text;
      try { text = await fs.promises.readFile(path, "utf8"); }
      catch (e) { if (e.code === "ENOENT") return null; throw e; }
      return JSON.parse(text);
    },
    async write(rec) {
      const tmp = path + ".tmp";
      await fs.promises.writeFile(tmp, JSON.stringify(rec));
      await fs.promises.rename(tmp, path);
    },
  };
}

function firestoreClanRecord({ db, col = "clans", doc = "main" }) {
  const ref = () => db.collection(col).doc(doc);
  return {
    kind: "firestore",
    async read() {
      const snap = await ref().get();
      if (!snap.exists) return null;
      const d = snap.data();
      return Object.fromEntries(FIELDS.map((k) => [k, d[k] == null ? null : JSON.parse(d[k])]));
    },
    write: (rec) => ref().set(Object.fromEntries(FIELDS.map((k) => [k, JSON.stringify(rec[k] ?? null)]))),
  };
}

// the same choice as the world's store: Firestore, else PAC_DATA, else memory
const PICK = [
  [({ db }) => !!db, ({ db }) => firestoreClanRecord({ db })],
  [({ dataPath }) => !!dataPath, ({ dataPath, fs }) => fileClanRecord({ path: dataPath + ".clans.json", fs })],
  [() => true, () => memoryClanRecord()],
];
const pickClanRecord = (o) => PICK.find(([when]) => when(o))[1](o);

module.exports = { memoryClanRecord, fileClanRecord, firestoreClanRecord, pickClanRecord };
