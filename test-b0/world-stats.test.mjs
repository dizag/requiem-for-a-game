// world-stats.test.mjs — owner 2027-01-02: the counts of GET /stats.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { WorldStats } = require("../server/http/world-stats.cjs");
const NOON = Date.UTC(2027, 0, 2, 12);

function rig(){
  const clock = { t: NOON, now(){ return this.t; } };
  const live = [{ pid: "a", nick: "Ann", ip: "1.2.3.4", country: "" }, { pid: "a", nick: "Ann", ip: "1.2.3.4", country: "" },
                { pid: "new", nick: "", ip: "1.2.3.5", country: "" }];
  const rows = [{ pid: "a", last: NOON - 5e8, country: "" }, { pid: "b", last: NOON - 3600e3, country: "" },
                { pid: "c", last: NOON - 5e8, country: "" }];
  const rooms = [{ code: "FIGHT" }, { code: "QUIET" }, { code: "ASLEEP", sleeping: true }, { code: "GREY" }];
  const stats = new WorldStats({
    tracker: { live: () => live }, directory: { rows: () => rows }, clock, keepMs: 2000,
    homes: { grid: { all: () => [{ owner: "a" }, { owner: "b" }, { owner: null }, { owner: null, kind: "market" }] } },
    rooms: { values: () => rooms.values() },
    records: { ownedRec: (r) => (r.code === "GREY" ? null : {}) },
    conquests: { attackersIn: (r) => (r.code === "QUIET" ? 0 : 1) },
  });
  return { clock, live, stats };
}

test("counts only: players by id, owned squares, awake owned mazes with an attacker", () => {
  assert.deepEqual(rig().stats.read(), { online: 2, today: 3, players: 4, mazes: 2, attacked: 1 });
});

test("a count is kept keepMs, then taken again", () => {
  const { clock, live, stats } = rig();
  stats.read();
  live.length = 0;
  clock.t += 1999;
  assert.equal(stats.read().online, 2);
  clock.t += 1;
  assert.equal(stats.read().online, 0);
});
