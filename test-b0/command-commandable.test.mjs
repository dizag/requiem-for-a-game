// command-commandable.test.mjs — owner 2026-12-13 (spec
// 2026-12-13-ghost-control-when-occupied-design): ghost control only where
// someone is. A maze is commandable when it is mine AND (my hero is in it OR
// its square has attackers > 0). Otherwise no panel, and the world map says why.
import { test } from "node:test";
import assert from "node:assert/strict";
import { commandable } from "../src/app/command/commandable.js";
import { CommandTarget } from "../src/app/command/command-target.js";
import { AttackBook } from "../src/app/command/attack-book.js";
import { mapModel } from "../src/app/worldmap/model.js";
import { t, setLang } from "../src/lang/index.js";

const mine = new Set(["H", "A", "B"]);
const ctx = (curCode, attackers = {}) => ({ isMine: (c) => mine.has(c), curCode, attackersOf: (c) => attackers[c] || 0 });

test("commandable: mine with my hero in it", () => {
  assert.equal(commandable("H", ctx("H")), true);
});
test("commandable: mine, empty, my hero elsewhere -> false", () => {
  assert.equal(commandable("A", ctx("H")), false);
  assert.equal(commandable("A", ctx("", { A: 0 })), false);
});
test("commandable: mine with attackers, my hero elsewhere", () => {
  assert.equal(commandable("A", ctx("H", { A: 1 })), true);
  assert.equal(commandable("A", ctx("", { A: 3 })), true);
});
test("commandable: not mine never, also with my hero or attackers there", () => {
  assert.equal(commandable("Z", ctx("Z", { Z: 2 })), false);
});
test("commandable: no code -> false", () => {
  assert.equal(commandable("", ctx("")), false);
  assert.equal(commandable(undefined, ctx("")), false);
});

// ---- CommandTarget consumes the rule ----
function fakes({ cur = "H", home = "H", auto = false } = {}){
  const log = { opens: 0, sideOpen: [], sideClose: 0, views: 0 };
  let open = false;
  const panel = {
    update(){}, reset(){ open = false; }, openWhenOwned(){ log.opens++; }, onIntent(){},
    isOpen: () => open, ownsView: () => false, setOpen(b){ open = b; },
  };
  let code = "";
  const side = {
    code: () => code,
    open(c){ code = c; log.sideOpen.push(c); return Promise.resolve(); },
    close(){ code = ""; log.sideClose++; },
    input: { emit: () => 1 },
  };
  const state = { curCode: cur, homeCode: home, isMine: (c) => mine.has(c) };
  const book = new AttackBook();
  const t = new CommandTarget({ panel, side, state, auto, attackersOf: (c) => book.count(c),
                                onView: () => { log.views++; } });
  book.onChange(() => t.recheck());
  return { t, panel, side, state, book, log };
}

test("AttackBook.count: the attackers of a code, 0 when none", () => {
  const b = new AttackBook();
  b.note("A", 2);
  assert.equal(b.count("A"), 2);
  assert.equal(b.count("B"), 0);
});

test("picking my empty maze opens no side commander and sets the note", () => {
  const { t, log } = fakes();
  t.pick("A");
  assert.deepEqual(log.sideOpen, []);
  assert.equal(log.opens, 0);
  assert.equal(t.viewing(), "");
  assert.equal(t.note(), "map.noOne");
  assert.ok(log.views >= 1, "the map redraws with the note");
});

test("an attacker arrives in the picked empty maze: it becomes commandable, the note goes", () => {
  const { t, book, log } = fakes();
  t.pick("A");
  book.fromMap({ t: "map", squares: [{ whose: "mine", code: "A", attackers: 1 }] });
  assert.deepEqual(log.sideOpen, ["A"]);
  assert.equal(t.viewing(), "A");
  assert.equal(t.note(), null);
});

test("the last attacker leaves, me elsewhere: the side closes and the note is back", () => {
  const { t, book, log } = fakes();
  book.note("A", 1);
  t.pick("A");
  assert.deepEqual(log.sideOpen, ["A"]);
  const views = log.views;
  book.fromMap({ t: "map", squares: [{ whose: "mine", code: "A", attackers: 0 }] });
  assert.equal(log.sideClose, 1);
  assert.equal(t.viewing(), "");
  assert.equal(t.note(), "map.noOne");
  assert.ok(log.views > views);
});

test("a pick of a commandable maze clears an earlier note", () => {
  const { t, book } = fakes();
  t.pick("A");
  book.note("B", 1);
  t.pick("B");
  assert.equal(t.note(), null);
});

