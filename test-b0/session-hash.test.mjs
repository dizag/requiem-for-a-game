// session-hash.test.mjs — the session hash (split out of plugins.test.mjs).
// Adding a number to DEFAULTS changes this hash: re-pin here in the same commit.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { loadPlugins } = await import("../src/core/plugins.js");
const towers = (await import("../src/plugins/towers/index.js")).default;

test("sessionHash: uint32, stable, changes with the towers version", () => {
  const h1 = Core.sessionHash(loadPlugins([towers]));
  assert.equal(h1, h1 >>> 0);
  assert.equal(Core.sessionHash(loadPlugins([towers])), h1);
  const h2 = Core.sessionHash(loadPlugins([{ ...towers, version: 2 }]));
  assert.notEqual(h2, h1);
  assert.notEqual(Core.sessionHash(loadPlugins([])), h1);
});

// state machine Task 17: sessionHash covers every table and the numbers.
// The STD value moved on purpose from 1404060120 (0x53b041d8: the legacy
// empty rules hash + ids + cmd keys) to 2950951934 (0xafe3f3fe); the final
// review moved it again on purpose (new states, the intent layer) to
// 3981775565 (0xed5512cd); the follow-up moved it again on purpose (the
// sim.js literals became numbers) to 1454988588 (0x56b95d2c), and again (the
// states shielded / unshielded for the key shield) to 3306467019 (0xc514aecb),
// and again (AMBUSH_JOIN removed: every living ghost joins) to 3165440776
// (0xbcaccb08).
// "sessionHash uint32" below pins the current STD value (and keeps every
// earlier one in its notEqual chain). A changed number or table must give a
// different room rules id, so it is re-pinned in the same commit.
const { DEFAULTS } = await import("../src/config/numbers.js");
const mods = (await import("../src/plugins/ghost-mods/index.js")).default;
const hunt = (await import("../src/plugins/ghost-hunt/index.js")).default;
const huntWith = (tables) => ({ ...hunt, tables });
// every object's keys in reverse order, arrays kept as they are
const reversed = (v) => (v === null || typeof v !== "object" || Array.isArray(v)) ? v
  : Object.fromEntries(Object.keys(v).reverse().map((k) => [k, reversed(v[k])]));

