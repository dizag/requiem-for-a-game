// firestore-layout.cjs — where the store's data lives in Firestore, and the
// mappers between the in-memory data (store-data.cjs) and its docs:
//   squares/{x},{y} = sq;   records/{code} = rec;
//   players/{pid}   = {known?: [cells], wallet?: {points, ledger}, profile?: Profile,
//                      kit?: {pack, hp, rescue}, hue?: {x, y}}
//                     (a field is there only when the player has it; none = no doc);
//   missions/{id}   = m (economy Task 8; the id is MISSION_ID-safe).
// A doc ref here is {col, id}; its key "col/id" names it in a dirty set.
/* containers-login Task 9. Firestore refuses two things JSON allows:
   undefined (a profile's history entry may carry x/y undefined) and an
   array directly in an array (a record's snap data may). toDoc drops an
   undefined field and turns an undefined array item into null (as JSON
   does); an array in an array is stored as {"$a": [...]}, and fromDoc turns
   it back. A stored object whose only key is "$a" (an array) reads back as
   that array. Nothing here touches Firestore. */
"use strict";
const { emptyData } = require("./store-data.cjs");
const { isGuestId } = require("../identity/guest-id.cjs");

const NEST = "$a";
// the collections loadAll reads; missions are read on their own (loadMissions)
const COLS = Object.freeze(["squares", "records", "players"]);
const MISSION_COL = "missions";
const has = (t, k) => Object.prototype.hasOwnProperty.call(t, k);
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

const ref = (col, id) => ({ col, id, key: col + "/" + id });
const squareRef = (sq) => ref("squares", sq.x + "," + sq.y);
const recordRef = (code) => ref("records", code);
const playerRef = (pid) => ref("players", pid);
const missionRef = (id) => ref("missions", id);

// a value as Firestore takes it (inArray: v is an item of an array)
function encode(v, inArray) {
  if (Array.isArray(v)) {
    const a = v.map((x) => x === undefined ? null : encode(x, true));
    return inArray ? { [NEST]: a } : a;
  }
  if (!isObj(v)) return v;
  const o = {};
  for (const [k, x] of Object.entries(v)) if (x !== undefined) o[k] = encode(x, false);
  return o;
}

function decode(v) {
  if (Array.isArray(v)) return v.map(decode);
  if (!isObj(v)) return v;
  const keys = Object.keys(v);
  if (keys.length === 1 && keys[0] === NEST && Array.isArray(v[NEST])) return decode(v[NEST]);
  const o = {};
  for (const k of keys) o[k] = decode(v[k]);
  return o;
}

// the player's doc from the mirror, or null (no known, wallet, profile nor kit)
function playerDoc(data, pid) {
  const d = {};
  if (has(data.known, pid)) d.known = data.known[pid];
  if (has(data.wallets, pid)) d.wallet = data.wallets[pid];
  if (has(data.profiles, pid)) d.profile = data.profiles[pid];
  if (has(data.kits, pid)) d.kit = data.kits[pid];
  if (has(data.hues, pid)) d.hue = data.hues[pid];
  return Object.keys(d).length ? d : null;
}

// col -> (data, id) -> the doc's mirror value, or null = delete the doc
const DOC_OF = {
  squares: (data, id) => has(data.squares, id) ? data.squares[id] : null,
  records: (data, id) => has(data.records, id) ? data.records[id] : null,
  players: playerDoc,
  missions: (data, id) => has(data.missions, id) ? data.missions[id] : null,
};
function toDoc(data, r) {
  const v = DOC_OF[r.col](data, r.id);
  return v === null ? null : encode(v, false);
}

// col -> (data, id, doc) -> the doc into the mirror
const FILL = {
  squares: (data, id, d) => { data.squares[id] = d; },
  records: (data, id, d) => { data.records[id] = d; },
  players: (data, id, d) => {
    if (d.known !== undefined) data.known[id] = d.known;
    if (d.wallet !== undefined) data.wallets[id] = d.wallet;
    if (d.profile !== undefined) data.profiles[id] = d.profile;
    if (d.kit !== undefined) data.kits[id] = d.kit;
    if (d.hue !== undefined) data.hues[id] = d.hue;
  },
  missions: (data, id, d) => { data.missions[id] = d; },
};
// {col: [[id, docData], ...]} -> a fresh data object (store-data.cjs shape)
function dataOf(read) {
  const data = emptyData();
  for (const col of Object.keys(FILL)) for (const [id, d] of read[col] || []) FILL[col](data, id, decode(d));
  return data;
}

/* final fix I1: the doc's owner (col -> (data, id) -> id or null): a player
   doc is its own; a square's is its owner, a record's its cid. An account
   doc has an owner that is not a guest; an unowned doc is not one. */
const OWNER_OF = {
  squares: (data, id) => has(data.squares, id) ? data.squares[id].owner : null,
  records: (data, id) => has(data.records, id) ? data.records[id].cid : null,
  players: (data, id) => id,
  missions: () => null,   // the relay's own: booked as guest writes
};
const isAccountRef = (data, r) => {
  const owner = OWNER_OF[r.col](data, r.id);
  return typeof owner === "string" && owner !== "" && !isGuestId(owner);
};

// commit's op kind -> the docs it changes
const OP_REFS = {
  square: (op) => [squareRef(op.sq)],
  record: (op) => [recordRef(op.rec.code)],
  dropRecord: (op) => [recordRef(op.code)],
  dropSquare: (op) => [squareRef(op)],
  known: (op) => [playerRef(op.pid)],
  points: (op) => [playerRef(op.pid)],
  dropPlayer: (op) => [playerRef(op.pid)],
  wallet: (op) => [playerRef(op.pid)],
  profile: (op) => [playerRef(op.pid)],
  kit: (op) => [playerRef(op.pid)],
  hue: (op) => [playerRef(op.pid)],
  mission: (op) => [missionRef(op.id)],
  dropMission: (op) => [missionRef(op.id)],
};
const refsOfOps = (ops) => ops.flatMap((op) => OP_REFS[op.k](op));

// a port method -> (its arguments) -> the docs it changes
const PUT_REFS = {
  putSquare: (sq) => [squareRef(sq)],
  putRecord: (rec) => [recordRef(rec.code)],
  dropRecord: (code) => [recordRef(code)],
  putKnown: (pid) => [playerRef(pid)],
  addPoints: (pid) => [playerRef(pid)],
  putProfile: (pid) => [playerRef(pid)],
};

module.exports = { COLS, MISSION_COL, NEST, ref, encode, decode, toDoc, dataOf, refsOfOps, PUT_REFS, isAccountRef };
