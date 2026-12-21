// ban-record.cjs — where the bans are kept: Firestore collection "bans" (doc
// id = ban id), the file <PAC_DATA>.bans.json (replaced whole), or memory.
// Each adapter is { kind, readAll() -> Ban[], put(ban) }; a put of a known id
// replaces it (lifting a ban keeps the record, with lifted set).
// ban = {id, pid: string|null, ip: string|null, until: number|null, at, lifted?}.
/* players-admin Task 4 (the style of server/clans/clan-record.cjs). */
"use strict";
const N = require("../../src/config/relay-numbers.cjs");
const { readCollection, plainDoc } = require("./fs-collection.cjs");
const { jsonMapFile } = require("./json-map-file.cjs");

const COL = "bans";
const copy = (v) => structuredClone(v);

function memoryBanRecord() {
  const bans = new Map();
  return {
    kind: "memory",
    readAll: async () => [...bans.values()].map(copy),
    put: async (ban) => { bans.set(ban.id, copy(plainDoc(ban))); },
  };
}

function fileBanRecord({ path, fs }) {
  const file = jsonMapFile({ path, fs });
  return {
    kind: "file",
    path,
    readAll: async () => Object.values(await file.read()),
    put: (ban) => file.update((all) => { all[ban.id] = copy(plainDoc(ban)); }),
  };
}

function firestoreBanRecord({ db, documentId, pageSize = N.FS_PAGE }) {
  return {
    kind: "firestore",
    readAll: async () => (await readCollection({ db, documentId, col: COL, pageSize })).map(([, ban]) => ban),
    put: (ban) => db.collection(COL).doc(ban.id).set(plainDoc(ban)),
  };
}

// the same choice as the world's store: Firestore, else PAC_DATA, else memory
const PICK = [
  [({ db }) => !!db, (o) => firestoreBanRecord(o)],
  [({ dataPath }) => !!dataPath, ({ dataPath, fs }) => fileBanRecord({ path: dataPath + ".bans.json", fs })],
  [() => true, () => memoryBanRecord()],
];
const pickBanRecord = (o) => PICK.find(([when]) => when(o))[1](o);

module.exports = { memoryBanRecord, fileBanRecord, firestoreBanRecord, pickBanRecord };
