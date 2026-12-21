// players-side.test.mjs — players-admin Task 9: buildPlayersSide wires the
// visits to the bus ("identified", "guestIssued", "accountTaken",
// "loggedOut", "socketClosed"), never an admin or side socket; stop() ends
// the open visits and flushes every queue; the BanBook is loaded at start
// and is the exports' bans; the door shuts a banned address out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const N = require("../src/config/relay-numbers.cjs");
const { buildPlayersSide } = require("../server/compose/players-side.cjs");
const { RelayEvents } = require("../server/events.cjs");
const { dailyBudget } = require("../server/store/daily-budget.cjs");
const { FakeGeo } = require("../server/geo/fake-geo.cjs");

function fakeClock(start = 1000) {
  const c = { t: start, timers: new Map(), seq: 0 };
  c.now = () => c.t;
  c.setTimeout = (fn, ms) => { const id = ++c.seq; c.timers.set(id, { fn, at: c.t + ms }); return id; };
  c.clearTimeout = (id) => { c.timers.delete(id); };
  c.advance = (ms) => {
    c.t += ms;
    for (const [id, tm] of [...c.timers]) if (tm.at <= c.t) { c.timers.delete(id); tm.fn(); }
  };
  return c;
}
function sideOf({ dataPath = "", clock = fakeClock() } = {}) {
  const events = new RelayEvents();
  const lines = [];
  const log = (s) => lines.push(String(s));
  const budget = dailyBudget({ clock, log });
  let n = 0;
  const players = buildPlayersSide({ db: null, documentId: null, dataPath, fs, clock, budget, events, log,
                                     geo: FakeGeo({ "1.2.3.4": { country: "BG", city: "Sofia" } }),
                                     ids: () => "ban" + ++n });
  return { players, events, clock, lines, budget };
}
function sock(fields = {}) {
  const ws = { sent: [], closed: 0, readyState: 1, addr: "1.2.3.4", send: (s) => ws.sent.push(JSON.parse(s)),
               close() { ws.closed++; ws.readyState = 3; }, ...fields };
  return ws;
}

test("the bus drives the visits; socketClosed waits the grace; stop() flushes the visit and the row", async () => {
  const { players, events, clock } = sideOf();
  await players.start();
  const a = sock({ cid: "g1", tab: "tA", kind: "guest" });
  events.emit("identified", a);
  const b = sock({ cid: "g2", tab: "tB", kind: "guest" });
  events.emit("guestIssued", b);
  assert.deepEqual(players.tracker.live().map((v) => v.pid).sort(), ["g1", "g2"]);
  clock.advance(1000);
  events.emit("socketClosed", a);
  clock.advance(N.VISIT_GRACE_MS);
  await players.stop();
  const { items } = await players.visits.since(0, null, 10);
  assert.deepEqual(items.map((v) => [v.pid, v.end]).sort(), [["g1", 2000], ["g2", 1000 + 1000 + N.VISIT_GRACE_MS]]);
  assert.equal(items[0].ip, "1.2.3.4");
  assert.equal(players.directory.get("g1").visits, 1);
  assert.equal(players.directory.get("g1").country, "BG");
});

test("accountTaken switches the guest visit; loggedOut ends the account visit at once", async () => {
  const { players, events, clock } = sideOf();
  await players.start();
  const ws = sock({ cid: "g1", tab: "tA", kind: "guest" });
  events.emit("identified", ws);
  clock.advance(500);
  Object.assign(ws, { cid: "u1", kind: "account" });
  events.emit("accountTaken", ws);
  events.emit("accountTaken", ws);   // the same uid and tab again: no second visit
  clock.advance(500);
  events.emit("loggedOut", ws);
  assert.deepEqual(players.tracker.live(), []);
  await players.stop();
  const { items } = await players.visits.since(0, null, 10);
  assert.deepEqual(items.map((v) => [v.pid, v.kind, v.start, v.end]).sort(),
                   [["g1", "guest", 1000, 1500], ["u1", "account", 1500, 2000]]);
});

test("an admin socket's identified (never sent, guarded) and a side socket are ignored", async () => {
  const { players, events } = sideOf();
  await players.start();
  events.emit("identified", sock({ cid: "g1", tab: "tA", kind: "guest", admin: true }));
  events.emit("identified", sock({ cid: "g2", tab: "tA", kind: "guest", side: true }));
  assert.deepEqual(players.tracker.live(), []);
  await players.stop();
});

