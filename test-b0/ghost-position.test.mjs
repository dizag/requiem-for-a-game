// ghost-position.test.mjs — POSITION (owner 2026-12-08, plugin
// src/plugins/ghost-position) and the ghosts' characters
// (src/plugins/ghost-orders/persona.js). The owner sends
// {k:"tpl", ghost, kind:"ghost.position", point:[x,y], range, slot}: the ghost
// runs to its own cell around the point (spreadCells), its entry goes when it
// gets there with no intruder seen, and an intruder in range turns its whole
// group into an ambush (or a flee when the hero is powered).
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = (await import("./fixtures/core.mjs")).onMap("weave");
const { DEFAULTS } = await import("../src/config/numbers.js");
const { spreadCells, cellFor } = await import("../src/plugins/ghost-position/index.js");
const { events } = await import("../src/plugins/ghost-orders/index.js");
const { leadCell, personaOf, PERSONAS } = await import("../src/plugins/ghost-orders/persona.js");

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const key = (x, y) => x * 1000 + y;
const xyOf = k => [(k / 1000) | 0, k % 1000];
const cellOf = m => [Math.round(m.x / 1000), Math.round(m.y / 1000)];
const reachable = (w, x, y) => w.cell(x, y) && w.reach.has(y * w.COLS + x);
const wallDir = (w, x, y) => DIRS.findIndex(([dx, dy]) => !w.cell(x + dx, y + dy));
const RANGE = DEFAULTS.CMD_RANGE_MIN;

function ownedWorld(seed = 3){
  const w = Core.createWorld({ seed, mode: "conquest", owned: true, nHeroes: 2, ghosts: 4 });
  assert.equal(w.mode, "owned");
  w.energ.clear();
  return w;
}
function bfs(w, sx, sy){
  const d = new Map([[key(sx, sy), 0]]);
  let fr = [[sx, sy]];
  for (let s = 1; fr.length; s++){
    const nx = [];
    for (const [x, y] of fr)
      for (const [dx, dy] of DIRS){
        const k = key(x + dx, y + dy);
        if (!d.has(k) && w.cell(x + dx, y + dy)){ d.set(k, s); nx.push([x + dx, y + dy]); }
      }
    fr = nx;
  }
  return d;
}
// a reachable cell at exactly d steps from (x, y)
function cellAtSteps(w, x, y, d){
  for (const [k, v] of bfs(w, x, y)){
    const [cx, cy] = xyOf(k);
    if (v === d && reachable(w, cx, cy) && wallDir(w, cx, cy) >= 0) return [cx, cy];
  }
  return null;
}
const intruderOf = w => w.heroes.find(h => h.id !== w.ownerSeat);
const posCmd = (ghost, point, slot = 0) =>
  ({ k: "tpl", ghost, kind: "ghost.position", point, range: RANGE, slot });
// park the intruder far from every ghost (no detection)
function parkFar(w){
  const g = cellOf(w.ghosts[0]);
  const far = cellAtSteps(w, g[0], g[1], 40);
  assert.ok(far);
  w.setPos(intruderOf(w).id, ...far, wallDir(w, ...far));
}

test("spreadCells: the point first, unique, each within POSITION_SPREAD steps", () => {
  const w = ownedWorld();
  const [x, y] = cellOf(w.ghosts[0]);
  const cells = spreadCells(w, [x, y]);
  assert.equal(cells[0], key(x, y));
  assert.equal(new Set(cells).size, cells.length);
  const d = bfs(w, x, y);
  for (const k of cells) assert.ok(d.get(k) <= DEFAULTS.POSITION_SPREAD, String(k));
  assert.ok(cells.length >= 2, "a ghost's cell has at least one open way");
});

test("cellFor: slot picks the spread cell, wrapping", () => {
  const w = ownedWorld();
  const point = cellOf(w.ghosts[0]);
  const cells = spreadCells(w, point);
  for (let s = 0; s < cells.length * 2; s++)
    assert.equal(cellFor(w, { point, slot: s }), cells[s % cells.length]);
});

test("the command: good one stored, bad point / range / slot refused", () => {
  const w = ownedWorld();
  const point = cellOf(w.ghosts[0]);
  assert.equal(w.applyCmd(w.ownerSeat, { ...posCmd(1, point), range: 0 }), false);
  assert.equal(w.applyCmd(w.ownerSeat, { ...posCmd(1, point), slot: -1 }), false);
  assert.equal(w.applyCmd(w.ownerSeat, posCmd(1, [-1, 0])), false);
  assert.equal(w.applyCmd(w.ownerSeat, posCmd(1, point, 2)), true);
  assert.deepEqual(w.tpl[1], { kind: "ghost.position", point, range: RANGE, slot: 2 });
});

