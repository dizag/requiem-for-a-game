// test-b0/admin-tune-grow.test.mjs — owner 2026-12-13: the admin page edits
// the relay numbers (saved in PAC_SETTINGS, used after the restart) and adds
// free squares to the world map by hand.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { TABLE } from "../src/config/numbers-table.js";
import { relayRows, numsEdit, numsReset } from "../src/app/admin/model.js";
const require = createRequire(import.meta.url);
const S = require("../server/config/relay-settings.cjs");
const { RelayTune } = require("../server/admin/relay-tune.cjs");
const { AdminGrow } = require("../server/admin/admin-grow.cjs");
const { AdminFeed } = require("../server/admin/admin-feed.cjs");
const { createGrid } = require("../relay-world.cjs");
const WORLD = require("../src/config/world.json");

const DEF = { ATTACK_COOL: 1, RESUME_MS: 2, LAG_CUT: 3, XC_HOLD: 4000 };

test("saved beats env beats default; awayMs follows resumeMs", () => {
  assert.deepEqual(S.relayNumbersOf({ env: {}, saved: {}, defaults: DEF }),
    { attackCoolMs: 1, resumeMs: 2, awayMs: 2, lagCut: 3, xcHoldMs: 4000 });
  const n = S.relayNumbersOf({ env: { PAC_RESUME_MS: "9", PAC_LAG_CUT: "8" }, saved: { lagCut: 7 }, defaults: DEF });
  assert.deepEqual([n.resumeMs, n.awayMs, n.lagCut], [9, 9, 7]);
});

test("a saved file with junk keeps only the good values; a broken file is {}", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tune-"));
  const p = path.join(dir, "s.json");
  fs.writeFileSync(p, JSON.stringify({ lagCut: 5000, resumeMs: -1, nope: 3, xcHoldMs: 1.5 }));
  assert.deepEqual(S.readSaved(fs, p, TABLE, () => {}), { lagCut: 5000 });
  fs.writeFileSync(p, "{oops");
  const logs = [];
  assert.deepEqual(S.readSaved(fs, p, TABLE, (s) => logs.push(s)), {});
  assert.equal(logs.length, 1);
  assert.deepEqual(S.readSaved(fs, "", TABLE, () => {}), {});
});

test("RelayTune: checks, writes, null drops a value; off without a path", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tune-"));
  const p = path.join(dir, "s.json");
  const tune = new RelayTune({ fs, path: p, table: TABLE, saved: { attackCoolMs: 5 } });
  assert.equal(tune.save({ lagCut: TABLE.LAG_CUT.max + 1 }), "range");
  assert.equal(tune.save({ x: 1 }), "field");
  assert.equal(tune.save({}), "empty");
  assert.equal(tune.save("no"), "shape");
  assert.equal(fs.existsSync(p), false, "nothing written on a refusal");
  assert.equal(tune.save({ lagCut: 9000, attackCoolMs: null }), null);
  assert.deepEqual(JSON.parse(fs.readFileSync(p, "utf8")), { lagCut: 9000 });
  assert.deepEqual(tune.info().saved, { lagCut: 9000 });
  assert.equal(tune.info().bounds.xcHoldMs[0], TABLE.XC_HOLD.min);
  assert.equal(new RelayTune({ fs, path: "", table: TABLE, saved: {} }).save({ lagCut: 1 }), "off");
});

test("grid.addFree: n grey squares at the next spiral cells, in the form, marked changed", () => {
  const g = createGrid({ world: WORLD, rnd: () => 7 });
  g.place("p1");
  g.changed();
  const made = g.addFree(3, "weave-50x70-portals");
  assert.deepEqual(made.map((s) => [s.idx, s.owner, s.form]),
    [[1, null, "weave-50x70-portals"], [2, null, "weave-50x70-portals"], [3, null, "weave-50x70-portals"]]);
  assert.equal(g.changed().length, 3);
  assert.equal(g.place("p2").idx, 1, "a new player takes the lowest free one");
});

test("AdminGrow checks n and the form", () => {
  const calls = [];
  const grow = new AdminGrow({ homes: { addFree: (n, f) => (calls.push([n, f]), Array(n).fill({})) }, forms: ["a", "b"], max: 5 });
  assert.deepEqual(grow.add({ n: 0, form: "a" }), { why: "n" });
  assert.deepEqual(grow.add({ n: 6, form: "a" }), { why: "n" });
  assert.deepEqual(grow.add({ n: 2, form: "zz" }), { why: "form" });
  assert.equal(grow.add({ n: 2, form: "b" }).squares.length, 2);
  assert.deepEqual(calls, [[2, "b"]]);
});

function feedWith(o){
  const sent = [];
  const ws = { readyState: 1, send: (s) => sent.push(JSON.parse(s)) };
  const feed = new AdminFeed({ pass: "x", relayNums: {}, std: "", registry: new Map(), records: {}, clients: () => [], ...o });
  return { feed, ws, sent };
}

test("adminNums saves then restarts; a refusal restarts nothing", () => {
  let restarts = 0;
  const power = { restart: () => (restarts++, true), wipe: async () => null };
  const tune = { info: () => ({}), save: (e) => (e && e.lagCut === 1 ? null : "range") };
  const { feed, ws, sent } = feedWith({ power, tune });
  feed.handle(ws, { t: "adminNums", nums: { lagCut: 2 } });
  feed.handle(ws, { t: "adminNums", nums: { lagCut: 1 } });
  assert.deepEqual(sent, [{ t: "adminDown", what: "nums", ok: false, why: "range" }, { t: "adminDown", what: "nums", ok: true }]);
  assert.equal(restarts, 1);
});

test("adminAdd answers adminAdded and pushes the map to the admins", () => {
  const grow = { info: () => ({}), add: ({ n }) => (n === 2 ? { squares: [{}, {}] } : { why: "n" }) };
  const { feed, ws, sent } = feedWith({ grow });
  let pushes = 0;
  feed.sendMapAll = () => pushes++;
  feed.handle(ws, { t: "adminAdd", n: 9, form: "a" });
  feed.handle(ws, { t: "adminAdd", n: 2, form: "a" });
  assert.deepEqual(sent, [{ t: "adminAdded", ok: false, why: "n" }, { t: "adminAdded", ok: true, n: 2 }]);
  assert.equal(pushes, 1);
});

test("the page's boxes: empty = no change, out of bounds = that row; reset = null each", () => {
  const rows = relayRows({ attackCoolMs: 1, resumeMs: 2, awayMs: 2, lagCut: 3, xcHoldMs: 4 },
                         { on: true, bounds: { lagCut: [0, 10], xcHoldMs: [1, 9] }, saved: { lagCut: 3 } });
  assert.equal(rows.find((r) => r.field === "lagCut").saved, true);
  assert.equal(rows.find((r) => r.field === "resumeMs").on, false);
  assert.deepEqual(numsEdit([{ field: "lagCut", text: "7" }, { field: "xcHoldMs", text: " " }], rows), { nums: { lagCut: 7 } });
  assert.equal(numsEdit([{ field: "lagCut", text: "11" }], rows).bad.field, "lagCut");
  assert.equal(numsEdit([{ field: "xcHoldMs", text: "2.5" }], rows).bad.field, "xcHoldMs");
  assert.deepEqual(numsReset(rows), { lagCut: null, xcHoldMs: null });
});
