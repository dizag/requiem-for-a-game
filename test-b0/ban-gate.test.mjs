// ban-gate.test.mjs — players-admin Task 8: BanGate (does a socket / an
// address stand banned) and kick (the open sockets of a new ban are told
// {t:"ident",k:"banned"} and closed; an admin socket never is).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { BanBook } = require("../server/players/ban-book.cjs");
const { BanGate } = require("../server/players/ban-gate.cjs");
const { kick } = require("../server/players/ban-kick.cjs");
const { memoryBanRecord } = require("../server/players/ban-record.cjs");

function bookOf() {
  const c = { now: 1000 };
  let n = 0;
  const book = new BanBook({ record: memoryBanRecord(), queue: { add() {} }, clock: { now: () => c.now },
                             ids: () => "b" + ++n });
  return { book, c };
}
function sock(fields = {}) {
  const sent = [];
  const ws = { readyState: 1, sent, closed: 0, send: (s) => sent.push(JSON.parse(s)), close() { ws.closed++; ws.readyState = 3; },
               ...fields };
  return ws;
}

test("refuses(ws): the socket's cid or address under an active ban", () => {
  const { book } = bookOf();
  const gate = new BanGate({ bans: book });
  book.add({ pid: "g-bad", ip: null, days: 1 });
  book.add({ pid: null, ip: "1.2.3.4", days: 0 });
  assert.equal(gate.refuses(sock({ cid: "g-bad", addr: "5.5.5.5" })), true);
  assert.equal(gate.refuses(sock({ cid: "g-ok", addr: "1.2.3.4" })), true);
  assert.equal(gate.refuses(sock({ cid: "g-ok", addr: "5.5.5.5" })), false);
  assert.equal(gate.refuses(sock({})), false);
});

test("refuses(ws, id): the id asked at ident when the socket has no cid yet", () => {
  const { book } = bookOf();
  const gate = new BanGate({ bans: book });
  book.add({ pid: "u1", ip: null, days: 7 });
  assert.equal(gate.refuses(sock({ addr: "5.5.5.5" }), "u1"), true);
  assert.equal(gate.refuses(sock({ addr: "5.5.5.5" }), "u2"), false);
});

test("refusesAddr: only an address ban, never a pid-only one", () => {
  const { book, c } = bookOf();
  const gate = new BanGate({ bans: book });
  book.add({ pid: "u1", ip: "1.2.3.4", days: 1 });
  book.add({ pid: "u2", ip: null, days: 0 });
  assert.equal(gate.refusesAddr("1.2.3.4"), true);
  assert.equal(gate.refusesAddr("5.5.5.5"), false);
  assert.equal(gate.refusesAddr(undefined), false);
  c.now = 1000 + 86400000 + 1;
  assert.equal(gate.refusesAddr("1.2.3.4"), false);
});

test("a lifted ban does not refuse", () => {
  const { book } = bookOf();
  const gate = new BanGate({ bans: book });
  const ban = book.add({ pid: "u1", ip: "1.2.3.4", days: 0 });
  book.lift(ban.id);
  assert.equal(gate.refuses(sock({ cid: "u1", addr: "1.2.3.4" })), false);
  assert.equal(gate.refusesAddr("1.2.3.4"), false);
});

test("kick: the pid's and the address's open sockets are told and closed; admin and others are not", () => {
  const byPid = sock({ cid: "u1", addr: "5.5.5.5" });
  const byPid2 = sock({ cid: "u1", addr: "6.6.6.6" });
  const byIp = sock({ cid: "g-x", addr: "1.2.3.4" });
  const admin = sock({ cid: "u1", addr: "1.2.3.4", admin: true });
  const other = sock({ cid: "g-y", addr: "7.7.7.7" });
  const shut = sock({ cid: "u1", addr: "5.5.5.5", readyState: 3 });
  const clients = new Set([byPid, byPid2, byIp, admin, other, shut]);
  const n = kick({ clients, ban: { id: "b1", pid: "u1", ip: "1.2.3.4", until: null, at: 0 } });
  assert.equal(n, 3);
  for (const ws of [byPid, byPid2, byIp]) {
    assert.deepEqual(ws.sent, [{ t: "ident", k: "banned" }]);
    assert.equal(ws.closed, 1);
  }
  for (const ws of [admin, other, shut]) { assert.deepEqual(ws.sent, []); assert.equal(ws.closed, 0); }
});

test("kick: a pid-only ban never matches sockets by a null address (and the reverse)", () => {
  const noAddr = sock({ cid: "g-x" });
  const noCid = sock({ addr: "5.5.5.5" });
  assert.equal(kick({ clients: [noAddr, noCid], ban: { id: "b", pid: "u1", ip: null } }), 0);
  assert.equal(kick({ clients: [noAddr, noCid], ban: { id: "b", pid: null, ip: "1.2.3.4" } }), 0);
});
