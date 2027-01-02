// maps.test.mjs — maps are data (2026-11-18): every world is built from a
// map. The symbol legend is config (src/config/maps.json), parseLayout reads
// it (an unknown symbol is a load error), createWorld requires opts.layout
// and refuses the generated maze's opts, and the node helper tools/maps.cjs
// loads a map by name (the default is a config value).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";

const require = createRequire(import.meta.url);
const Raw = await import("../src/core/index.js");
const MAPS = JSON.parse(fs.readFileSync(new URL("../src/config/maps.json", import.meta.url), "utf8"));
const { loadMap, mapName, mapFile, stripBom, oldCoreText } = require("../tools/maps.cjs");
const { readParams, byCode, roomMapOf, createShell } = await import("../src/app/shell.js");
const PAC = fs.readFileSync(new URL("../mazes/maze-28x31.txt", import.meta.url), "utf8");
// the map with every `from` symbol on its map lines (not the comments) made `to`
const swap = (text, from, to) =>
  text.split("\n").map(r => (r[0] === ";" ? r : r.replaceAll(from, to))).join("\n");

test("maps.json: the default map, the aliases and the legend", () => {
  assert.equal(MAPS.default, "maze-28x31");
  assert.deepEqual(MAPS.legend, { "#": "wall", ".": "dot", "o": "energizer", "-": "open",
    "P": "heroStart", "G": "ghostStart", "T": "tower", "@": "portal", "C": "gate" });
  for (const n of Object.values(MAPS.aliases))
    assert.ok(fs.existsSync(new URL("../mazes/" + n + ".txt", import.meta.url)), n);
});

// review M4: the sets a random pickup must avoid come from maps.json
// pickupSets (spawn.js PICKUP_SETS), and a random kind lands in one of them
test("maps.json pickupSets: every pickup kind's world set; the random pickups are among them", () => {
  // bombs spec: the bomb box is a pickup kind; economy Task 2: the package
  assert.deepEqual(MAPS.pickupSets, { dot: "dots", energizer: "energ", artifact: "artFloor", package: "parcels" });
  assert.equal(MAPS.pickups.artifact, "artFloor");
  for (const [kind, set] of Object.entries(MAPS.pickups))
    assert.equal(MAPS.pickupSets[kind], set, kind);
});

