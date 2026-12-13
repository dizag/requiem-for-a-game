// command-target.test.mjs — remote-command Task 5: who feeds the COMMAND
// panel. My own game (the main loop) or the side commander of a maze picked
// on the world map; the panel's orders go to the one it shows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CommandTarget } from "../src/app/command/command-target.js";
import { AttackBook } from "../src/app/command/attack-book.js";

// owner 2026-12-13: only a maze where someone is may be commanded
// (commandable.js); these mazes of mine have an attacker in them
function fakes({ cur = "H", home = "H", mine = ["H", "A", "B"], attacked = { H: 1, A: 1, B: 1 } } = {}){
  const log = { updates: [], resets: 0, opens: 0, sideOpen: [], sideClose: 0, sideEmit: [], views: 0 };
  let open = false, owned = false, cb = null;
  const panel = {
    update: (v, info) => log.updates.push(v),
    reset(){ log.resets++; open = false; },
    openWhenOwned(){ log.opens++; },
    onIntent(f){ cb = f; },
    isOpen: () => open,
    ownsView: () => owned,                 // the last View is my owned maze
    setOwned(b){ owned = b; },
    press: (it) => cb(it),                 // the test's "a button pressed"
    setOpen(b){ open = b; },
  };
  let code = "";
  const side = {
    code: () => code,
    open(c){ code = c; log.sideOpen.push(c); return Promise.resolve(); },
    close(){ code = ""; log.sideClose++; },
    input: { emit: (it) => { log.sideEmit.push(it); return 7; } },
  };
  const state = { curCode: cur, homeCode: home, mine: new Set(mine), isMine(c){ return this.mine.has(c); } };
  const attackersOf = (c) => attacked[c] || 0;
  const t = new CommandTarget({ panel, side, state, attackersOf, onView: () => { log.views++; } });
  return { t, panel, side, state, log, attackersOf };
}

