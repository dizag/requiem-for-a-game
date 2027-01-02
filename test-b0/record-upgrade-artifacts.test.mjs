// record-upgrade-artifacts.test.mjs — artifacts plan Task 10 (spec §6.11):
// what was stored before the artifacts opens after them. A SNAP_V 2 snap's
// bombs layer becomes the artifacts layer (stock + paid -> a bombs slot,
// box keys -> floor piles, heroes hp), once, before restore's version
// check, on the page (sim.js restore, the plugin's upgradeSnap hook) and on
// the relay (snap-upgrade.cjs); a record's plugin id "bombs" is
// "artifacts"; a stored kit {bombs, rescue} is {pack, hp, rescue}. Real
// core, plugins, maps, KitBook on a memory store.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import * as NewCore from "../src/core/index.js";
import { upgradeSnap as upgradeArt, OLD_SNAP_V, NEW_SNAP_V } from "../src/plugins/artifacts/upgrade.js";
import { CATALOG } from "../src/plugins/artifacts/catalog.js";
import { DEFAULTS } from "../src/config/numbers.js";

const require = createRequire(import.meta.url);
const { upgradeSnap } = require("../server/world/snap-upgrade.cjs");
const { upgradeTowers } = require("../server/world/towers-upgrade.cjs");
const { upgradeRecord, upgradeKit, PRE_ECONOMY_IDS } = require("../server/world/record-upgrade.cjs");
const { readPlugins } = require("../server/config/plugins.cjs");
const { KitBook } = require("../server/mission/kit-book.cjs");
const { RelayEvents } = require("../server/events.cjs");
const { openStore } = require("../relay-store.cjs");
const { checkData, checkOp, emptyData } = require("../server/store/store-data.cjs");
const Maps = require("../tools/maps.cjs");

const OLD = JSON.parse(readFileSync(new URL("./fixtures/pre-economy-owned-snap.json", import.meta.url), "utf8"));
const STD = readPlugins({}, new URL("..", import.meta.url).pathname);
const BOX = 412;                                  // a cell key
// the fixture with hero 0's box stock 1, paid 2, one box on the map, one
// live bomb and one flame (fix round 1: the old bombs / flames carry over)
const OLD_BOMB = { key: 413, fuse: 7, by: 0 }, OLD_FLAME = { key: 414, left: 3, by: 0 };
const oldSnap = () => {
  const d = JSON.parse(JSON.stringify(OLD.data));
  d.layers.bombs = { stock: { 0: 1 }, paid: { 0: 2 }, bombs: [{ ...OLD_BOMB }], flames: [{ ...OLD_FLAME }], box: [BOX] };
  return d;
};
const newIds = OLD.ids.map((id) => (id === "bombs" ? "artifacts" : id));
const worldOf = (ids) => NewCore.createWorld({ mode: "conquest", ghosts: 4, layout: Maps.loadMap(Maps.MAPS.default),
                                               plugins: NewCore.pluginsFor(ids, NewCore.REGISTRY), seed: 9, nHeroes: 1 });
const bombs = (count) => ({ type: "bombs", count, left: null, hp: null });

test("old record upgrades", () => {
  const d = oldSnap();
  assert.equal(d.v, OLD_SNAP_V);
  const up = upgradeArt(d, { heroHp: DEFAULTS.HERO_HP, cat: CATALOG });
  assert.equal(up.v, NEW_SNAP_V);
  assert.ok(!("bombs" in up.layers));
  const art = up.layers.artifacts;
  assert.deepEqual(art.pack, { 0: [bombs(3)] });
  assert.deepEqual(art.floor, [{ key: BOX, ...bombs(CATALOG.types.bombs.count) }]);
  assert.equal(up.layers.actors.he[0].hp, 5);
  // the live bomb and the flame: numbered 0, 1; nextBomb after them
  assert.deepEqual(art.bombs, [{ id: 0, ...OLD_BOMB }]);
  assert.deepEqual(art.flames, [{ id: 1, ...OLD_FLAME }]);
  assert.equal(art.nextBomb, 2);
  // pure: the input is as it was; deterministic
  assert.deepEqual(d, oldSnap());
  assert.deepEqual(upgradeArt(oldSnap(), { heroHp: 5, cat: CATALOG }), up);
  // stock + paid over the row's max is the max
  const many = oldSnap(); many.layers.bombs.stock = { 0: 9 };
  assert.deepEqual(upgradeArt(many, { heroHp: 5, cat: CATALOG }).layers.artifacts.pack[0], [bombs(10)]);
  // a current snap and a foreign shape come back as they are
  assert.equal(upgradeArt(up, { heroHp: 5, cat: CATALOG }), up);
  for (const x of [null, 3, "s", { v: 2 }]) assert.equal(upgradeArt(x, { heroHp: 5, cat: CATALOG }), x);

  // the page: restore accepts the old snap (the upgrade runs before the SNAP_V check)
  const w = worldOf(newIds);
  assert.doesNotThrow(() => w.restore(oldSnap()));
  const back = JSON.parse(w.serialize());
  assert.equal(back.v, NEW_SNAP_V);
  // the page's own pack slot carries `on` (off: an upgraded slot starts off)
  assert.deepEqual(back.layers.artifacts.pack, { 0: [{ ...bombs(3), on: false }] });
  assert.equal(back.layers.artifacts.floor.length, 1);
  assert.deepEqual(back.layers.artifacts.bombs, [{ id: 0, ...OLD_BOMB }]);
  assert.deepEqual(back.layers.artifacts.flames, [{ id: 1, ...OLD_FLAME }]);
  assert.equal(back.layers.artifacts.nextBomb, 2);
  assert.equal(back.layers.actors.he[0].hp, 5);
  // the relay's upgrade gives the same data the page restores
  const relay = upgradeSnap(oldSnap(), NewCore.pluginsFor(newIds, NewCore.REGISTRY));
  // (plus what the relay does: the bait radar, ghost-command Task 3; the flags in the corners, 2027-01-02)
  const inCorners = { ...up, layers: { ...upgradeTowers(up.layers), radar: { restUntil: -1 } } };
  assert.deepEqual(relay, inCorners);
  w.restore(inCorners);
  const w2 = worldOf(newIds);
  w2.restore(relay);
  assert.equal(w2.wireHash() >>> 0, w.wireHash() >>> 0);
});

