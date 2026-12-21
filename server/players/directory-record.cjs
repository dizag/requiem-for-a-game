// directory-record.cjs — where the player directory (pid -> row) is kept:
// Firestore collection "directory" (doc id = pid), the file
// <PAC_DATA>.directory.json (replaced whole), or memory. Each adapter is
// { kind, readAll() -> Map<pid, row>, put(pid, row) }.
// row = {nick, kind, first, last, ip, country, city, totalMs, visits}.
// The caller books writes (RecordQueue) and keeps unsafe pids out (pid-safe).
/* players-admin Task 4 (the style of server/clans/clan-record.cjs). */
"use strict";
const N = require("../../src/config/relay-numbers.cjs");
const { readCollection, plainDoc } = require("./fs-collection.cjs");
const { jsonMapFile } = require("./json-map-file.cjs");

const COL = "directory";
const copy = (v) => structuredClone(v);

function memoryDirectoryRecord() {
  const rows = new Map();
  return {
    kind: "memory",
    readAll: async () => new Map([...rows].map(([pid, row]) => [pid, copy(row)])),
    put: async (pid, row) => { rows.set(pid, copy(row)); },
  };
}

function fileDirectoryRecord({ path, fs }) {
  const file = jsonMapFile({ path, fs });
  return {
    kind: "file",
    path,
    readAll: async () => new Map(Object.entries(await file.read())),
    put: (pid, row) => file.update((all) => { all[pid] = copy(row); }),
  };
}

function firestoreDirectoryRecord({ db, documentId, pageSize = N.FS_PAGE }) {
  return {
    kind: "firestore",
    readAll: async () => new Map(await readCollection({ db, documentId, col: COL, pageSize })),
    put: (pid, row) => db.collection(COL).doc(pid).set(plainDoc(row)),
  };
}

// the same choice as the world's store: Firestore, else PAC_DATA, else memory
const PICK = [
  [({ db }) => !!db, (o) => firestoreDirectoryRecord(o)],
  [({ dataPath }) => !!dataPath, ({ dataPath, fs }) => fileDirectoryRecord({ path: dataPath + ".directory.json", fs })],
  [() => true, () => memoryDirectoryRecord()],
];
const pickDirectoryRecord = (o) => PICK.find(([when]) => when(o))[1](o);

module.exports = { memoryDirectoryRecord, fileDirectoryRecord, firestoreDirectoryRecord, pickDirectoryRecord };