test("my hero walks into the empty maze I picked: the note goes, the panel follows", () => {
  const { t, state, log } = fakes();
  t.mainUpdate("mainH", {});
  t.pick("A");
  state.curCode = "A";
  t.mainUpdate("mainA", {});
  assert.equal(t.note(), null);
  assert.equal(log.opens, 1);
});

test("auto-open never opens on a non-commandable maze", () => {
  const off = fakes({ cur: "X", auto: true });       // home H empty, my hero away
  off.t.mainUpdate("main", {});
  assert.deepEqual(off.log.sideOpen, []);
  assert.equal(off.log.opens, 0);
  assert.equal(off.t.note(), null, "auto-open never sets the note");
  off.book.note("H", 1);                              // an invader at home
  off.t.mainUpdate("main", {});
  assert.deepEqual(off.log.sideOpen, ["H"]);
});

test("my hero in my own maze shows the panel", () => {
  const { t, panel, log } = fakes({ auto: true });
  t.mainUpdate("main", {});
  assert.equal(log.opens, 1);
  panel.setOpen(true);
  assert.equal(t.viewing(), "H");
  assert.equal(t.note(), null);
});

// ---- the world map: a note key in the model, its text from lang ----
test("mapModel carries marks.note (a lang key) or null", () => {
  assert.equal(mapModel({ t: "map", squares: [] }).note, null);
  assert.equal(mapModel({ t: "map", squares: [] }, null, { attacked: new Set(), viewing: "", note: "map.noOne" }).note, "map.noOne");
});

test("map.noOne: the owner's en and bg text", () => {
  setLang("en");
  assert.equal(t("map.noOne"), "No one is in this maze — ghost control opens when someone comes in.");
  setLang("bg");
  try {
    assert.equal(t("map.noOne"), "В този лабиринт няма никой — управлението на духовете се включва, щом някой влезе.");
  } finally { setLang("en"); }
});

test("the view shows the note from the template's [data-map-note], hidden without one", async () => {
  const { createWorldMapView } = await import("../src/app/worldmap/view.js");
  const note = { hidden: true, textContent: "" };
  const canvas = { width: 0, height: 0, parentElement: null, addEventListener(){},
                   getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }) };
  const el = { querySelectorAll: () => [], querySelector: (s) => (s === "[data-map-note]" ? note : canvas) };
  const doc = { getElementById: () => ({ content: { firstElementChild: { cloneNode: () => el } } }), defaultView: null };
  const root = { ownerDocument: doc, hidden: false, replaceChildren(){} };
  const v = createWorldMapView({ root }, { cellPx: 10, palette: {}, raf: () => 0, now: () => 0 });
  setLang("en");
  v.render({ cells: [], bounds: { x0: 0, y0: 0, x1: -1, y1: -1 }, note: "map.noOne" });
  assert.equal(note.hidden, false);
  assert.equal(note.textContent, t("map.noOne"));
  v.render({ cells: [], bounds: { x0: 0, y0: 0, x1: -1, y1: -1 }, note: null });
  assert.equal(note.hidden, true);
  assert.equal(note.textContent, "");
});

test("the CommandWiring's marks carry the note for the map", async () => {
  const { CommandWiring } = await import("../src/app/command/wiring.js");
  const panel = { update(){}, reset(){}, openWhenOwned(){}, onIntent(){}, isOpen: () => false };
  const state = { curCode: "H", homeCode: "H", isMine: (c) => mine.has(c) };
  const w = new CommandWiring({ panel, state, shell: { cid: "C", layoutOf: async () => null }, fetch: () => null,
    relay: {}, createRelayNet: () => ({ close(){} }), core: {}, worldMaker: () => () => null, registry: {},
    replay: () => ({}), createLoop: () => ({ start: () => Promise.resolve(), stop(){} }) });
  w.target.pick("A");
  assert.equal(w.marks().note, "map.noOne");
  w.book.note("A", 1);
  assert.equal(w.marks().note, null, "the wiring rechecks on a book change");
  assert.equal(w.marks().viewing, "A");
});

// the map pick while I watch: an empty maze of mine is no watch jump either
test("mapPickWatch: watching, a pick of my non-commandable maze -> no move (the note instead)", async () => {
  const { mapPickWatch } = await import("../src/app/worldmap/map-pick.js");
  const at = { watching: true, curCode: "H", commandable: (c) => c === "B" };
  assert.equal(mapPickWatch(at, "A"), null);
  assert.deepEqual(mapPickWatch(at, "B"), { kind: "watch", code: "B", mode: "conquest" });
});
