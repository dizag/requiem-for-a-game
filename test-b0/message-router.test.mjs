// message-router.test.mjs — SOLID split Task 14: MessageRouter, the relay's
// socket message dispatch. Today's fixed order: bad JSON dropped -> the
// admin login -> an admin socket's own messages -> the identity (id -> CID,
// cut to idMax, never on an admin socket) -> the types before the swap
// guard (home) -> the swap guard -> the table of the other types. Fakes
// only: every call goes on one list, so the order is checked too.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { MessageRouter } = require("../server/protocol/message-router.cjs");

const TABLE_TYPES = ["snap", "O", "XC", "beyond", "near", "map", "earned", "wallet", "join", "create",
                     "start", "resume", "leave", "X", "I", "N", "F", "H", "p"];
const ADMIN_TYPES = new Set(["join", "create", "resume", "start", "leave", "X", "XC", "O", "snap"]);

function setup({ drop = () => false } = {}) {
  const calls = [];
  const admin = {
    onAdmin: (ws, m) => calls.push(["onAdmin", m.t]),
    handles: (t) => ADMIN_TYPES.has(t),
    handle: (ws, m) => calls.push(["adminHandle", m.t]),
  };
  const table = {};
  for (const t of TABLE_TYPES) table[t] = (ws, m, buf) => calls.push([t, m, buf]);
  const router = new MessageRouter({
    admin, idMax: 40,
    before: { home: (ws, m, buf) => calls.push(["home", m, buf]) },
    guard: (ws, m) => { calls.push(["guard", m.t]); return drop(ws, m); },
    table,
  });
  const send = (ws, obj) => {
    const buf = Buffer.from(typeof obj === "string" ? obj : JSON.stringify(obj));
    router.onMessage(ws, buf);
    return buf;
  };
  return { calls, router, send };
}
const sock = () => ({ room: null, idx: -1 });

test("admin login is handled before identity and never sets a CID", () => {
  const { calls, send } = setup();
  const ws = sock();
  send(ws, { t: "admin", pass: "x", id: "would-be-cid" });
  assert.deepEqual(calls, [["onAdmin", "admin"]]);
  assert.equal(ws.cid, undefined);
  // an admin socket: its own types go to the admin, and an id never becomes a CID
  ws.admin = true;
  send(ws, { t: "join", id: "would-be-cid" });
  send(ws, { t: "map", id: "would-be-cid" });
  assert.deepEqual(calls.map((c) => c[0]), ["onAdmin", "adminHandle", "guard", "map"]);
  assert.equal(ws.cid, undefined);
});

test("the id is cut to 40 characters", () => {
  const { send } = setup();
  const ws = sock();
  send(ws, { t: "nothing", id: "a".repeat(55) });
  assert.equal(ws.cid, "a".repeat(40));
  // a CID once taken stays; an empty or non-string id sets none
  send(ws, { t: "nothing", id: "b" });
  assert.equal(ws.cid, "a".repeat(40));
  const w2 = sock();
  send(w2, { id: "" }); send(w2, { id: 7 });
  assert.equal(w2.cid, undefined);
});

test("each listed type reaches its handler once", () => {
  const { calls, send } = setup();
  const ws = sock();
  const bufs = {};
  for (const t of ["home", ...TABLE_TYPES]) bufs[t] = send(ws, { t, k: t });
  const hits = calls.filter((c) => c[0] !== "guard");
  assert.deepEqual(hits.map((c) => c[0]), ["home", ...TABLE_TYPES]);
  for (const [t, m, buf] of hits) {
    assert.deepEqual(m, { t, k: t });
    assert.equal(buf, bufs[t]);               // the raw buffer reaches the handler
  }
  // home comes before the guard; every other type passes it first
  assert.deepEqual(calls.filter((c) => c[0] === "guard").map((c) => c[1]), TABLE_TYPES);
});

test("the guard drops a table type but never home", () => {
  const { calls, send } = setup({ drop: () => true });
  const ws = sock();
  send(ws, { t: "I", tick: 1 });
  send(ws, { t: "home" });
  assert.deepEqual(calls.map((c) => c[0]), ["guard", "home"]);
});

test("an unknown type is ignored", () => {
  const { calls, send } = setup();
  const ws = sock();
  for (const t of ["nope", "toString", "__proto__", "hasOwnProperty", ["X"], ["home"], 5, null])
    send(ws, { t });
  send(ws, {});
  send(ws, "[1,2]");
  send(ws, "\"str\"");
  assert.deepEqual(calls.filter((c) => c[0] !== "guard"), []);
});

test("bad JSON is ignored", () => {
  const { calls, send } = setup();
  const ws = sock();
  assert.doesNotThrow(() => send(ws, "{bad json"));
  assert.doesNotThrow(() => send(ws, ""));
  assert.deepEqual(calls, []);
  assert.equal(ws.cid, undefined);
});

// final fix wave C1: a frame that parses to a non-object (null, a number, a
// string, an array) is dropped before m.t is read — it never throws
test("null, 1, \"x\" and [] are dropped without a throw", () => {
  const { calls, send } = setup();
  const ws = sock();
  for (const frame of ["null", "1", "\"x\"", "[]"]) assert.doesNotThrow(() => send(ws, frame));
  assert.deepEqual(calls, []);
  assert.equal(ws.cid, undefined);
});

// final fix wave T9: a raw id the identity refuses (banned) stops the router
test("a refused raw id stops the router: nothing else of the frame runs", () => {
  const calls = [];
  const identity = { onIdent: () => calls.push("ident"), rawId: () => true };
  const router = new MessageRouter({ admin: { onAdmin() {}, handles: () => false }, idMax: 40, identity,
    before: { home: () => calls.push("home") }, guard: () => { calls.push("guard"); return false; },
    table: { join: () => calls.push("join") } });
  router.onMessage(sock(), Buffer.from(JSON.stringify({ t: "join", id: "x" })));
  router.onMessage(sock(), Buffer.from(JSON.stringify({ t: "home", id: "x" })));
  assert.deepEqual(calls, []);
});