test("arrived with no intruder seen: the entry goes, the ghost keeps moving", () => {
  const w = ownedWorld();
  parkFar(w);
  const point = cellOf(w.ghosts[0]);
  assert.equal(w.applyCmd(w.ownerSeat, posCmd(0, point)), true);
  w.stepTick();
  assert.equal(w.loopErr, "");
  assert.equal(w.tpl[0] ?? null, null, "on its cell: free again");
  // ghosts never stop: over the next ticks it leaves the point
  let moved = false;
  for (let t = 0; t < 40 && !moved; t++){
    w.stepTick();
    const c = cellOf(w.ghosts[0]);
    moved = c[0] !== point[0] || c[1] !== point[1];
  }
  assert.ok(moved, "the freed ghost walks on");
});

test("an intruder in range: the whole group springs an ambush", () => {
  const w = ownedWorld();
  const [gx, gy] = cellOf(w.ghosts[0]);
  const point = cellAtSteps(w, gx, gy, 12);
  assert.ok(point);
  assert.equal(w.applyCmd(w.ownerSeat, posCmd(0, point, 0)), true);
  assert.equal(w.applyCmd(w.ownerSeat, posCmd(1, point, 1)), true);
  const spot = cellAtSteps(w, gx, gy, RANGE);
  const intr = intruderOf(w);
  w.setPos(intr.id, ...spot, wallDir(w, ...spot));
  intr.pow = 0;
  w.stepTick();
  assert.equal(w.loopErr, "");
  assert.equal(w.tpl[0] ?? null, null);
  assert.equal(w.tpl[1] ?? null, null, "the group's entries all go");
  assert.equal(events(w, "ambush").length, 1);
});

test("a powered intruder in range: the group flees", () => {
  const w = ownedWorld();
  const [gx, gy] = cellOf(w.ghosts[0]);
  const point = cellAtSteps(w, gx, gy, 12);
  assert.equal(w.applyCmd(w.ownerSeat, posCmd(0, point)), true);
  const spot = cellAtSteps(w, gx, gy, RANGE);
  const intr = intruderOf(w);
  w.setPos(intr.id, ...spot, wallDir(w, ...spot));
  intr.pow = 5000;
  w.stepTick();
  assert.equal(w.tpl[0] ?? null, null);
  assert.equal(events(w, "flee").length, 1);
  assert.equal(events(w, "ambush").length, 0);
});

test("personas: by colour index mod 4, rush / flank / cut / wilful", () => {
  assert.deepEqual([...PERSONAS], ["rush", "flank", "cut", "wilful"]);
  for (let ci = 0; ci < 8; ci++) assert.equal(personaOf({ ci }), PERSONAS[ci % 4]);
});

test("leadCell: close to the hero -> the hero's cell; far -> a corridor cell near it", () => {
  const w = ownedWorld();
  const hero = intruderOf(w);
  const [hx, hy] = cellOf(hero);
  const near = cellAtSteps(w, hx, hy, 2);
  const far = cellAtSteps(w, hx, hy, 20);
  const dh = bfs(w, hx, hy);
  for (const persona of ["flank", "cut", "wilful"]){
    const gNear = { x: near[0] * 1000, y: near[1] * 1000, ci: 1 };
    assert.equal(leadCell(w, gNear, hero, persona), key(hx, hy), persona);
    const gFar = { x: far[0] * 1000, y: far[1] * 1000, ci: 1 };
    const k = leadCell(w, gFar, hero, persona);
    assert.ok(dh.get(k) <= DEFAULTS.PERSONA_AHEAD, persona + " " + k);
    assert.ok(w.cell(...xyOf(k)), persona + " aims at an open cell");
  }
});

test("leadCell: the wilful one aims to a side when one is open", () => {
  const w = ownedWorld();
  const hero = intruderOf(w);
  // find a hero cell with an open side relative to its heading
  for (const [k] of bfs(w, ...cellOf(hero))){
    const [x, y] = xyOf(k);
    if (!reachable(w, x, y)) continue;
    const open = DIRS.map(([dx, dy]) => !!w.cell(x + dx, y + dy));
    const h = open.findIndex(o => o);
    if (!(open[(h + 1) % 4] || open[(h + 3) % 4])) continue;
    const far = cellAtSteps(w, x, y, 20);
    if (!far) continue;
    w.setPos(hero.id, x, y, h);
    const g = { x: far[0] * 1000, y: far[1] * 1000, ci: 3 };
    const aim = leadCell(w, g, w.heroes.find(e => e.id === hero.id), "wilful");
    assert.notEqual(aim, key(x, y), "a side corridor, not the hero's cell");
    return;
  }
  assert.fail("no cell with an open side");
});
