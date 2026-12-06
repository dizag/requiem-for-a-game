// admin-world-map.test.mjs — admin world map Task 3: the admin page's world
// map controller (src/app/admin/world-map.js) with a fake view: the map is
// shown at once, every push renders, the watched square is framed, a click
// on a taken or busy square picks it, a free quiet one does nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAdminWorldMap } from "../src/app/admin/world-map.js";

const PX = 10;
const msg = { t: "adminMap", squares: [
  { x: 0, y: 0, whose: "foreign", label: "Ann", home: { x: 0, y: 0 }, tempo: 100, code: "A", busy: false },
  { x: 1, y: 0, whose: "empty", label: "", home: null, tempo: 100, code: "F", busy: true },
  { x: 2, y: 0, whose: "empty", label: "", home: null, tempo: 100, code: "Q", busy: false },
] };
const make = () => {
  const seen = { renders: [], shown: [], picks: [] };
  const view = { render: (m) => seen.renders.push(m), show: (o) => seen.shown.push(o) };
  const map = createAdminWorldMap({ view, cellPx: PX, onPick: (sq) => seen.picks.push(sq.code) });
  return { map, seen };
};

test("the map is shown from the start; a push renders every square", () => {
  const { map, seen } = make();
  assert.deepEqual(seen.shown, [true]);
  map.onMap(msg);
  assert.equal(seen.renders.length, 1);
  assert.equal(seen.renders[0].cells.length, 3);
  assert.equal(map.last(), msg);
  assert.equal(map.empty(), false);
});

test("a message that is not the admin map is ignored; an empty one is empty", () => {
  const { map, seen } = make();
  map.onMap({ t: "map", squares: [] });
  assert.equal(seen.renders.length, 0);
  map.onMap({ t: "adminMap", squares: [] });
  assert.equal(map.empty(), true);
});

test("watched(code) frames that square and renders again", () => {
  const { map, seen } = make();
  map.onMap(msg);
  map.watched("A");
  const cell = seen.renders.at(-1).cells.find((c) => c.code === "A");
  assert.equal(cell.viewing, true);
  map.watched("");
  assert.equal(seen.renders.at(-1).cells.find((c) => c.code === "A").viewing, false);
});

test("pick: a taken or busy square -> onPick(square); a free quiet one, a gap or no map: nothing", () => {
  const { map, seen } = make();
  map.pick(5, 5);                       // no map yet
  map.onMap(msg);
  map.pick(5, 5);                       // A: taken
  map.pick(15, 5);                      // F: busy
  map.pick(25, 5);                      // Q: free, quiet
  map.pick(5, 500);                     // outside
  assert.deepEqual(seen.picks, ["A", "F"]);
});

// ---- the watch's square card (src/app/admin/watch-card.js) with a fake card view ----
import { createWatchCard } from "../src/app/admin/watch-card.js";

const fakeCard = () => {
  const got = { square: [], maze: [], live: [], cleared: 0 };
  return { got, card: { square: (rows, note) => got.square.push({ rows, note }), maze: (rows) => got.maze.push(rows),
                        live: (rows) => got.live.push(rows), clear: () => got.cleared++ } };
};
const FACTS = { cols: 2, rows: 3, towers: 0, portals: 0, dots: 4, energizerCells: 0, heroSeats: 3, ghosts: 4 };

test("watch card: open fills square and maze; a map push refreshes the square; live rows; close clears", () => {
  const { got, card } = fakeCard();
  const wc = createWatchCard({ card, factsOf: (layout) => (layout === "L" ? FACTS : null) });
  wc.open("A", "L", msg);
  assert.equal(got.square[0].note, "");
  assert.equal(got.square[0].rows.find((r) => r.key === "admin.square.code").value, "A");
  assert.equal(got.maze[0].at(-1).value, 4, "the map's ghosts when the square has none");
  wc.map({ t: "adminMap", squares: [{ ...msg.squares[0], label: "Bea" }] });
  assert.equal(got.square[1].rows.find((r) => r.key === "admin.square.owner").value, "Bea");
  wc.live({ dots: [1], ghosts: [], heroes: [] }, [], "running");
  assert.equal(got.live[0][1].value, 1);
  wc.close();
  assert.equal(got.cleared, 1);
  wc.map(msg);
  wc.live({ dots: [], ghosts: [], heroes: [] }, [], "running");
  assert.equal(got.square.length, 2, "closed: no more rows");
  assert.equal(got.live.length, 1);
});

test("watch card: a room not on a square says so; a map that does not build gives ghosts only", () => {
  const { got, card } = fakeCard();
  const wc = createWatchCard({ card, factsOf: () => { throw new Error("bad map"); } });
  wc.open("NOPE", "X", msg);
  assert.deepEqual(got.square[0], { rows: [], note: "admin.card.noSquare" });
  assert.deepEqual(got.maze[0], [{ key: "admin.square.ghosts", value: null }]);
});

// ---- admin.html carries the markup the map and the card clone ----
import fs from "node:fs";
import en from "../src/lang/en/admin.js";

test("admin.html: the world section, the map template, the card template and its places", () => {
  const html = fs.readFileSync(new URL("../admin.html", import.meta.url), "utf8");
  for (const re of [/<section id="world"/, /id="worldMap"/, /<template id="tpl-worldmap">[^]*?<canvas/,
                    /<template id="admSquareTpl">/, /data-f="square"/, /data-f="maze"/, /data-f="live"/,
                    /id="squareCard"/, /data-t="admin.world.legend"/])
    assert.match(html, re);
  for (const k of html.match(/data-t="admin\.(world|card)\.[^"]+"/g)) {
    const key = k.slice(8, -1);
    assert.ok(Object.hasOwn(en, key), "text for " + key);
  }
  assert.ok(html.indexOf('id="world"') < html.indexOf('id="rooms"'), "the map is above the rooms");
  // owner 2026-12-06: the small world map and the watched maze side by side
  assert.match(html, /<div class="duo"><div id="worldMap"><\/div>\s*<div id="watch" hidden>/);
});
