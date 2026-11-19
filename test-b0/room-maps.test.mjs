// room-maps.test.mjs — SOLID split Task 2: RoomMaps (the map a room declares,
// its options and its catch-up bundle). Real tools/maps.cjs, fake files and
// a fake catch-up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { RoomMaps } = require("../server/rooms/room-maps.cjs");
const Maps = require("../tools/maps.cjs");

const NEW = { name: "new" }, OLD = { name: "old" };
const make = (files = {}, bundles = []) => new RoomMaps({
  maps: Maps, mazesDir: "/mz",
  fs: { readFileSync: (f) => { if (f in files) return files[f]; throw new Error("ENOENT " + f); } },
  catchup: { buildBundle: (r, core, mo) => { bundles.push([core, mo]); return { ok: true, msg: { t: "bundle" } }; } },
  coreOf: (r) => (r.rules ? NEW : OLD),
});

test("empty declaration on a rules room is the default map", () => {
  const m = make();
  const want = { layout: Maps.loadMap(Maps.MAPS.default) };
  assert.deepEqual(m.rulesMapOf(""), want);
  assert.deepEqual(m.mapOnlyOf({ rules: true, map: "" }), want);
  assert.deepEqual(m.geoOf(undefined), want);
  const set = [{ id: "x" }];
  assert.deepEqual(m.mapOptsOf({ rules: true, map: "", pluginSet: set, mode: "siege" }),
                   { ...want, pluginSet: set });
});

test("WxH declaration is refused like a missing file", () => {
  const m = make();
  assert.equal(m.rulesMapOf("20x15"), null);
  assert.equal(m.mapOptsOf({ rules: true, map: "20x15" }), null);
  assert.deepEqual(m.geoOf("20x15"), {});
  // the old page's room still takes WxH as the generator's size
  assert.deepEqual(m.oldMapOf({ map: "20x15" }), { cols: 20, rows: 15 });
});

test("missing file is refused with a reason", () => {
  const m = make({ "/mz/here.txt": "﻿#T#\n;T\n" });
  assert.equal(m.rulesMapOf("no-such-map"), null);
  assert.equal(m.oldMapOf({ map: "no-such-map" }), null);
  assert.deepEqual(m.oldMapOf({ map: "here" }), { layout: "#o#\n;T\n" });
  assert.deepEqual(m.oldMapOf({ map: "" }), {});
  assert.deepEqual(m.oldMapOf({ map: "../etc" }), {});
  assert.deepEqual(m.mapOptsOf({ map: "here", mode: "conquest", coolTicks: 40 }),
                   { layout: "#o#\n;T\n", mode: "conquest", coolTicks: 40 });
  assert.equal(m.mapOptsOf({ map: "nope" }), null);
});

test("bundleOf of a rules room carries mode next to the envelope", () => {
  const seen = [];
  const m = make({}, seen);
  const mo = { layout: "x" };
  assert.deepEqual(m.bundleOf({ rules: true, mode: "siege" }, mo), { ok: true, msg: { t: "bundle", mode: "siege" } });
  assert.deepEqual(m.bundleOf({ mode: "siege" }, mo), { ok: true, msg: { t: "bundle" } });
  assert.deepEqual(seen, [[NEW, mo], [OLD, mo]]);
});

test("two instances keep their own maze folder", () => {
  const a = new RoomMaps({ maps: Maps, mazesDir: "/a", fs: { readFileSync: (f) => f }, catchup: {}, coreOf: () => null });
  const b = new RoomMaps({ maps: Maps, mazesDir: "/b", fs: { readFileSync: (f) => f }, catchup: {}, coreOf: () => null });
  assert.deepEqual(a.oldMapOf({ map: "m" }), { layout: "/a/m.txt" });
  assert.deepEqual(b.oldMapOf({ map: "m.lay" }), { layout: "/b/m.lay" });
});