test("sessionHash uint32", () => {
  const h = Core.sessionHash(loadPlugins(Core.STD_PLUGINS));
  assert.equal(h, h >>> 0);
  assert.equal(Core.sessionHash(loadPlugins(Core.STD_PLUGINS), DEFAULTS), h, "numbers default to DEFAULTS");
  assert.notEqual(h, 1404060120, "Task 17 changed the STD sessionHash on purpose");
  assert.notEqual(h, 2950951934, "the final review changed the STD sessionHash on purpose");
  assert.notEqual(h, 3981775565, "the follow-up (sim.js literals into numbers) changed the STD sessionHash on purpose");
  assert.notEqual(h, 1454988588, "the follow-up (states shielded / unshielded) changed the STD sessionHash on purpose");
  assert.notEqual(h, 3306467019, "the follow-up (AMBUSH_JOIN removed) changed the STD sessionHash on purpose");
  // maps are data (the command limits into config, the generator's numbers
  // gone, placePickup with the pickup argument kind, energizerDist gone):
  // 3165440776 (0xbcaccb08) -> 2280103444 -> 4031389112 -> 1767876378
  assert.notEqual(h, 3165440776, "maps are data changed the STD sessionHash on purpose");
  // flee beats ambush (owner ruling 2026-11-18: the trigger states trigInFlee
  // / trigInAmbush / trigFree and the row trigFleeOverAmbush):
  // 1767876378 (0x695fa71a) -> 3094024146 (0xb86b0fd2)
  assert.notEqual(h, 1767876378, "flee beats ambush changed the STD sessionHash on purpose");
  // review fixes (owner rulings I3, M1, M2: join a live event on the hero,
  // the nearest ghost commands, rest does not block the flee signal):
  // 3094024146 (0xb86b0fd2) -> 48887396 (0x2e9f664)
  assert.notEqual(h, 3094024146, "the ambush trigger review fixes changed the STD sessionHash on purpose");
  // the flee too is raised by the nearest ghost (owner 2026-11-18):
  // 48887396 (0x2e9f664) -> 3571496038 (0xd4e0b466)
  assert.notEqual(h, 48887396, "the nearest-ghost flee commander changed the STD sessionHash on purpose");
  // bombs (spec 2026-11-18: the plugin, intent drop, pickup bomb):
  // 3571496038 (0xd4e0b466) -> 3967533129 (0xec7bc049): bombs
  assert.notEqual(h, 3571496038, "bombs: plugin, intent drop, pickup bomb");
  // cells as data, Task 2 (the base layer passage: who may enter which
  // terrain): 3967533129 (0xec7bc049) -> 2434149093 (0x91162ae5)
  assert.notEqual(h, 3967533129, "the passage layer changed the STD sessionHash on purpose");
  // world map, Task 1 (passage hero portal -> open; the dead row enterCell
  // hero portal -> enterMaze removed): 2434149093 (0x91162ae5) -> 3920285679 (0xe9aacfef)
  assert.notEqual(h, 2434149093, "the portal data changed the STD sessionHash on purpose");
  // world map, Task 2 (the portals plugin: its rows enterCell hero portal ->
  // portalPark, the conquest dot / tower rows + portalsMark, its commands):
  // 3920285679 (0xe9aacfef) -> 3044918977 (0xb57dc6c1)
  assert.notEqual(h, 3920285679, "the portals plugin changed the STD sessionHash on purpose");
  // its fix round 1 (the state portalsClock, the timers row portalsTidy):
  // 3044918977 (0xb57dc6c1) -> 1910443984 (0x71df0fd0)
  assert.notEqual(h, 3044918977, "the portals fix round 1 changed the STD sessionHash on purpose");
  assert.notEqual(h, 1910443984, "the portals fix round 1 STD sessionHash");
  // world map, Task 3 (the transit: the siege rows truceGhost / truceHero,
  // the portals command truceOff): 1910443984 (0x71df0fd0) -> 3476256742 (0xcf3377e6)
  assert.notEqual(h, 3476256742, "the transit rules STD sessionHash");
  // world map, Task 4 (new numbers in DEFAULTS: WORLD_FLUSH_MS,
  // WALLET_LEDGER_KEEP, TRANSIT_FEE, TRANSIT_FEE_MIN, TRANSIT_FEE_MAX; the
  // numbers' hash is part of the session hash):
  // 3476256742 (0xcf3377e6) -> 1372790348 (0x51d31e4c)
  assert.notEqual(h, 1372790348, "the store and wallet numbers STD sessionHash");
  // world map, Task 11 (a new number in DEFAULTS: WORLDMAP_CELL_PX, the
  // page's world map cell; the numbers' hash is part of the session hash):
  // 1372790348 (0x51d31e4c) -> 418319070 (0x18ef0ade)
  assert.notEqual(h, 418319070, "the world map cell number STD sessionHash");
  // world map, final review (a new number in DEFAULTS: WALLET_EARN_MAX, the
  // cap on one stay's earned; the numbers' hash is part of the session hash):
  // 418319070 (0x18ef0ade) -> 3249412582 (0xc1ae19e6)
  assert.notEqual(h, 2884695999, "the STD sessionHash after the wallet earn cap");
  // artifacts T1 (BOMB_GIVE, BOMB_MAX, BOMB_RECHARGE, SHOP_BOMB_PRICE left
  // DEFAULTS; ART_SPAWN_EVERY, ART_ON_MAP, HERO_HP, HERO_HP_MAX,
  // BOMB_SHIELD_DAMAGE, BOMB_KILLS came in; the bombs rows schedule every
  // artifacts.spawn.every and call takeBombs without arguments):
  // 2884695999 (0xabf0f7bf) -> 3458586327 (0xce25d6d7)
  assert.notEqual(h, 3458586327, "the STD sessionHash after the artifacts catalog");
  // artifacts T1 fix round 1 (the bombs version carries the catalog's sum:
  // "bombs@1" became "bombs@1:685cca60"):
  // 3458586327 (0xce25d6d7) -> 2648188841 (0x9dd827a9)
  assert.notEqual(h, 2648188841, "the STD sessionHash with the catalog sum");
  // artifacts T2 (the lifecycle table's note documents hero.hurt; the
  // tables' hash covers the note): 2648188841 (0x9dd827a9) -> 1923624658
  assert.notEqual(h, 1923624658, "the STD sessionHash with hero.hurt documented");
  // artifacts T3 (the intent "drop" became "use": the bombs rows hero.use;
  // the intent table's note names use and next):
  // 1923624658 (0x72a82ed2) -> 2641416595 (0x9d70d193)
  assert.notEqual(h, 2641416595, "the STD sessionHash with the use / next intents");
  // artifacts T5 (the artifacts plugin after ghost-ambush: its layer, the
  // states artsOn / artUse, the intent rows next and use):
  // 2641416595 (0x9d70d193) -> 1064397006 (0x3f7168ce)
  assert.notEqual(h, 1064397006, "the STD sessionHash with the artifacts plugin");
  // artifacts T6 (the effects rows: the states useOk / useBack / artFast,
  // use useSelected / turnBack, lifecycle hero.hurt absorbHit, timers
  // world.tick artTick, speed hero.pace mulArt):
  // 1064397006 (0x3f7168ce) -> 1070226563 (0x3fca5c83)
  assert.notEqual(h, 1070226563, "the STD sessionHash with the artifacts effects");
  // artifacts T7 (the bombs plugin gone: its rows, layer and version; the
  // artifacts rows world.tick burnDown / fuseDown / detonate / flameHits,
  // the state artUse gone, the artifacts version carries the catalog sum):
  // 1070226563 (0x3fca5c83) -> 2606329496 (0x9b596e98)
  assert.notEqual(h, 2606329496, "the STD sessionHash with the bombs as an artifact");
  // artifacts T8 (the floor: states artRoom / artCell, spawn rows
  // world.artifact and cell.kind, timers world.schedule spawnArtifact, the
  // interaction enterCell hero artifact, kinds ["artifact"]; the numbers
  // row BOMB_ON_MAP gone):
  // 2606329496 (0x9b596e98) -> 2261817199 (0x86d0976f)
  assert.notEqual(h, 2261817199, "the STD sessionHash with the floor piles");
  // artifacts T9 (timers world.tick tellPacks, the pack reports):
  // 2261817199 (0x86d0976f) -> 2247997339 (0x85fdb79b)
  assert.notEqual(h, 2247997339, "the STD sessionHash with the pack reports");
  // owner 2026-11-28 (the useBack row gone: a use that cannot go does
  // nothing; conquest.cooldown 30 -> 5 s; input.bothThumbs gone):
  // 2247997339 (0x85fdb79b) -> 3497802444 (0xd07c5ccc)
  assert.notEqual(h, 3497802444, "the STD sessionHash: no use turn back, cooldown 5 s");
  // owner 2026-11-28 (a flag energizer comes back: towersClock row,
  // TOWER_RESPAWN): 3497802444 -> 3197309912 (0xbe9349d8)
  assert.notEqual(h, 3197309912, "the STD sessionHash: flag energizer comes back");
  // owner 2026-11-28 (one ENTER Task 1: the cmd portalWrap, a closed exit
  // is the tunnel): 3197309912 -> 327390684 (0x138395dc)
  assert.notEqual(h, 327390684, "the STD sessionHash: portalWrap");
  // owner 2026-11-28 (one ENTER Task 3: the lobby layer and its states
  // myRoomNone / myRoomDone / myRoomLive gone): 327390684 -> 2498131856
  // (0x94e67790)
  assert.notEqual(h, 2498131856, "the STD sessionHash: no lobby layer");
  // owner 2026-11-29 ("само знамената": conquest.needPct, the check
  // dotsEnough): 2498131856 -> 1718022137
  assert.notEqual(h, 1718022137, "the STD sessionHash: conquest.needPct");
  // owner 2026-11-29 (the spawn shield: plugin spawn-shield, its layer,
  // state spawnClock and timers row): 1718022137 -> 1108240431
  assert.notEqual(h, 1108240431, "the STD sessionHash: spawn-shield");
  // panel COMMAND (new numbers in DEFAULTS; the numbers' hash is part of the
  // session hash): commands.range.default / guard.half (390f89e) 1108240431
  // -> 1249191917; commands.plan.* (0517bf3) -> 397980439; a plan value
  // (837af30) -> 78670251; commands.plan.routeR / routeFont (2240c44)
  // -> 403049970
  assert.notEqual(h, 403049970, "the STD sessionHash: command panel numbers");
  // panel COMMAND minors (4e4e5b0: commands.plan.routeCover and
  // commands.panel.syncWait came in): 403049970 -> 2712289239; review m2
  // (commands.panel.syncWait 2 -> 4 s): 2712289239 -> 1110964543
  assert.notEqual(h, 2712289239, "the STD sessionHash: routeCover / syncWait");
  // (faster game a4c8adb: hero 400 ms, ghosts 465 ms): 1110964543 -> 292300178
  // (relay.vacate, owner 2026-12-05: a maze never disappears): -> 1583855364
  // (relay.pauseHold, owner 2026-12-05: a locked phone no longer kills the visitor): -> 758103134
  assert.notEqual(h, 758103134, "the STD sessionHash: relay.pauseHold");
  // (relay.backFirst / relay.backMax, seat states Task 2: the way back): -> 709523234
  assert.notEqual(h, 709523234, "the STD sessionHash: relay.backFirst / backMax");
  // (relay.reopenGap, seat states Task 4: the reopen guard): -> 2556471660
  assert.notEqual(h, 2556471660, "the STD sessionHash: relay.reopenGap added");
  // (relay.lineKeep, seat states Task 5: the RESUMING line clears): -> 1930665836
  assert.notEqual(h, 1930665836, "the STD sessionHash: relay.lineKeep added");
  // (owner 2026-12-06: 20% faster — hero 333/7/212, ghosts 388/9/233): -> 4255129020
  assert.notEqual(h, 4255129020, "the STD sessionHash: 20% faster");
  // (owner 2026-12-06, "they don't chase you at all": sight 20, cycle 20 s with 4 s
  // scatter, search 40, the new ghosts.default.defendDistance 12 and the owned
  // state "defending"): -> 1173718779
  assert.notEqual(h, 1173718779, "the STD sessionHash: the ghosts hunt");
  // (owner 2026-12-06, one package at a time: the mission plugin's row
  // enterCell hero package runs takeFreeHanded, a carrier takes no second
  // package — an older page must not play with a newer one): -> 3570319030
  assert.notEqual(h, 3570319030, "the STD sessionHash: one package at a time");
  // (conquest.wonNotice, owner 2026-12-06: the win is a fading line, no stop): -> 649696049
  assert.notEqual(h, 649696049, "the STD sessionHash: conquest.wonNotice added");
  // (maze tempo numbers, spec 2026-12-06: the config section `tempo`, seven
  // new numbers in DEFAULTS): -> 380905010
  assert.notEqual(h, 380905010, "the STD sessionHash: maze tempo numbers");
  // (maze tempo, spec 2026-12-06: the plugin tempo, last — its layer, the
  // state tempoOn, the speed rows hero.pace / ghost.pace mulTempo, the cmd
  // key tempo): -> 392689020. A slider change never moves it.
  assert.notEqual(h, 392689020, "the STD sessionHash: the tempo plugin");
  // (owner 2026-12-06: tempo.cooldown 60 -> 20 s): -> 1941767201
  assert.notEqual(h, 1941767201, "the STD sessionHash: tempo.cooldown 20 s");
  // (merge of maze-tempo into main, 2026-12-06: both sides together): -> 3230653147
  assert.notEqual(h, 3230653147, "the STD sessionHash: tempo + delivery merged");
  // (owner 2026-12-06: the delivery ends on a goal cell — the mission's
  // state goalClock and its timers row world.tick goalCheck): -> 2353115044
  assert.notEqual(h, 2353115044, "the STD sessionHash: the delivery's goal cell");
  // (owner 2026-12-06: the flags alone take a maze — siege.needPct 0; a lost
  // flag turns the owner's ghosts on him — states ghostsObey, heroFriend,
  // ghostFriendSide, ghostFoeSide): -> 2596589072
  // (remote command Task 3: new numbers WORLDMAP_PULSE_MS, WORLDMAP_FRAME_PX —
  // the world map's frames; the numbers' hash is in the session hash): -> 940529044
  assert.notEqual(h, 2596589072, "the STD sessionHash: flags alone, ghosts revolt");
  assert.notEqual(h, 940529044, "the STD sessionHash: the world map frame numbers");
  // (remote command Task 7: new number PLAN_TOWER, commands.plan.tower —
  // the plan's tower size; in the numbers' hash): -> 772852753
  assert.notEqual(h, 772852753, "the STD sessionHash: the plan tower number");
  // (owner 2026-12-08: the event log's numbers EVENT_LOG_SHOW_MS,
  // EVENT_LOG_FADE_MS, EVENT_LOG_MAX, config eventLog; in the numbers' hash): -> 3480592059
  assert.equal(h, 3480592059, "the STD sessionHash: the event log numbers");
});

