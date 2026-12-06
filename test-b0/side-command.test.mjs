// side-command.test.mjs — remote-command Task 4: the side commander (a
// second socket that watches one of my mazes beside my own game) and the
// shell's layoutOf (a room's map text without touching the shell's own).
import { test } from "node:test";
import assert from "node:assert/strict";
import { SideCommand, SIDE_RENDER } from "../src/app/command/side-command.js";
import { createShell } from "../src/app/shell.js";

// fakes: a net that records leave, a loop whose start can refuse
function fakes({ refuse = false } = {}){
  const log = { dialed: [], made: [], gone: [], frames: [], nets: [], loops: [] };
  const deps = {
    dial: (code) => {
      const net = { code, left: 0, leave(){ this.left++; return true; } };
      log.dialed.push(code); log.nets.push(net);
      return net;
    },
    layoutOf: async (code) => "LAYOUT-" + code,
    makeLoop: (o) => {
      log.made.push(o);
      const loop = { stopped: 0, start: () => (refuse ? Promise.reject(new Error("refused")) : Promise.resolve({})),
                     stop(){ this.stopped++; } };
      log.loops.push(loop);
      return loop;
    },
    onFrame: (v, info) => log.frames.push([v, info]),
    onGone: (code) => log.gone.push(code),
    doc: { hidden: false },
  };
  return { deps, log };
}

test("open dials the code as a watcher, with the side maze's layout", async () => {
  const { deps, log } = fakes();
  const sc = new SideCommand(deps);
  assert.equal(sc.code(), "");
  await sc.open("A");
  assert.deepEqual(log.dialed, ["A"]);
  const o = log.made[0];
  assert.equal(o.room.code, "A");
  assert.equal(o.room.opts.watch, true);
  assert.equal(o.room.opts.mode, "conquest");
  assert.equal(o.layout, "LAYOUT-A");
  assert.equal(o.input, sc.input);
  assert.equal(sc.code(), "A");
});

test("a second open closes the first", async () => {
  const { deps, log } = fakes();
  const sc = new SideCommand(deps);
  await sc.open("A");
  await sc.open("B");
  assert.equal(log.nets[0].left, 1, "A's net left");
  assert.equal(log.loops[0].stopped, 1, "A's loop stopped");
  assert.equal(sc.code(), "B");
  assert.deepEqual(log.gone, [], "a close by the page is not a loss");
});

test("a refused start closes and reports gone", async () => {
  const { deps, log } = fakes({ refuse: true });
  const sc = new SideCommand(deps);
  await sc.open("A");
  assert.equal(sc.code(), "");
  assert.deepEqual(log.gone, ["A"]);
  assert.equal(log.nets[0].left, 1);
});

test("hooks: commander and panel open; onDead closes and reports gone, no play", async () => {
  const { deps, log } = fakes();
  const sc = new SideCommand(deps);
  await sc.open("A");
  const h = log.made[0].hooks;
  assert.equal(h.commander(), true);
  assert.equal(h.panelOpen(), true);
  assert.equal(h.hidden(), false);
  deps.doc.hidden = true;
  assert.equal(h.hidden(), true);
  assert.equal(typeof h.play, "undefined");
  h.onDead("gone");
  assert.deepEqual(log.gone, ["A"]);
  assert.equal(sc.code(), "");
  assert.equal(log.nets[0].left, 1);
  h.onEnd(); h.onExit();          // a stale loop's late hook: nothing more
  assert.deepEqual(log.gone, ["A"]);
});

test("the side hud sends each frame with cmd and commander set", async () => {
  const { deps, log } = fakes();
  const sc = new SideCommand(deps);
  await sc.open("A");
  const v = { tick: 1 };
  log.made[0].hud.update(v, { owned: true, cmd: false, commander: false });
  assert.equal(log.frames.length, 1);
  assert.equal(log.frames[0][0], v);
  assert.deepEqual(log.frames[0][1], { owned: true, cmd: true, commander: true });
});

test("the side render draws nothing: every method the loop calls is there", async () => {
  const { deps, log } = fakes();
  const sc = new SideCommand(deps);
  await sc.open("A");
  assert.equal(log.made[0].render, SIDE_RENDER);
  for (const m of ["frame"]) assert.equal(typeof SIDE_RENDER[m], "function");
  SIDE_RENDER.frame({}, 0, {});
});

test("the input passes intents to the side loop's handler", () => {
  const { deps } = fakes();
  const sc = new SideCommand(deps);
  const got = [];
  sc.input.onIntent((it) => { got.push(it); return 7; });
  assert.equal(sc.input.emit({ k: "cmd", c: 1 }), 7);
  assert.deepEqual(got, [{ k: "cmd", c: 1 }]);
  sc.input.dispose();
  assert.equal(sc.input.emit({ k: "cmd", c: 2 }), false);
});

test("a net with close (the relay adapter) is closed, not only left", async () => {
  const { deps } = fakes();
  const closed = [];
  deps.dial = (code) => ({ leave(){ closed.push("leave"); }, close(){ closed.push("close"); return Promise.resolve(); } });
  const sc = new SideCommand(deps);
  await sc.open("A");
  sc.close();
  assert.deepEqual(closed, ["close"]);
});

test("close twice: no error", async () => {
  const { deps, log } = fakes();
  const sc = new SideCommand(deps);
  sc.close();
  await sc.open("A");
  sc.close(); sc.close();
  assert.equal(log.nets[0].left, 1);
  assert.equal(sc.code(), "");
});

test("an open overtaken while its layout loads dials nothing", async () => {
  const { deps, log } = fakes();
  let free;
  deps.layoutOf = (code) => (code === "A" ? new Promise((r) => { free = () => r("LA"); }) : Promise.resolve("LB"));
  const sc = new SideCommand(deps);
  const a = sc.open("A");
  await sc.open("B");
  free(); await a;
  assert.deepEqual(log.dialed, ["B"]);
  assert.equal(sc.code(), "B");
});

test("layoutOf reads a room's map without changing the shell's", async () => {
  const shell = createShell({ fnv1a: () => 1, search: "", cid: "c" });
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    if (url.startsWith("/room-map")) return { ok: true, json: async () => ({ code: "X", map: "side" }) };
    if (url === "mazes/side.txt") return { ok: true, text: async () => "﻿SIDE" };
    if (url.startsWith("mazes/")) return { ok: true, text: async () => "MAIN" };
    return { ok: false, status: 404 };
  };
  await shell.loadMap(fetchFn);
  const before = shell.mapOpts(), file = shell.mapFile();
  assert.equal(await shell.layoutOf(fetchFn, "X@4"), "SIDE");
  assert.deepEqual(shell.mapOpts(), before);
  assert.equal(shell.mapFile(), file);
  const n = calls.length;
  assert.equal(await shell.layoutOf(fetchFn, "X"), "SIDE", "cached");
  assert.equal(calls.filter((u) => u.startsWith("mazes/")).length,
               calls.slice(0, n).filter((u) => u.startsWith("mazes/")).length, "no second file fetch");
  const down = async () => ({ ok: false, status: 404, json: async () => null });
  assert.equal(await shell.layoutOf(async (u) => (u.startsWith("/room-map")
    ? { ok: true, json: async () => ({ code: "Y", map: "gone-map-x" }) } : down()), "Y"), null);
});

// fix round 1: one input class for both faces of the panel's orders
test("SideCommand.input is the shared IntentInput", async () => {
  const { IntentInput } = await import("../src/app/command/intent-input.js");
  const { deps } = fakes();
  assert.ok(new SideCommand(deps).input instanceof IntentInput);
});