test("pick(A), mine and not here: side opens A, the panel resets and opens on its frames", () => {
  const { t, log } = fakes();
  t.pick("A");
  assert.deepEqual(log.sideOpen, ["A"]);
  assert.equal(log.resets, 1);
  assert.equal(log.opens, 1);
  assert.equal(t.viewing(), "A");
});
test("with a side: main frames do not reach the panel, side frames do", () => {
  const { t, log } = fakes();
  t.pick("A");
  t.mainUpdate("main", {});
  assert.deepEqual(log.updates, []);
  t.sideUpdate("side", {});
  assert.deepEqual(log.updates, ["side"]);
});
test("pick(the maze I am in): side closes, main frames reach the panel again", () => {
  const { t, log } = fakes();
  t.pick("A");
  t.pick("H");
  assert.equal(log.sideClose, 1);
  assert.equal(log.opens, 2);
  t.mainUpdate("main", {});
  assert.deepEqual(log.updates, ["main"]);
});
test("a code not mine: nothing", () => {
  const { t, log } = fakes();
  t.pick("Z");
  assert.deepEqual(log.sideOpen, []);
  assert.equal(log.resets, 0);
});
test("Review Focus 2: my hero walks into the maze the side watches -> the side closes, the panel stays on it", () => {
  const { t, state, log } = fakes();
  t.pick("A");
  state.curCode = "A";
  t.mainUpdate("main", {});
  assert.equal(log.sideClose, 1);
  assert.equal(log.resets, 2);
  assert.equal(log.opens, 2, "fix round 1: open again, now on the main loop's frames");
  assert.deepEqual(log.updates, ["main"], "the panel is the main loop's again");
});
test("the opening gap: side.code() still empty -> main frames and orders stay off the main loop", () => {
  const { t, panel, side, log } = fakes();
  side.open = (c) => { log.sideOpen.push(c); return new Promise(() => {}); };   // never loads, code() stays ""
  const main = [];
  t.mainInput.onIntent((it) => { main.push(it); return 3; });
  t.pick("A");
  assert.equal(side.code(), "");
  t.mainUpdate("main", {});
  assert.deepEqual(log.updates, []);
  assert.equal(panel.press({ k: "cmd", c: 1 }), 7);
  assert.deepEqual(log.sideEmit, [{ k: "cmd", c: 1 }]);
  assert.deepEqual(main, []);
  assert.equal(t.viewing(), "A");
});
test("Review Focus 1: gone(A) resets the panel; the next main frame reaches it", () => {
  const { t, log } = fakes();
  t.pick("A");
  t.gone("A");
  assert.equal(log.resets, 2);
  assert.equal(t.viewing(), "");
  t.mainUpdate("main", {});
  assert.deepEqual(log.updates, ["main"]);
});
test("gone of another code than the watched one: nothing", () => {
  const { t, log } = fakes();
  t.pick("A");
  t.gone("B");
  assert.equal(log.resets, 1);
  assert.equal(t.viewing(), "A");
});
test("an order from the panel: to the side only while there is one, else to the main loop only", () => {
  const { t, panel, log } = fakes();
  const main = [];
  t.mainInput.onIntent((it) => { main.push(it); return 3; });
  assert.equal(panel.press({ k: "cmd", c: 1 }), 3);
  assert.deepEqual(main, [{ k: "cmd", c: 1 }]);
  assert.deepEqual(log.sideEmit, []);
  t.pick("A");
  assert.equal(panel.press({ k: "cmd", c: 2 }), 7);
  assert.deepEqual(log.sideEmit, [{ k: "cmd", c: 2 }]);
  assert.equal(main.length, 1);
  t.mainInput.dispose();
  t.pick("H");
  assert.equal(panel.press({ k: "cmd", c: 3 }), false, "no loop: not accepted (the shared IntentInput)");
});
test("want() with nothing picked yet: pick(homeCode)", () => {
  const { t, log } = fakes({ cur: "X", home: "A" });
  t.want();
  assert.deepEqual(log.sideOpen, ["A"]);
});
test("want() after a pick: the last picked maze again", () => {
  const { t, log } = fakes({ cur: "X" });
  t.pick("B"); t.gone("B");
  t.want();
  assert.deepEqual(log.sideOpen, ["B", "B"]);
});
test("jumpAlert: an empty book does nothing; else the last attacked maze", () => {
  const { t, log } = fakes();
  const book = new AttackBook();
  t.jumpAlert(book);
  assert.deepEqual(log.sideOpen, []);
  book.note("B", 2);
  t.jumpAlert(book);
  assert.deepEqual(log.sideOpen, ["B"]);
});
test("viewing(): the maze I am in while the panel is open on it, else nothing", () => {
  const { t, panel } = fakes();
  assert.equal(t.viewing(), "");
  panel.setOpen(true);
  assert.equal(t.viewing(), "H");
});
test("a change of viewing() says onView (the world map redraws)", () => {
  const { t, log } = fakes();
  t.pick("A");
  const after = log.views;
  assert.ok(after >= 1);
  t.sideUpdate("side", {});
  assert.equal(log.views, after, "no change, no redraw");
  t.gone("A");
  assert.equal(log.views, after + 1);
});
test("closing the panel while it shows a side maze closes the side", () => {
  const { t, log } = fakes();
  t.pick("A");
  t.closed();
  assert.equal(log.sideClose, 1);
  assert.equal(t.viewing(), "");
});
test("mainOpen(): the main maze's orders are drawn only while the panel shows it", () => {
  const { t, panel } = fakes();
  panel.setOpen(true);
  assert.equal(t.mainOpen(), true);
  t.pick("A"); panel.setOpen(true);
  assert.equal(t.mainOpen(), false);
});

// ---- the wiring: a pick dials the side socket and builds its loop ----
import { CommandWiring } from "../src/app/command/wiring.js";
import { SIDE_RENDER } from "../src/app/command/side-command.js";
import { worldMaker } from "../src/app/rules.js";

test("CommandWiring: pick(A) dials A as a watcher on the page's relay, its loop has the side input only", async () => {
  const dialed = [], loops = [];
  const panel = { update(){}, reset(){}, openWhenOwned(){}, onIntent(){}, isOpen: () => false };
  const state = { curCode: "H", homeCode: "H", isMine: (c) => c === "A" || c === "H" };
  const core = { createWorld: (o) => o, pluginsFor: (p) => p };
  const w = new CommandWiring({
    panel, state, shell: { cid: "CID1", layoutOf: async (f, code) => "LAYOUT-" + code }, fetch: () => null,
    relay: { url: "ws://x/room", rulesHex: "ab", plugins: [] },
    createRelayNet: (o) => { dialed.push(o); return { close(){} }; },
    core, worldMaker, registry: {}, replay: () => ({ ok: true }),
    createLoop: (o) => { loops.push(o); return { start: () => Promise.resolve(), stop(){} }; },
  });
  w.book.note("A", 1);                    // someone is in A: it may be commanded
  w.target.pick("A");
  await new Promise((r) => setImmediate(r));
  assert.equal(dialed.length, 1);
  assert.equal(dialed[0].url, "ws://x/room");
  assert.equal(dialed[0].id, "CID1");
  assert.equal(dialed[0].warm, null);
  const o = loops[0];
  assert.deepEqual(o.room, { code: "A", opts: { watch: true, mode: "conquest" } });
  assert.deepEqual(o.inputs, [w.side.input]);
  assert.equal(o.render, SIDE_RENDER);
  assert.equal(o.makeWorld(5, 1, {}).layout, "LAYOUT-A");
  assert.deepEqual(w.marks(), { attacked: new Set(["A"]), viewing: "A", note: null });
});
// owner 2026-12-06: the side watcher stays while my hero goes to the lobby
// or into another maze; only the panel's CLOSE, a lost maze or my hero
// walking into the watched maze close it
test("the hero goes to the lobby, then into another maze: the side stays on A", () => {
  const { t, state, log } = fakes();
  t.pick("A");
  state.curCode = "";                     // the lobby: no main frames at all
  t.sideUpdate("side1", {});
  state.curCode = "X";                    // another player's maze
  t.mainUpdate("mainX", {});
  t.sideUpdate("side2", {});
  assert.equal(log.sideClose, 0);
  assert.equal(t.viewing(), "A");
  assert.deepEqual(log.updates, ["side1", "side2"]);
});