test("createWorld requires the map text", () => {
  assert.throws(() => Raw.createWorld({ seed: 1 }), /opts\.layout \(the map's text\) is required/);
  assert.throws(() => Raw.createWorld({ seed: 1, layout: 7 }), /opts\.layout/);
  assert.equal(Raw.createWorld({ seed: 1, layout: PAC }).COLS, 28);
});

test("createWorld refuses the generated maze's opts", () => {
  for (const k of ["cols", "rows", "density"])
    assert.throws(() => Raw.createWorld({ seed: 1, layout: PAC, [k]: 30 }),
      new RegExp(k + " belonged to the generated mazes"));
  assert.equal(Raw.DEF_COLS, undefined);
  assert.equal(Raw.DEF_ROWS, undefined);
});

test("parseLayout: an unknown symbol is a load error", () => {
  const bad = swap(PAC, "P", "X");
  assert.throws(() => Raw.parseLayout(bad), /map: unknown symbol "X" at \(\d+, \d+\)/);
  assert.throws(() => Raw.createWorld({ seed: 1, layout: bad }), /map: unknown symbol "X"/);
  // a legend kind the core does not know is an error too
  assert.throws(() => Raw.parseLayout(PAC, { ...MAPS.legend, "#": "lava" }),
    /legend kind "lava" of "#" is unknown/);
});

test("parseLayout: the legend gives each cell its kind", () => {
  const L = Raw.parseLayout(PAC);
  const n = (c) => [...PAC.split("\n").filter(r => r[0] !== ";").join("")].filter(x => x === c).length;
  assert.equal(L.dots.length, n("."));
  assert.equal(L.energ.length, n("o") + n("T"));
  assert.equal(L.towers.length, n("T"));
  assert.equal(L.pawns.length, n("P"));
  assert.equal(L.gsawns.length, n("G"));
  assert.equal(L.maze.filter(v => v === 0).length,
    n(".") + n("o") + n("-") + n("P") + n("G") + n("T"));
  // a map without a hero or a ghost start, or too small, is refused
  assert.throws(() => Raw.parseLayout(swap(PAC, "P", "-")), /map: no hero start/);
  assert.throws(() => Raw.parseLayout(swap(PAC, "G", "-")), /map: no ghost start/);
  assert.throws(() => Raw.parseLayout("#P.G\n"), /map: smaller than/);
});

// towers from T (maps are data): the map's T cells are the conquest towers
// (no placement rule: findTowers is gone); in classic a T cell is an
// energizer through the legend's tower row, the same as an o.
test("towers are the map's T cells; in classic a T is an energizer", () => {
  const T = [1003, 26003, 1027, 26027];          // the corner T cells, row by row
  const cq = Raw.createWorld({ seed: 4, mode: "conquest", layout: PAC, plugins: Raw.STD_PLUGINS });
  assert.deepEqual([...cq.towerCells], T);
  assert.deepEqual(cq.layerState.towers.list, T.map(key => ({ key, taken: false, holder: -1, back: -1 })));
  for (const k of T) assert.ok(cq.energ.has(k) && !cq.dots.has(k), "tower " + k + ": energizer, no dot");
  const cl = Raw.createWorld({ seed: 4, layout: PAC, plugins: Raw.STD_PLUGINS });
  const asO = Raw.createWorld({ seed: 4, layout: swap(PAC, "T", "o"), plugins: Raw.STD_PLUGINS });
  assert.deepEqual([...cl.energ].sort(), [...asO.energ].sort());
  cl.start(); asO.start();
  for (let t = 0; t < 600; t++){ cl.stepTick(); asO.stepTick(); }
  assert.equal(cl.tickHash(), asO.tickHash(), "classic: T plays as o");
});

test("tools/maps.cjs: loads a map by name or alias; none = the default", () => {
  assert.equal(mapName(), MAPS.default);
  assert.equal(mapName("weave"), "weave-50x70");
  assert.equal(loadMap(), PAC);
  assert.equal(loadMap("pacman"), PAC);
  assert.throws(() => loadMap("../config"), /map: bad name/);
  assert.throws(() => loadMap("no-such-map"), /map: no such map/);
});

// review M10: a map has exactly one hero start (P); a second is refused
test("parseLayout: more than one P is a load error", () => {
  let done = false;               // the first dot of the map lines -> a second P
  const two = PAC.split("\n").map(r => {
    if (done || r[0] === ";" || !r.includes(".")) return r;
    done = true; return r.replace(".", "P");
  }).join("\n");
  assert.ok(done);
  assert.throws(() => Raw.createWorld({ seed: 1, layout: two }), /map: more than one hero start/);
});

// review M7: one name rule (maps.json names) — the page (shell.js
// readParams) and the node loader the relay uses (tools/maps.cjs mapFile)
// take and refuse the same names and give the same file
test("map names: the page and the node loader share one rule", () => {
  const names = ["pacman", "weave", "Weave-50x70", " maze-28x31 ", "maze-28x31.txt",
                 "my.map", "old.lay", "28x31", "../config", "_src_farid", ".hidden",
                 "a/b", "x".repeat(33), "x".repeat(32)];
  for (const n of names){
    const page = readParams("?maze=" + encodeURIComponent(n)).file;
    let node = "";
    try { node = mapFile(n); } catch (e) { assert.match(e.message, /map: bad name/); }
    assert.equal(node, page, "the same file for " + JSON.stringify(n));
  }
  assert.equal(mapFile("my.map"), "my.map.txt", "a dotted name is a name");
  assert.equal(mapFile("old.lay"), "old.lay", "a .lay keeps its extension");
  assert.equal(loadMap("maze-28x31.txt"), PAC, "a declared .txt name loads");
});

// review M8: node drops a leading BOM as the browser's r.text() does
test("map text: a leading UTF-8 BOM is dropped, the map builds", () => {
  assert.equal(stripBom("\uFEFF" + PAC), PAC);
  assert.equal(stripBom(PAC), PAC);
  const w = Raw.createWorld({ seed: 1, layout: stripBom("\uFEFF" + PAC) });
  assert.ok(w, "the world builds on the BOM map's text");
  assert.throws(() => Raw.createWorld({ seed: 1, layout: "\uFEFF" + PAC }), "without the strip it is refused");
});

// the old core (legacy-core.js, frozen) knows no T: whatever feeds it a map
// file passes oldCoreText, so it sees its corner energizers as before
test("tools/maps.cjs oldCoreText: the old core gets T as o, comments kept", () => {
  const old = oldCoreText(PAC);
  const lines = (t) => t.split("\n");
  assert.ok(lines(old).every((r, i) => (r[0] === ";" ? r === lines(PAC)[i] : !r.includes("T"))));
  assert.equal(old, swap(PAC, "T", "o"));
  const OldCore = require("../legacy-core.js");
  assert.equal(OldCore.createWorld({ seed: 5, layout: old }).energ.size, 4, "the 4 corner energizers");
  assert.equal(OldCore.createWorld({ seed: 5, layout: PAC }).energ.size, 0, "raw T: walls to the old core");
});

// world-map Task 12 (fix of concern 1): an entry by code (join / watch) is
// built on the room's own map, which /rooms names; any other pick keeps its
// map (a portal's square form, MY MAZE's home form, solo's URL map)
test("an entry by code takes the room's map from the rooms list", () => {
  const rows = [{ code: "MAZE-AAAA0000", kind: "owned", map: "maze-28x31-portals" },
                { code: "ROOM-1", name: "x", players: 1, N: 4, map: "weave-50x70.txt" },
                { code: "ROOM-2", name: "y", players: 1, N: 4 }];
  assert.equal(byCode({ kind: "join", code: "X" }), true);
  assert.equal(byCode({ kind: "watch", code: "X" }), true);
  for (const kind of ["maze", "solo", "create"]) assert.equal(byCode({ kind, code: "X" }), false, kind);
  assert.equal(byCode({ kind: "join", code: "X", map: "weave" }), false, "a portal's join has its map");
  assert.equal(roomMapOf({ kind: "watch", code: "MAZE-AAAA0000", mode: "conquest" }, rows), "maze-28x31-portals");
  assert.equal(roomMapOf({ kind: "join", code: "ROOM-1@4" }, rows), "weave-50x70.txt", "the code's seat tail");
  assert.equal(roomMapOf({ kind: "join", code: "ROOM-2" }, rows), undefined, "no map: the URL's");
  assert.equal(roomMapOf({ kind: "join", code: "NOPE" }, rows), undefined, "not listed: the URL's");
  assert.equal(roomMapOf({ kind: "join", code: "ROOM-1" }, null), undefined, "no list: the URL's");
  assert.equal(roomMapOf({ kind: "join", code: "ROOM-1", map: "a" }, rows), "a", "a pick's own map wins");
  assert.equal(roomMapOf({ kind: "create", code: "ROOM-1" }, rows), undefined, "a create is not by code");
});

// Final fix 3: a starter or grey square's room is not in /rooms, so the
// page asks the relay for that one code's map (/room-map) and roomMapOf
// reads the answer as a one-row list; a failed request = the URL's map
test("an entry by code asks the relay for an unlisted room's map", async () => {
  const shell = createShell({ fnv1a: () => 1, search: "", cid: "c" });
  const asked = [];
  const ok = async (url) => { asked.push(url);
    return { ok: true, json: async () => ({ code: "MAZE-00000001", map: "weave-50x70" }) }; };
  const pick = { kind: "join", code: "MAZE-00000001@2" };
  const rows = await shell.fetchRoomMap(ok, pick.code);
  assert.deepEqual(asked, ["/room-map?code=MAZE-00000001"], "one request, the seat tail dropped");
  assert.equal(roomMapOf(pick, rows), "weave-50x70", "a starter's form, not the URL's map");
  const none = async () => ({ ok: true, json: async () => ({ code: "MAZE-00000001" }) });
  assert.equal(roomMapOf(pick, await shell.fetchRoomMap(none, pick.code)), undefined, "no map: the URL's");
  const down = async () => { throw new Error("offline"); };
  assert.equal(await shell.fetchRoomMap(down, pick.code), null, "a failed request: no list");
  const bad = async () => ({ ok: false, status: 404, json: async () => ({}) });
  assert.equal(await shell.fetchRoomMap(bad, pick.code), null);
});

// owner 2026-12-13: an old map name (maps.json renamed) still loads, never listed as an alias
test("an old map name loads its map now", () => {
  for (const [old, now] of Object.entries(MAPS.renamed)) assert.equal(loadMap(old), loadMap(now), old);
});

// owner 2026-12-13: a record keeps its map as the page sent it, with the
// extension too ("pacman-28x31-portals.txt") — the old name still loads
test("an old map name with its extension loads its map now", () => {
  const ext = MAPS.names.ext;
  for (const [old, now] of Object.entries(MAPS.renamed)) {
    assert.equal(loadMap(old + ext), loadMap(now), old + ext);
    assert.equal(mapFile(old + ext), mapFile(now), old + ext);
    assert.equal(readParams("?maze=" + old + ext).map, mapFile(now), "page " + old + ext);
  }
});
