// player-directory.test.mjs — players-admin Task 5: PlayerDirectory keeps the
// rows (the nick) and writes only through the RecordQueue, only on a change.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { PlayerDirectory } = require("../server/players/player-directory.cjs");
const { memoryDirectoryRecord } = require("../server/players/directory-record.cjs");

function make({ record = memoryDirectoryRecord(), safe } = {}) {
  const added = [];
  const queue = { add: (key, doc) => added.push([key, doc]) };
  const dir = new PlayerDirectory({ record, queue, clock: { now: () => 1000 }, safe });
  return { dir, added, record };
}

test("load reads the record's rows", async () => {
  const record = memoryDirectoryRecord();
  await record.put("u1", { nick: "Ann", kind: "account" });
  const { dir } = make({ record });
  await dir.load();
  assert.equal(dir.nickOf("u1"), "Ann");
  assert.equal(dir.get("u1").kind, "account");
  assert.deepEqual(dir.rows().map((r) => r.pid), ["u1"]);
});

test("an unknown pid: nickOf is '', get is null", () => {
  const { dir } = make();
  assert.equal(dir.nickOf("nobody"), "");
  assert.equal(dir.get("nobody"), null);
});

test("setNick writes once; the same nick again does not write", () => {
  const { dir, added } = make();
  dir.setNick("g-1", "Zed", "guest");
  assert.equal(added.length, 1);
  assert.equal(added[0][0], "g-1");
  assert.equal(added[0][1].nick, "Zed");
  assert.equal(added[0][1].kind, "guest");
  dir.setNick("g-1", "Zed", "guest");
  assert.equal(added.length, 1);
  assert.equal(dir.nickOf("g-1"), "Zed");
});

test("get and rows hand out copies", () => {
  const { dir } = make();
  dir.setNick("g-1", "Zed", "guest");
  dir.get("g-1").nick = "hacked";
  dir.rows()[0].nick = "hacked";
  assert.equal(dir.nickOf("g-1"), "Zed");
});

test("seedNick sets a nick only when there is none", () => {
  const { dir, added } = make();
  dir.seedNick("u1", "Bo");
  assert.equal(dir.nickOf("u1"), "Bo");
  assert.equal(dir.get("u1").kind, "account");
  assert.equal(added.length, 1);
  dir.seedNick("u1", "Other");
  assert.equal(dir.nickOf("u1"), "Bo");
  assert.equal(added.length, 1);
});

test("seedNick with an empty or bad first name does nothing", () => {
  const { dir, added } = make();
  dir.seedNick("u1", "");
  dir.seedNick("u1", undefined);
  dir.seedNick("u1", "\u0007");
  assert.equal(dir.nickOf("u1"), "");
  assert.equal(added.length, 0);
});

test("onMoved copies the guest nick only when the account has none; the guest row stays", () => {
  const { dir, added } = make();
  dir.setNick("g-1", "Zed", "guest");
  dir.onMoved({ from: "g-1", to: "u1" });
  assert.equal(dir.nickOf("u1"), "Zed");
  assert.equal(dir.get("u1").kind, "account");
  assert.equal(dir.nickOf("g-1"), "Zed", "the guest row is history");
  assert.equal(added.length, 2);
  dir.setNick("g-2", "Kim", "guest");
  dir.onMoved({ from: "g-2", to: "u1" });
  assert.equal(dir.nickOf("u1"), "Zed", "an account's own nick is kept");
  assert.equal(added.length, 3);
  dir.onMoved({ from: "g-none", to: "u2" });
  assert.equal(dir.nickOf("u2"), "");
  assert.equal(added.length, 3);
});

test("a pid not fit for a doc is kept in memory, never queued", () => {
  const { dir, added } = make({ safe: () => false });
  dir.setNick("a/b", "Zed", "guest");
  assert.equal(dir.nickOf("a/b"), "Zed");
  assert.equal(added.length, 0);
});

test("visitEnded adds the visit to the row and writes once", () => {
  const { dir, added } = make();
  dir.visitEnded({ pid: "u1", kind: "account", start: 100, end: 400, ms: 300, ip: "1.2.3.x", country: "BG", city: "Sofia" });
  dir.visitEnded({ pid: "u1", kind: "account", start: 500, end: 600, ms: 100, ip: "1.2.3.x", country: "BG", city: "Sofia" });
  const r = dir.get("u1");
  assert.equal(r.first, 100); assert.equal(r.last, 600);
  assert.equal(r.totalMs, 400); assert.equal(r.visits, 2);
  assert.equal(r.country, "BG");
  assert.equal(added.length, 2);
});

// ---- fix round 1: setNick never relabels an existing row's kind ----
test("setNick sets kind only on a new row; an account row stays account", async () => {
  const { dir } = make();
  dir.setNick("u9", "Ann", "account");
  dir.setNick("u9", "Bea", "guest");
  assert.equal(dir.get("u9").kind, "account");
  assert.equal(dir.get("u9").nick, "Bea");
  dir.setNick("g-9", "Kim", "guest");
  assert.equal(dir.get("g-9").kind, "guest");
});
