// layer-lifecycle.test.mjs — state machine Task 13: a hero's life and intent
// are the machine's `lifecycle` layer, lifecycle[state][hero|world|seat][event]
// (src/config/layers/lifecycle.json, methods and checks in
// src/core/machine/lifecycle.js). At a cell centre the hero turns by want
// (turning) or stops at a wall (walled); a stopped alive hero resumes
// (resumeTurn / resumeHead at a centre, resumeAhead off it); a conquest
// attempt keeps its start (world.created) and goes back to it (world.reset);
// the plugins' onReset stays a data hook. The alternatives are exclusive
// states, never tried by list order. sim.js has no decideHero any more.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const Core = await import("../src/core/index.js");
const { BASE_TABLES } = await import("../src/config/layers/index.js");
const { SCALE, DIRS } = await import("../src/core/units.js");

const lifecycle = (w, obj, ev, subject) => w.machine.value("lifecycle", obj, ev, w, subject);
// an open cell with an open and a shut neighbour (heading index), from the
// world's own maze
function cellWith(w) {
  for (let y = 1; y < w.ROWS - 1; y++)
    for (let x = 1; x < w.COLS - 1; x++) {
      if (!w.cell(x, y)) continue;
      const open = DIRS.findIndex(([dx, dy]) => w.cell(x + dx, y + dy));
      const shut = DIRS.findIndex(([dx, dy]) => !w.cell(x + dx, y + dy));
      if (open >= 0 && shut >= 0) return { x, y, open, shut };
    }
  throw new Error("no cell with an open and a shut neighbour");
}
const play = (opts) => { const w = Core.createWorld(opts); w.start(); return w; };

test("lifecycle: turn by want at center else stop at wall", () => {
  const { "//": note, ...rows } = BASE_TABLES.lifecycle;
  assert.equal(typeof note, "string");
  assert.deepEqual(rows.turning, { hero: { atCenter: [["turnByWant"]] } });
  assert.deepEqual(rows.walled, { hero: { atCenter: [["stopAtWall"]] } });

  const w = play({ seed: 4 });
  const h = w.heroes[0];
  const c = cellWith(w);
  // the want is open: the hero turns to it, the heading follows
  w.setPos(0, c.x, c.y, c.shut);
  w.setWant(0, c.open);
  lifecycle(w, "hero", "atCenter", h);
  assert.equal(h.h, c.open);
  assert.equal(h.moving, true);
  // want = heading, the heading is shut: the hero stops at the wall
  w.setPos(0, c.x, c.y, c.shut);
  lifecycle(w, "hero", "atCenter", h);
  assert.equal(h.h, c.shut);
  assert.equal(h.moving, false);
  // want = heading, open: no row, the heading goes on
  w.setPos(0, c.x, c.y, c.open);
  lifecycle(w, "hero", "atCenter", h);
  assert.equal(h.h, c.open);
  assert.equal(h.moving, true);
});

test("lifecycle: resumeCheck restarts a stopped alive hero with want", () => {
  const w = play({ seed: 4 });
  const h = w.heroes[0];
  const c = cellWith(w);
  // stopped at a wall, the want open: it turns and goes
  w.setPos(0, c.x, c.y, c.shut);
  h.moving = false;
  w.setWant(0, c.open);
  lifecycle(w, "hero", "resume", h);
  assert.equal(h.moving, true);
  assert.equal(h.h, c.open);
  // stopped, the want shut too: it stays
  w.setPos(0, c.x, c.y, c.shut);
  h.moving = false;
  lifecycle(w, "hero", "resume", h);
  assert.equal(h.moving, false);
  // a dead hero never resumes
  w.setPos(0, c.x, c.y, c.shut);
  h.moving = false; h.alive = false;
  w.setWant(0, c.open);
  lifecycle(w, "hero", "resume", h);
  assert.equal(h.moving, false);
  assert.equal(h.h, c.shut);
  // through the real tick: a stopped alive hero with an open want moves
  const v = play({ seed: 4 });
  const hv = v.heroes[0];
  v.setPos(0, c.x, c.y, c.shut);
  hv.moving = false;
  v.setWant(0, c.open);
  v.stepTick();
  assert.notDeepEqual([hv.x, hv.y], [c.x * SCALE, c.y * SCALE]);
});

test("lifecycle: reset restores start positions (onReset still runs as data hook)", () => {
  assert.deepEqual(BASE_TABLES.lifecycle.attemptStart.world.reset, [["resetAttempt", "hero.speed.base"]]);
  const w = play({ seed: 4, mode: "conquest" });
  const start = w.cq.start;
  const at0 = start.he.map((h) => [h.x, h.y, h.h]);
  const dots0 = w.dots.size;
  const attempt = w.cq.attempt;
  // the plugins' onReset runs as a data hook (towers: every tower untaken)
  const towers = w.layerState.towers.list;
  assert.ok(towers.length > 0);
  for (const t of towers) t.taken = true;
  const c = cellWith(w);
  w.setPos(0, c.x, c.y, c.open);
  w.dots.clear();
  lifecycle(w, "world", "reset", w);
  assert.deepEqual(w.heroes.map((h) => [h.x, h.y, h.h]), at0);
  assert.equal(w.dots.size, dots0);
  assert.equal(w.cq.attempt, attempt + 1);
  assert.equal(w.state, "ready");
  assert.equal(w.ghosts.length, start.n0);
  assert.ok(w.layerState.towers.list.every((t) => !t.taken));
  // a classic world has no attempt: no row, nothing changes
  const k = play({ seed: 4 });
  const before = k.heroes.map((h) => [h.x, h.y]);
  k.dots.clear();
  lifecycle(k, "world", "reset", k);
  assert.equal(k.dots.size, 0);
  assert.deepEqual(k.heroes.map((h) => [h.x, h.y]), before);
});

test("lifecycle: decideHero removed from sim.js", () => {
  const src = readFileSync(new URL("../src/core/sim.js", import.meta.url), "utf8");
  assert.equal(src.includes("function decideHero"), false);
  assert.equal(src.includes("function resumeCheck"), false);
});
