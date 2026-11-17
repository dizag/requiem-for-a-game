// controllers-move.test.mjs — state machine Task 3: the movement controllers.
// They only move a body through the maze and emit events (atCenter,
// enterCell, hitWall); every decision is the listener's (sim.js for now).
import { test } from "node:test";
import assert from "node:assert/strict";

const { moveHero, heroBudget } = await import("../src/core/controllers/hero-move.js");
const { moveGhost } = await import("../src/core/controllers/ghost-move.js");
const { EVENTS } = await import("../src/core/machine/events.js");
const { SCALE, SUB_MS } = await import("../src/core/units.js");

// a maze of one open row y = 1, x = 1..5 (everything else is wall)
const ROW = { open: (x, y) => y === 1 && x >= 1 && x <= 5, trace: null };
const body = (x, h, side) => ({ x: x * SCALE, y: SCALE, h, moving: true, rest: 0, side });
// a recorder: keeps [event, payload] and answers nothing (no decision)
const recorder = () => {
  const log = [];
  const emit = (ev, p) => { log.push([ev, p]); return undefined; };
  return { log, emit, names: () => log.map(e => e[0]) };
};

test("hero-move: emits atCenter then enterCell in that order on a straight run", () => {
  const m = body(1, 1, 0), r = recorder();
  moveHero(m, SCALE + SCALE / 2, ROW, r.emit);
  assert.equal(m.x, 2 * SCALE + SCALE / 2);
  assert.ok(m.moving);
  const centers = r.names().filter(n => n !== "hitWall");
  assert.deepEqual(centers, ["atCenter", "enterCell", "atCenter"]);
  assert.deepEqual([r.log[0][1].x, r.log[0][1].y], [SCALE, SCALE]);
  const enter = r.log.find(e => e[0] === "enterCell")[1];
  assert.deepEqual([enter.x, enter.y], [2 * SCALE, SCALE]);
});

test("hero-move: emits hitWall and stops at wall", () => {
  const m = body(4, 1, 0), r = recorder();
  moveHero(m, 3 * SCALE, ROW, r.emit);
  assert.equal(m.x, 5 * SCALE);
  assert.equal(m.moving, false);
  const last = r.log[r.log.length - 1];
  assert.equal(last[0], "hitWall");
  assert.equal(last[1].maze, true);
});

test("hero-move: a listener's stop on hitWall stops the hero before the step", () => {
  const m = body(1, 1, 0);
  const emit = (ev) => (ev === "hitWall" ? "stop" : undefined);
  moveHero(m, SCALE, ROW, emit);
  assert.equal(m.x, SCALE);
  assert.equal(m.moving, false);
});

test("hero-move: rest is spent, nothing moves, nothing is emitted", () => {
  const m = { ...body(1, 1, 0), rest: 2 * SUB_MS }, r = recorder();
  moveHero(m, SCALE, ROW, r.emit);
  assert.equal(m.rest, SUB_MS);
  assert.equal(m.x, SCALE);
  assert.deepEqual(r.log, []);
});

test("heroBudget: pace 520 k 1000 equals today's (5000/520|0) per substep", () => {
  assert.equal(heroBudget({ pace: 520, k: 1000 }), (5000 / 520) | 0);
  assert.equal(heroBudget({ pace: 330, k: 1000 }), (5000 / 330) | 0);
});

test("ghost-move: same event order as hero", () => {
  const g = body(1, 1, 1), h = body(1, 1, 0), rg = recorder(), rh = recorder();
  moveGhost(g, SCALE + SCALE / 2, ROW, rg.emit);
  moveHero(h, SCALE + SCALE / 2, ROW, rh.emit);
  assert.deepEqual(rg.names(), rh.names());
  assert.deepEqual([g.x, g.y], [h.x, h.y]);
});

test("ghost-move: a listener's reverse on hitWall turns the ghost back", () => {
  const g = body(2, 1, 1);
  const emit = (ev, p) => (ev === "hitWall" && !p.maze ? "reverse" : undefined);
  moveGhost(g, SCALE, ROW, emit);
  assert.equal(g.x, 2 * SCALE);
  assert.equal(g.h, 3);
  assert.ok(g.moving);
});

test("events: the machine's event names", () => {
  assert.deepEqual(EVENTS, ["collide", "enterCell", "hitWall", "atCenter"]);
});
