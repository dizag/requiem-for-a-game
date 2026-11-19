// account-sessions.test.mjs — containers-login Task 3: AccountSessions, the
// newest tab of an id wins. Every open socket of the id from another tab
// gets {t:"ident", k:"elsewhere"} and is closed with 4001; one tab's room
// and lobby sockets coexist; a late close of an evicted socket does not
// release the new tab. The gate and the account side wire it. Fakes only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { AccountSessions } = require("../server/identity/account-sessions.cjs");
const { buildAccountSide } = require("../server/compose/account-side.cjs");
const N = require("../src/config/relay-numbers.cjs");

function rig() {
  const sent = [], closed = [];
  const s = new AccountSessions({ send: (ws, msg) => sent.push([ws, msg]), closeCode: 4001 });
  const sock = (cid, tab) => ({ cid, tab, close: function (code) { closed.push([this, code]); } });
  return { s, sent, closed, sock };
}

test("second tab of same id evicts the first with 4001 and elsewhere", () => {
  const { s, sent, closed, sock } = rig();
  const a1 = sock("u1", "A"), a2 = sock("u1", "A"), b1 = sock("u1", "B");
  s.claim("u1", "A", a1); s.claim("u1", "A", a2); s.claim("u1", "B", b1);
  assert.deepEqual(closed, [[a1, 4001], [a2, 4001]]);
  assert.deepEqual(sent, [[a1, { t: "ident", k: "elsewhere" }], [a2, { t: "ident", k: "elsewhere" }]]);
  assert.equal(s.tabOf("u1"), "B");
});

test("same tab's room and lobby sockets coexist", () => {
  const { s, sent, closed, sock } = rig();
  const room = sock("u1", "A"), lobby = sock("u1", "A");
  s.claim("u1", "A", room); s.claim("u1", "A", lobby);
  assert.deepEqual(closed, []); assert.deepEqual(sent, []);
  assert.equal(s.tabOf("u1"), "A");
  s.release(room);
  assert.equal(s.tabOf("u1"), "A");     // the lobby socket still holds it
  s.release(lobby);
  assert.equal(s.tabOf("u1"), null);    // the last socket gone
});

test("evicted sockets that close later do not release the new tab", () => {
  const { s, sock } = rig();
  const a1 = sock("u1", "A"), b1 = sock("u1", "B");
  s.claim("u1", "A", a1); s.claim("u1", "B", b1); s.release(a1);
  assert.equal(s.tabOf("u1"), "B");
  s.claim("u1", "B", sock("u1", "B"));  // the new tab still gathers its sockets
  assert.equal(s.tabOf("u1"), "B");
});

test("different ids never evict each other", () => {
  const { s, closed, sock } = rig();
  const x = sock("u1", "A"), y = sock("u2", "B");
  s.claim("u1", "A", x); s.claim("u2", "B", y);
  assert.deepEqual(closed, []);
  assert.equal(s.tabOf("u1"), "A"); assert.equal(s.tabOf("u2"), "B");
  assert.equal(s.tabOf("u3"), null);
});

test("an unclaimed socket (today's raw id) releases nothing", () => {
  const { s, sock } = rig();
  const a1 = sock("u1", "A");
  s.claim("u1", "A", a1);
  s.release({ cid: "u1" });              // raw m.id: no tab, never claimed
  s.release({ room: null });             // no cid at all
  assert.equal(s.tabOf("u1"), "A");
});

test("the account side wires the gate to the sessions: a second tab evicts", () => {
  const side = buildAccountSide({ idKey: "k", rawIds: true, clock: { now: () => 1000 }, idMax: 40 });
  const msgs = [], codes = [];
  const ws = () => { const w = { room: null, idx: -1, send: (x) => msgs.push([w, JSON.parse(x)]),
                                 close: (c) => codes.push([w, c]) }; return w; };
  const a = ws();
  side.identity.onIdent(a, { t: "ident", tab: "A" });            // a fresh guest
  const id = a.cid, key = msgs[0][1].key;
  const b = ws();
  side.identity.onIdent(b, { t: "ident", id, key, tab: "B" });
  assert.deepEqual(codes, [[a, N.CLOSE_ELSEWHERE]]);
  assert.deepEqual(msgs.find(([w, m]) => w === a && m.k === "elsewhere")[1], { t: "ident", k: "elsewhere" });
  assert.equal(side.sessions.tabOf(id), "B");
  side.sessions.release(a);
  assert.equal(side.sessions.tabOf(id), "B");
});
