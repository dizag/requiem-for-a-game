// nick-desk.test.mjs — players-admin Task 5: NickDesk, {t:"nick", value} from a socket.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { NickDesk } = require("../server/players/nick-desk.cjs");
const { messageTable } = require("../server/compose/message-table.cjs");
const N = require("../src/config/relay-numbers.cjs");

const sock = (cid, kind = "guest") => {
  const s = { cid, kind, sent: [] };
  s.send = (m) => s.sent.push(JSON.parse(m));
  return s;
};
function make() {
  const sets = [];
  const directory = { setNick: (pid, nick, kind) => sets.push([pid, nick, kind]) };
  let now = 0;
  const desk = new NickDesk({ directory, perMin: N.NICK_PER_MIN, clock: { now: () => now } });
  return { desk, sets, tick: (ms) => { now += ms; } };
}

test("an unidentified socket gets nothing and sets nothing", () => {
  const { desk, sets } = make();
  const ws = sock(undefined);
  desk.onNick(ws, { t: "nick", value: "Zed" });
  assert.deepEqual(ws.sent, []);
  assert.deepEqual(sets, []);
});

test("a good nick is cleaned, set under the socket's id and kind, ok", () => {
  const { desk, sets } = make();
  const ws = sock("g-1");
  desk.onNick(ws, { t: "nick", value: "  Ana   Maria " });
  assert.deepEqual(sets, [["g-1", "Ana Maria", "guest"]]);
  assert.deepEqual(ws.sent, [{ t: "nick", k: "ok", nick: "Ana Maria" }]);
});

test("a bad value -> bad, nothing set", () => {
  const { desk, sets } = make();
  const ws = sock("u1", "account");
  for (const value of [42, "", "   ", "\u0007", undefined]) desk.onNick(ws, { t: "nick", value });
  assert.deepEqual(sets, []);
  assert.ok(ws.sent.every((m) => m.t === "nick" && m.k === "bad" && !("nick" in m)));
  assert.equal(ws.sent.length, 5);
});

test("the 7th message in a minute -> busy; a new minute is open again", () => {
  const { desk, sets, tick } = make();
  const ws = sock("g-1");
  for (let i = 0; i < 6; i++) desk.onNick(ws, { t: "nick", value: "n" + i });
  desk.onNick(ws, { t: "nick", value: "n7" });
  assert.equal(sets.length, 6);
  assert.deepEqual(ws.sent[6], { t: "nick", k: "busy" });
  tick(60000);
  desk.onNick(ws, { t: "nick", value: "later" });
  assert.equal(ws.sent[7].k, "ok");
});

test("the limit is per player, not per socket", () => {
  const { desk } = make();
  const a = sock("g-1"), b = sock("g-1");
  for (let i = 0; i < 6; i++) desk.onNick(a, { t: "nick", value: "n" });
  desk.onNick(b, { t: "nick", value: "n" });
  assert.deepEqual(b.sent, [{ t: "nick", k: "busy" }]);
});

test("message table: nick goes to the desk; without one it is a no-op", () => {
  const seen = [];
  const { table } = messageTable({ nickDesk: { onNick: (ws, m) => seen.push(m.value) } });
  table.nick({}, { t: "nick", value: "x" });
  assert.deepEqual(seen, ["x"]);
  messageTable({}).table.nick({}, { t: "nick", value: "x" });
});