// owner 2026-12-06: the panel opens by itself, until the player closes it
function autoFakes(o){
  const f = fakes(o);
  const t = new CommandTarget({ panel: f.panel, side: f.side, state: f.state, attackersOf: f.attackersOf, auto: true });
  return { ...f, t };
}
test("auto: in my maze the panel opens by itself; off it, my home maze as a side", () => {
  const a = autoFakes();
  a.t.mainUpdate("main", {});
  assert.equal(a.log.opens, 1);
  assert.deepEqual(a.log.sideOpen, []);
  const b = autoFakes({ cur: "X" });
  b.t.mainUpdate("main", {});
  assert.deepEqual(b.log.sideOpen, ["H"]);
});
test("auto: the player's close stops it; a pick on the map turns it on again", () => {
  const a = autoFakes({ cur: "X" });
  a.t.mainUpdate("main", {});
  a.t.closed(true);
  a.t.mainUpdate("main", {});
  assert.deepEqual(a.log.sideOpen, ["H"], "no reopen after the player's close");
  a.t.pick("A");
  a.t.closed(false);                       // a frame's close: auto stays
  a.t.mainUpdate("main", {});
  assert.deepEqual(a.log.sideOpen, ["H", "A", "A"]);
});
test("auto: a lost side stops it (no redial every frame)", () => {
  const a = autoFakes({ cur: "X" });
  a.t.mainUpdate("main", {});
  a.t.gone("H");
  a.t.mainUpdate("main", {});
  assert.deepEqual(a.log.sideOpen, ["H"]);
});
// ?dev=visit: a local maze has no room code ("" is in no list of mine);
// its own View says whether I own it
test("auto: a local maze (no code) I own opens the panel, not a side", () => {
  const a = autoFakes({ cur: "" });
  a.panel.setOwned(true);
  a.t.mainUpdate("main", {});
  assert.equal(a.log.opens, 1);
  assert.deepEqual(a.log.sideOpen, []);
});
test("auto: a local maze (no code) not mine: my home maze as a side, as before", () => {
  const a = autoFakes({ cur: "" });
  a.t.mainUpdate("main", {});
  assert.equal(a.log.opens, 1);
  assert.deepEqual(a.log.sideOpen, ["H"]);
});
test("without auto (the default) nothing opens by itself", () => {
  const a = fakes({ cur: "X" });
  a.t.mainUpdate("main", {});
  assert.equal(a.log.opens, 0);
  assert.deepEqual(a.log.sideOpen, []);
});

// owner 2026-12-06: the white frame stayed on A after a hop into B — my hero
// coming into another maze of mine takes the panel (and the frame) along
test("my hero comes into another maze of mine (B) while the side shows A: the panel follows to B", () => {
  const { t, panel, state, log } = fakes();
  t.mainUpdate("mainH", {});                // my hero plays in H
  t.pick("A");
  state.curCode = "B";
  t.mainUpdate("mainB", {});
  assert.equal(log.sideClose, 1);
  assert.equal(log.opens, 2);
  assert.deepEqual(log.updates, ["mainH", "mainB"]);
  panel.setOpen(true);
  assert.equal(t.viewing(), "B");
});
test("a pick of A while I stay in B still shows A (only the hop moves the panel)", () => {
  const { t, state, log } = fakes({ cur: "B" });
  t.mainUpdate("mainB", {});
  t.pick("A");
  t.mainUpdate("mainB2", {});
  assert.equal(log.sideClose, 0);
  assert.equal(t.viewing(), "A");
});
