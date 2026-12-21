// admin-model.test.mjs — admin page Task 5: the admin page's pure model
// (what the numbers and relay sections show, as plain data) and the admin
// socket adapter (openAdmin) against a fake WebSocket. No DOM, no relay.
import { test } from "node:test";
import assert from "node:assert/strict";
import { NUMBERS, CONFIG } from "../src/config/numbers.js";
import { numberGroups, relayRows } from "../src/app/admin/model.js";
import { openAdmin } from "../src/adapters/net-relay/admin-socket.js";

// ---- numberGroups ----

test("numberGroups: groups in config.json key order, starting with hero (base has no rows)", () => {
  const groups = numberGroups(CONFIG, NUMBERS).map((g) => g.group);
  assert.equal(groups[0], "hero");
  assert.ok(!groups.includes("base"));
  const order = Object.keys(CONFIG).filter((k) => groups.includes(k));
  assert.deepEqual(groups, order);
});

test("numberGroups: siege has NEED_PCT = 0 in the owner's unit, with its path and note", () => {
  const siege = numberGroups(CONFIG, NUMBERS).find((g) => g.group === "siege");
  assert.ok(siege, "a siege group");
  const row = siege.rows.find((r) => r.name === "NEED_PCT");
  assert.ok(row, "a NEED_PCT row");
  assert.equal(row.value, 0);
  assert.equal(row.path, "siege.needPct");
  assert.equal(row.unit, NUMBERS.NEED_PCT.unit);
  assert.equal(row.note, NUMBERS.NEED_PCT.note);
  assert.equal(row.min, NUMBERS.NEED_PCT.min);
  assert.equal(row.max, NUMBERS.NEED_PCT.max);
});

test("numberGroups: every NUMBERS entry appears exactly once, in the group of its path", () => {
  const rows = numberGroups(CONFIG, NUMBERS).flatMap((g) => g.rows.map((r) => [g.group, r]));
  const names = rows.map(([, r]) => r.name).sort();
  assert.deepEqual(names, Object.keys(NUMBERS).sort());
  for (const [g, r] of rows) assert.equal(g, r.path.split(".")[0], r.name);
});

test("numberGroups: value is the owner's value read at the path (a speed in %, a time in s)", () => {
  const rows = numberGroups(CONFIG, NUMBERS).flatMap((g) => g.rows);
  const at = (name) => rows.find((r) => r.name === name);
  assert.equal(at("RESUME_MS").value, CONFIG.relay.resume);
  assert.equal(at("KILL_MC").value, CONFIG.ghosts.default.catchDistance);
});

test("numberGroups: ownerUnit is the unit of the config value (from the converter)", () => {
  const rows = numberGroups(CONFIG, NUMBERS).flatMap((g) => g.rows);
  const unit = (name) => rows.find((r) => r.name === name).ownerUnit;
  assert.equal(unit("NEED_PCT"), "%");               // plain: the internal unit
  assert.equal(unit("HERO_PACE"), "ms");
  assert.equal(unit("RESUME_MS"), "s");              // secMs
  assert.equal(unit("AWAY_TICKS"), "s");             // secTicks
  assert.equal(unit("KILL_MC"), "% of a cell");      // cellPct
  assert.equal(unit("CHASE_MC"), "cells");           // cellsMc
  assert.equal(unit("HPOW"), "% of base speed");     // speedPct
  assert.equal(unit("GSPD_FRT"), "%");               // pctMil
  for (const r of rows) assert.ok(typeof r.ownerUnit === "string" && r.ownerUnit, r.name);
});

test("admin.rooms.count reads right for one room", async () => {
  const { t } = await import("../src/lang/index.js");
  assert.equal(t("admin.rooms.count", { n: 1 }), "Rooms on the relay: 1");
});

test("numberGroups: rows inside a group follow the config's key order", () => {
  const relay = numberGroups(CONFIG, NUMBERS).find((g) => g.group === "relay");
  const paths = relay.rows.map((r) => r.path);
  const order = Object.keys(CONFIG.relay).map((k) => "relay." + k);
  assert.deepEqual([...new Set(paths)], order.filter((p) => paths.includes(p)));
});

test("numberGroups: pure — a different config gives its own values", () => {
  const c = structuredClone(CONFIG);
  c.siege.needPct = 50;
  const row = numberGroups(c, NUMBERS).find((g) => g.group === "siege")
    .rows.find((r) => r.name === "NEED_PCT");
  assert.equal(row.value, 50);
  assert.equal(CONFIG.siege.needPct, 0);
});

// ---- relayRows ----