// artifacts T1 fix round 1: the plugin reading CATALOG.types (count, max),
// which are not numbers, carries the catalog's sum in its version, so a page
// and a relay with different artifacts.json rows never share a rules id
// (artifacts T7: the artifacts plugin; versionFor lives in catalog.js)
test("sessionHash changes when one catalog type value changes", async () => {
  const arts = (await import("../src/plugins/artifacts/index.js")).default;
  const { loadCatalog, CATALOG, versionFor } = await import("../src/plugins/artifacts/catalog.js");
  const ART = (await import("../src/config/artifacts.json", { with: { type: "json" } })).default;
  assert.equal(arts.version, versionFor(CATALOG));
  const j = JSON.parse(JSON.stringify(ART));
  j.types.bombs.max = 9;
  const h = Core.sessionHash(loadPlugins([arts]));
  const moved = Core.sessionHash(loadPlugins([{ ...arts, version: versionFor(loadCatalog(j)) }]));
  assert.notEqual(moved, h);
});

test("sessionHash changes when one number or one layer leaf changes", () => {
  const b = loadPlugins([mods, hunt]);
  const h = Core.sessionHash(b);
  const n = { ...DEFAULTS, GHOST_PACE: DEFAULTS.GHOST_PACE + DEFAULTS.GHOST_PACE };
  assert.notEqual(Core.sessionHash(b, n), h, "a number");
  const t = structuredClone(hunt.tables);
  t.speed.hunt.ghost.pace.push(["mul", "ghosts.hunt.speed"]);
  assert.notEqual(Core.sessionHash(loadPlugins([mods, huntWith(t)])), h, "a row added to a leaf");
  const u = structuredClone(hunt.tables);
  u.ghostTemplate.hunter.ghost.target = [["huntIntruder"], ["huntIntruder"]];
  assert.notEqual(Core.sessionHash(loadPlugins([mods, huntWith(u)])), h, "another leaf");
  // the base tables are in it too: an empty plugin list still has a machine
  assert.notEqual(Core.sessionHash(loadPlugins([])), Core.sessionHash(loadPlugins([mods])));
});

test("sessionHash stable across key order of layers and numbers", () => {
  const b = loadPlugins([mods, hunt]);
  const h = Core.sessionHash(b);
  assert.equal(Core.sessionHash(loadPlugins([mods, huntWith(reversed(hunt.tables))])), h, "layer keys");
  assert.equal(Core.sessionHash(b, reversed({ ...DEFAULTS })), h, "number keys");
});