test("old record upgrades: plugin id bombs is artifacts", () => {
  const rec = (plugins) => ({ code: "M", cid: "O", rules: "0badc0de", plugins, snap: null });
  // the pre-economy standard set: today's standard ids and rules
  const pre = upgradeRecord(rec([...PRE_ECONOMY_IDS]), STD);
  assert.deepEqual(pre.plugins, STD.stdIds);
  assert.equal(pre.rules, STD.stdRulesHex);
  // the economy's standard set (bombs where artifacts is): today's too
  const eco = upgradeRecord(rec(STD.stdIds.map((id) => (id === "artifacts" ? "bombs" : id))), STD);
  assert.deepEqual(eco.plugins, STD.stdIds);
  assert.equal(eco.rules, STD.stdRulesHex);
  // a custom set with bombs: bombs renamed, rules of the renamed set
  const custom = upgradeRecord(rec(["core-cmds", "bombs"]), STD);
  assert.deepEqual(custom.plugins, ["core-cmds", "artifacts"]);
  assert.equal(custom.rules, STD.rulesOf(["core-cmds", "artifacts"]));
  // no bombs: the same object
  const today = { ...rec(STD.stdIds.slice()), rules: STD.stdRulesHex };
  assert.equal(upgradeRecord(today, STD), today);
});

test("old kit upgrades", async () => {
  assert.deepEqual(upgradeKit({ bombs: 4, rescue: 1 }), { pack: [{ type: "bombs", count: 4 }], hp: DEFAULTS.HERO_HP, rescue: 1 });
  assert.deepEqual(upgradeKit({ bombs: 0, rescue: 1 }), { pack: [], hp: DEFAULTS.HERO_HP, rescue: 1 });
  const kit = { pack: [bombs(2)], hp: 4, rescue: 0 };
  assert.equal(upgradeKit(kit), kit);
  // KitBook.load reads old and new kits alike
  const store = openStore();
  const kits = new KitBook({ store, events: new RelayEvents(), stamps: {}, registry: new Map(), queries: {} });
  kits.load({ A: { bombs: 12, rescue: 0 }, B: { bombs: 0, rescue: 0 }, C: kit });
  assert.deepEqual(kits.kitOf("A"), { pack: [bombs(10)], hp: DEFAULTS.HERO_HP, rescue: 0 });
  assert.equal(kits.kitOf("B"), null);
  assert.deepEqual(kits.kitOf("C"), kit);
  // the store reads an old kit in its data; a kit op is the new shape
  const data = { ...emptyData(), kits: { A: { bombs: 2, rescue: 0 }, C: kit } };
  assert.equal(checkData(data), null);
  assert.equal(checkOp({ k: "kit", pid: "A", kit }), null);
  assert.notEqual(checkOp({ k: "kit", pid: "A", kit: { bombs: 2, rescue: 0 } }), null);
  assert.notEqual(checkOp({ k: "kit", pid: "A", kit: { pack: "x", hp: 5, rescue: 0 } }), null);
  await store.commit([{ k: "kit", pid: "A", kit }]);
  assert.deepEqual((await store.loadKits()).A, kit);
});