test("playerMoved still carries the guest's nick to the account", async () => {
  const { players, events } = sideOf();
  await players.start();
  players.directory.setNick("g1", "Ann", "guest");
  events.emit("playerMoved", { from: "g1", to: "u1" });
  assert.equal(players.directory.nickOf("u1"), "Ann");
  await players.stop();
});

test("bans: the BanBook is the exports' bans, the gate refuses, the door shuts a banned address out", async () => {
  const { players } = sideOf();
  await players.start();
  const ban = players.bans.add({ pid: null, ip: "6.6.6.6", days: 1 });
  const page = await players.exports.bans({ after: "", limit: 10 });
  assert.deepEqual(page.items.map(([id]) => id), [ban.id]);
  assert.equal(players.gate.refusesAddr("6.6.6.6"), true);
  const bad = sock({ addr: "6.6.6.6" });
  assert.equal(players.door(bad), true);
  assert.deepEqual(bad.sent, [{ t: "ident", k: "banned" }]);
  assert.equal(bad.closed, 1);
  const ok = sock({ addr: "5.5.5.5" });
  assert.equal(players.door(ok), false);
  assert.deepEqual(ok.sent, []); assert.equal(ok.closed, 0);
  await players.stop();
});

test("bans are written on the shared budget and loaded at the next start", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "players-side-"));
  const dataPath = path.join(dir, "world.json");
  try {
    const one = sideOf({ dataPath });
    await one.players.start();
    one.players.bans.add({ pid: "u9", ip: null, days: 0 });
    const before = one.budget.used;
    await one.players.stop();
    assert.equal(one.budget.used, before + 1, "the ban's write booked the shared budget");
    const two = sideOf({ dataPath });
    assert.equal(two.players.gate.refuses(sock({ cid: "u9" })), false, "not loaded before start");
    await two.players.start();
    assert.equal(two.players.gate.refuses(sock({ cid: "u9" })), true);
    await two.players.stop();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("no log line carries an ip", async () => {
  const { players, events, lines } = sideOf();
  await players.start();
  const ws = sock({ cid: "g1", tab: "tA", kind: "guest" });
  events.emit("identified", ws);
  events.emit("loggedOut", ws);
  await players.stop();
  for (const l of lines) assert.doesNotMatch(l, /1\.2\.3\.4|\d+\.\d+\.\d+\.\d+/);
});

// final fix wave T4: stop() never rejects (nor throws) at shutdown — a step
// that fails is caught and logged by its error's name only
test("stop() resolves when the tracker throws and a queue's last flush rejects; the log names the error only", async () => {
  const { players, events, lines } = sideOf();
  await players.start();
  events.emit("identified", sock({ cid: "g-secret", tab: "tA", kind: "guest" }));
  players.tracker.stop = () => { throw new TypeError("tracker g-secret 1.2.3.4"); };
  const p = players.stop();
  await assert.doesNotReject(p);
  const stopLines = lines.filter((l) => l.startsWith("players: stop"));
  assert.ok(stopLines.some((l) => /TypeError/.test(l)), stopLines.join("|"));
  for (const l of stopLines) assert.doesNotMatch(l, /secret|1\.2\.3\.4/);
});

test("stop() resolves when the final flush rejects (the budget throws); the log names the error only", async () => {
  const { players, events, lines, budget } = sideOf();
  await players.start();
  events.emit("identified", sock({ cid: "g-secret", tab: "tA", kind: "guest" }));
  budget.take = () => { throw new RangeError("budget g-secret"); };
  await assert.doesNotReject(players.stop());
  const stopLines = lines.filter((l) => l.startsWith("players: stop"));
  assert.ok(stopLines.some((l) => /RangeError/.test(l)), stopLines.join("|"));
  for (const l of stopLines) assert.doesNotMatch(l, /secret/);
});

// final fix wave I2: the geo's load starts with the side and ends with it
test("start() starts the geo (not awaited by the relay's start); stop() stops it", async () => {
  const events = new RelayEvents();
  const clock = fakeClock();
  const calls = [];
  const geo = { lookup: () => null, start: () => { calls.push("start"); return new Promise(() => {}); },
                stop: () => calls.push("stop") };
  const players = buildPlayersSide({ db: null, documentId: null, dataPath: "", fs, clock,
                                     budget: dailyBudget({ clock, log() {} }), events, log() {}, geo });
  await players.start();   // a geo load that never ends does not hold the start
  assert.deepEqual(calls, ["start"]);
  await players.stop();
  assert.deepEqual(calls, ["start", "stop"]);
});
