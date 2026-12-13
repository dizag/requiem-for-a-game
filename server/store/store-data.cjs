// store-data.cjs — the shape of the store's data, shared by every adapter
// (memory, JSON file, later Firestore): the sections, the null-prototype
// tables, the checks a loaded data object must pass (checkData) and the
// checks one commit op must pass (checkOp). Nothing here touches a disk.
//
// Data (v 1): {v: 1, squares: {"x,y": sq}, records: {code: rec},
//   known: {pid: ["x,y", ...]}, wallets: {pid: {points, ledger: [...]}},
//   profiles?: {pid: Profile}, kits?: {pid: Kit}, hues?: {pid: {x, y}}, missions?: {id: m}}
//   — profiles, kits, hues and missions are OPTIONAL: absent = empty.
// Profile = {lastSeen, stats: {games, wins, deaths, conquests, defended,
//   transitsPaid, transitsEarned}, history: [{code, x, y, kind, at}],
//   achievements: [{id, at}]}
// hues: a player's colour square, set once (HueBook).
// Kit = {bombs, rescue}: a player's PAID stock (economy Task 8; never box
// bombs). A mission m is kept whole (its MissionBook owns the shape); its
// id is safe as a Firestore doc id (MISSION_ID).
"use strict";

const VERSION = 1;
const SECTIONS = Object.freeze(["squares", "records", "known", "wallets"]);
const OPTIONAL = Object.freeze(["profiles", "kits", "hues", "missions"]);
const MISSION_ID = /^[A-Za-z0-9_-]{1,64}$/;
const STATS = Object.freeze(["games", "wins", "deaths", "conquests", "defended", "transitsPaid", "transitsEarned"]);

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isPid = (pid) => typeof pid === "string" && pid !== "";
const isCells = (cells) => Array.isArray(cells) && cells.every((c) => typeof c === "string");
const isSquare = (sq) => isObj(sq) && Number.isInteger(sq.x) && Number.isInteger(sq.y);
const isRecord = (rec) => isObj(rec) && typeof rec.code === "string";
const isWallet = (w) => isObj(w) && Number.isInteger(w.points) && w.points >= 0 && Array.isArray(w.ledger);
const isCount = (n) => Number.isInteger(n) && n >= 0;
// artifacts T10: a kit is {pack: [{type, count, ...}], hp, rescue}; a
// stored kit of before the artifacts ({bombs, rescue}) is still read
// (isStoredKit; KitBook.load upgrades it), never written
const isSlot = (s) => isObj(s) && typeof s.type === "string" && isCount(s.count);
const isKit = (k) => isObj(k) && Array.isArray(k.pack) && k.pack.every(isSlot) &&
  Number.isInteger(k.hp) && isCount(k.rescue);
const isOldKit = (k) => isObj(k) && isCount(k.bombs) && isCount(k.rescue);
const isStoredKit = (k) => isKit(k) || isOldKit(k);
const isPlain = (v) => isObj(v) && [Object.prototype, null].includes(Object.getPrototypeOf(v));
const isMissionId = (id) => typeof id === "string" && MISSION_ID.test(id);
const isProfile = (p) => isObj(p) && Number.isFinite(p.lastSeen) && isObj(p.stats)
  && STATS.every((k) => Number.isInteger(p.stats[k]) && p.stats[k] >= 0)
  && Array.isArray(p.history) && Array.isArray(p.achievements);

// The keyed sections are null-prototype objects: a player id or a code comes
// from the client, and "__proto__" / "constructor" must be plain keys there,
// never a way to Object.prototype.
const table = (entries = []) => {
  const t = Object.create(null);
  for (const [k, v] of entries) t[k] = v;
  return t;
};
const emptyData = () => ({ v: VERSION, squares: table(), records: table(), known: table(), wallets: table(),
                           profiles: table(), kits: table(), hues: table(), missions: table() });

// Each check: data -> why|null; the first why wins (data we cannot read
// exactly is refused, never repaired or overwritten).
const DATA_CHECKS = [
  (d) => isObj(d) ? null : "not an object",
  (d) => d.v === VERSION ? null : "version " + JSON.stringify(d.v) + " is not " + VERSION,
  (d) => SECTIONS.find((k) => !isObj(d[k])) === undefined
    ? null : "a section is missing or not an object",
  (d) => OPTIONAL.find((k) => d[k] !== undefined && !isObj(d[k])) === undefined
    ? null : "an optional section is not an object",
  (d) => Object.values(d.known).every(isCells) ? null : "known lists must hold strings",
  (d) => Object.values(d.wallets).every(isWallet) ? null : "a wallet is malformed",
  (d) => d.profiles === undefined || Object.values(d.profiles).every(isProfile) ? null : "a profile is malformed",
  (d) => d.kits === undefined || Object.values(d.kits).every(isStoredKit) ? null : "a kit is malformed",
  (d) => d.hues === undefined || Object.values(d.hues).every(isSquare) ? null : "a hue is malformed",
  (d) => d.missions === undefined || Object.entries(d.missions).every(([id, m]) => isMissionId(id) && isPlain(m))
    ? null : "a mission is malformed",
];

function checkData(d) {
  for (const check of DATA_CHECKS) {
    const why = check(d);
    if (why !== null) return why;
  }
  return null;
}

// One check per op kind: op -> why|null. The balance (points never below 0)
// depends on the store and is checked by the port, not here.
const OP_CHECKS = {
  square: (op) => isSquare(op.sq) ? null : "a square needs integer x and y",
  record: (op) => isRecord(op.rec) ? null : "a record needs a string code",
  dropRecord: (op) => typeof op.code === "string" ? null : "a code must be a string",
  // owner 2026-12-13: the admin's world wipe frees every square
  dropSquare: (op) => Number.isInteger(op.x) && Number.isInteger(op.y) ? null : "dropSquare needs integer x and y",
  known: (op) => isPid(op.pid) && isCells(op.cells) ? null : "known needs a pid and \"x,y\" strings",
  points: (op) => isPid(op.pid) && Number.isInteger(op.delta) && typeof op.why === "string"
    ? null : "points needs a pid, an integer delta and a why",
  dropPlayer: (op) => isPid(op.pid) ? null : "dropPlayer needs a pid",
  // final fix I4 (tools/import-db.cjs): a wallet set exactly, its ledger with it
  wallet: (op) => isPid(op.pid) && isWallet(op.w) ? null : "wallet needs a pid and a wallet",
  profile: (op) => isPid(op.pid) && isProfile(op.p) ? null : "a profile is malformed",
  // economy Task 8
  kit: (op) => isPid(op.pid) && isKit(op.kit) ? null : "kit needs a pid, a pack of {type, count} slots, an integer hp and a rescue count",
  hue: (op) => isPid(op.pid) && isSquare(op.sq) ? null : "hue needs a pid and a square with integer x and y",
  mission: (op) => isMissionId(op.id) && isPlain(op.m) ? null : "mission needs a safe id and a plain object m",
  dropMission: (op) => isMissionId(op.id) ? null : "dropMission needs a safe id",
};

function checkOp(op) {
  if (!isObj(op)) return "an op must be an object";
  if (!Object.prototype.hasOwnProperty.call(OP_CHECKS, op.k)) return "unknown op " + JSON.stringify(op.k);
  return OP_CHECKS[op.k](op);
}

module.exports = { VERSION, SECTIONS, OPTIONAL, STATS, DATA_CHECKS, checkData, checkOp, table, emptyData,
                   isObj, isPid, isCells, isSquare, isRecord, isProfile, isKit, isPlain, isMissionId, MISSION_ID };
