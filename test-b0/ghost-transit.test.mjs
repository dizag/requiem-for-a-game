// ghost-transit.test.mjs — ghost command, Task 1: a paid passer (in transit,
// truce on) is not detected by the ghosts; eating a ghost or truceOff ends it.
import { test } from "node:test";
import assert from "node:assert/strict";

const Weave = (await import("./fixtures/core.mjs")).onMap("weave-50x70-portals");
const { SIEGE_SEATS } = await import("../src/plugins/siege/index.js");
const { paidPasser, ghostIgnores } = await import("../src/core/machine/util.js");
const Patrol = await import("../src/plugins/ghost-patrol/index.js");
const { nearestIntruder, ON_DETECT } = Patrol;

const OWNER = 0, PASSER = 1, OTHER = 2;
const PORTAL = { x: 49, y: 35 };

function owned(){
  const G = Weave.createWorld({ seed: 9, mode: "conquest" }).cq.start.n0;
  const w = Weave.createWorld({ seed: 9, mode: "conquest", owned: true, nHeroes: SIEGE_SEATS, ghosts: G, plugins: Weave.STD_PLUGINS });
  for (const h of w.heroes) h.alive = false;
  w.heroes[OWNER].alive = true; w.heroes[OWNER].moving = false;
  for (const g of w.ghosts) g.rest = 1e9;
  return w;
}
function enter(w, seat, how){
  w.applySys(seat, { k: "in" });
  assert.equal(w.applyCmd(seat, { k: "portalIn", ...PORTAL, how }), true, how);
  return w.heroes[seat];
}
const quietCell = (w) => {
  const busy = new Set([...w.dots, ...w.energ, ...w.towerCells]);
  for (let y = 1; y < w.ROWS - 1; y++)
    for (let x = 1; x < w.COLS - 1; x++)
      if (w.cell(x, y) && !w.cell(x, y - 1) && !busy.has(x * 1000 + y)
          && w.cell(x + 1, y) && w.cell(x - 1, y)) return [x, y];
  throw new Error("no quiet cell");
};
function stand(w, seat, [x, y], pow = 0){
  const h = w.heroes[seat];
  h.alive = true; h.deadTo = null;
  w.setPos(seat, x, y, 0);
  h.moving = false; h.pow = pow;
  return h;
}
// a passer and an unpaid attacker, side by side next to a free ghost 0
function pair(){
  const w = owned();
  enter(w, PASSER, "transit"); enter(w, OTHER, "attack");
  const [x, y] = quietCell(w);
  stand(w, PASSER, [x, y]); stand(w, OTHER, [x + 1, y]);
  w.ghostSet(0, x - 1, y, 0, 1e9);
  return { w, x, y };
}

test("paidPasser: true in transit with truce on, false without transit or after truceOff", () => {
  const w = owned();
  enter(w, PASSER, "transit"); enter(w, OTHER, "attack");
  assert.equal(paidPasser(w, w.heroes[PASSER]), true);
  assert.equal(ghostIgnores(w, w.heroes[PASSER]), true);
  assert.equal(paidPasser(w, w.heroes[OTHER]), false, "attacker: no transit");
  assert.equal(ghostIgnores(w, w.heroes[OTHER]), false);
  assert.equal(w.applyCmd(OWNER, { k: "truceOff", seat: PASSER }), true);
  assert.equal(paidPasser(w, w.heroes[PASSER]), false, "truce off");
});

test("patrol nearestIntruder skips the paid passer, finds the unpaid hero", () => {
  const { w, x, y } = pair();
  const n = nearestIntruder(w, x - 1, y, 30);
  assert.equal(n.h.id, OTHER);
  w.heroes[OTHER].alive = false;
  assert.equal(nearestIntruder(w, x - 1, y, 30), null);
});

test("an aggressive patrol never chases the paid passer for 50 ticks", () => {
  const w = owned();
  enter(w, PASSER, "transit");
  const [x, y] = quietCell(w);
  stand(w, PASSER, [x, y]);
  w.ghosts[0].rest = 0; w.ghostSet(0, x - 1, y, 0, 0);
  const center = [x - 1, y];   // owner 2026-12-08: round patrol (the ghost's cell)
  assert.equal(w.applyCmd(OWNER, { k: "tpl", ghost: 0, kind: "ghost.patrol", center,
                                   onDetect: "aggressive", range: 8 }), true);
  const seen = [], real = ON_DETECT.aggressive;
  ON_DETECT.aggressive = (ww, g, h) => { seen.push(h.id); return real(ww, g, h); };
  try { for (let t = 0; t < 50; t++) w.stepTick(); }
  finally { ON_DETECT.aggressive = real; }
  assert.deepEqual(seen, []);
});

test("a passer who eats a ghost is detected afterwards", () => {
  const { w, x, y } = pair();
  w.heroes[OTHER].alive = false;
  stand(w, PASSER, [x, y], 1e6);
  w.ghostSet(0, x, y, 0, 1e9);
  for (let t = 0; t < 5 && !w.ghosts[0].eaten; t++) w.stepTick();
  assert.ok(w.ghosts[0].eaten, "ghost eaten");
  assert.equal(paidPasser(w, w.heroes[PASSER]), false);
  assert.equal(nearestIntruder(w, x - 1, y, 30).h.id, PASSER);
});

test("rush.near ignores a paid passer in range, and counts it once the truce ends", async () => {
  const rush = (await import("../src/plugins/ghost-mods/rush.js")).default;
  const w = owned();
  enter(w, PASSER, "transit");
  const [x, y] = quietCell(w);
  stand(w, PASSER, [x, y]);
  w.ghostSet(0, x - 1, y, 0, 0);
  assert.equal(rush.near(w, w.ghosts[0]), false, "truce on");
  assert.equal(w.applyCmd(OWNER, { k: "truceOff", seat: PASSER }), true);
  assert.equal(rush.near(w, w.ghosts[0]), true, "truce off");
});

test("core aim intruderNear (ghost-aim nearestIntruder) skips a paid passer", async () => {
  const { GHOST_AIM_CHECKS } = await import("../src/core/machine/ghost-aim.js");
  const w = owned();
  enter(w, PASSER, "transit");
  const [x, y] = quietCell(w);
  stand(w, PASSER, [x, y]);
  w.ghostSet(0, x - 1, y, 0, 0);
  assert.equal(GHOST_AIM_CHECKS.intruderNear(w, w.ghosts[0]), false, "truce on");
  assert.equal(w.applyCmd(OWNER, { k: "truceOff", seat: PASSER }), true);
  assert.equal(GHOST_AIM_CHECKS.intruderNear(w, w.ghosts[0]), true, "truce off");
});