test("relayRows: five rows in a fixed order, keys admin.relay.<field>, units admin.unit.ms", () => {
  const rows = relayRows({ xcHoldMs: 5, lagCut: 4, awayMs: 3, resumeMs: 2, attackCoolMs: 30000 });
  // owner 2026-12-13: with no tune the rows are read-only (on false, no bounds, not saved)
  const ro = { on: false, bounds: null, saved: false };
  assert.deepEqual(rows, [
    { key: "admin.relay.attackCoolMs", field: "attackCoolMs", value: 30000, unit: "ms", ...ro },
    { key: "admin.relay.resumeMs", field: "resumeMs", value: 2, unit: "ms", ...ro },
    { key: "admin.relay.awayMs", field: "awayMs", value: 3, unit: "ms", ...ro },
    { key: "admin.relay.lagCut", field: "lagCut", value: 4, unit: "ms", ...ro },
    { key: "admin.relay.xcHoldMs", field: "xcHoldMs", value: 5, unit: "ms", ...ro },
  ]);
});

// ---- openAdmin over a fake socket ----

function fakeWS(){
  const made = [];
  class WS {
    constructor(url){ this.url = url; this.sent = []; this.readyState = 0; made.push(this);
      queueMicrotask(() => { this.readyState = 1; this.onopen && this.onopen(); }); }
    send(s){ this.sent.push(JSON.parse(s)); }
    close(){ if (this.readyState === 3) return; this.readyState = 3; this.onclose && this.onclose({}); }
    hear(o){ this.onmessage && this.onmessage({ data: JSON.stringify(o) }); }
  }
  return { WS, made };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test("openAdmin: sends {t:'admin', token} once open; ok -> relay numbers; rooms -> onRooms", async () => {
  const { WS, made } = fakeWS();
  const seen = [];
  const p = openAdmin({ url: "ws://x/room", token: "x", WebSocket: WS, onRooms: (r) => seen.push(r), onClose(){} });
  await tick();
  assert.equal(made[0].url, "ws://x/room");
  assert.deepEqual(made[0].sent, [{ t: "admin", token: "x" }]);
  const relay = { attackCoolMs: 1, resumeMs: 2, awayMs: 3, lagCut: 4, xcHoldMs: 5 };
  made[0].hear({ t: "admin", ok: true, relay });
  const a = await p;
  assert.deepEqual(a.relay, relay);
  made[0].hear({ t: "adminRooms", rooms: [{ code: "A" }] });
  assert.deepEqual(seen, [[{ code: "A" }]]);
});

test("openAdmin: a refusal rejects with its why and closes the socket", async () => {
  for (const why of ["off", "bad", "wait", "busy"]){
    const { WS, made } = fakeWS();
    const p = openAdmin({ url: "ws://x/room", token: "no", WebSocket: WS, onRooms(){}, onClose(){} });
    await tick();
    made[0].hear({ t: "admin", ok: false, why });
    await assert.rejects(p, (e) => e === why);
    assert.equal(made[0].readyState, 3);
  }
});

test("openAdmin: a socket that closes before the answer rejects with net", async () => {
  const { WS, made } = fakeWS();
  const p = openAdmin({ url: "ws://x/room", token: "x", WebSocket: WS, onRooms(){}, onClose(){} });
  await tick();
  made[0].close();
  await assert.rejects(p, (e) => e === "net");
});

test("openAdmin: after login a drop calls onClose; close() is quiet", async () => {
  const { WS, made } = fakeWS();
  const closes = [];
  const p = openAdmin({ url: "u", token: "x", WebSocket: WS, onRooms(){}, onClose: (w) => closes.push(w) });
  await tick();
  made[0].hear({ t: "admin", ok: true, relay: {} });
  await p;
  made[0].close();
  assert.deepEqual(closes, ["closed"]);

  const two = fakeWS();
  const p2 = openAdmin({ url: "u", token: "x", WebSocket: two.WS, onRooms(){}, onClose: (w) => closes.push(w) });
  await tick();
  two.made[0].hear({ t: "admin", ok: true, relay: {} });
  (await p2).close();
  assert.equal(two.made[0].readyState, 3);
  assert.deepEqual(closes, ["closed"]);
});

// admin world map Task 2: the admin map goes to onMap (optional)
test("openAdmin: adminMap -> onMap; without onMap it is ignored", async () => {
  for (const withMap of [true, false]){
    const { WS, made } = fakeWS();
    const maps = [];
    const p = openAdmin({ url: "ws://x/room", token: "x", WebSocket: WS, onRooms(){}, onClose(){},
                          ...(withMap ? { onMap: (m) => maps.push(m) } : {}) });
    await tick();
    made[0].hear({ t: "adminMap", squares: [] });          // before the login: dropped
    made[0].hear({ t: "admin", ok: true, relay: {} });
    await p;
    made[0].hear({ t: "adminMap", squares: [{ x: 0, y: 0 }] });
    assert.deepEqual(maps, withMap ? [{ t: "adminMap", squares: [{ x: 0, y: 0 }] }] : []);
  }
});
