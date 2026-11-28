// tower-holder.test.mjs — owner 2026-11-28 (MY ROOM): "знамената не се
// променят когато например аз го взема и след мен някое дете се опита да го
// вземе - нищо не се случва". A tower's flag is held by the last hero who
// stepped on it (only the first one gets the energizer), drawn in that
// hero's colour; a hero who holds every flag of a shared maze is not chased
// by the ghosts (ruled 2026-11-28 from "когато спечелиш 4те знамена почваш
// да контролираш духовете").
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { GHOST_AIM_CHECKS } = await import("../src/core/machine/ghost-aim.js");
const towersView = await import("../src/plugins/towers/view.js");
const { default: towers } = await import("../src/plugins/towers/index.js");

const room = () => Core.createWorld({ seed: 4, mode: "conquest", nHeroes: 2 });
const step = (w, h, t) => w.fire("enterCell", "hero", "tower", { mode: w.mode, subj: { a: h }, key: t.key });

test("towers: the next hero on a held tower takes its flag, without a second energizer", () => {
  const w = room(), [a, b] = w.heroes, t = w.layerState.towers.list[0];
  assert.equal(t.holder, -1, "nobody holds a fresh tower");
  step(w, a, t);
  assert.equal(t.holder, a.id);
  assert.ok(a.pow > 0);
  const score = b.score;
  step(w, b, t);
  assert.equal(t.holder, b.id, "taken over");
  assert.equal(b.pow, 0, "no power: the energizer was eaten");
  assert.equal(b.score, score, "no score either");
  step(w, a, t);
  assert.equal(t.holder, a.id, "and back");
});

test("towers: holders go into the snapshot; an old one without holders reads as nobody", () => {
  const w = room(), id = w.heroes[1].id;
  step(w, w.heroes[1], w.layerState.towers.list[1]);
  const w2 = room();
  w2.restore(w.serialize());
  assert.equal(w2.layerState.towers.list[1].holder, id, "holder kept");
  const old = w.serialize().replace(/,"holder":-?\d+/g, "");
  assert.ok(!old.includes("holder"));
  const w3 = room();
  w3.restore(old);
  assert.ok(w3.layerState.towers.list.every((t) => t.holder === -1), "nobody holds it");
});

test("towers: a reset frees every flag", () => {
  const w = room();
  for (const t of w.layerState.towers.list) step(w, w.heroes[0], t);
  towers.hooks.onReset(w);
  assert.ok(w.layerState.towers.list.every((t) => !t.taken && t.holder === -1));
});

test("towers view: a held flag flies its holder's colour", () => {
  const log = [];
  const ctx = new Proxy({}, {
    get: (_, k) => (...a) => log.push([k, ...a]),
    set: (_, k, v) => { log.push(["=" + String(k), v]); return true; },
  });
  const theme = { cell: 20, player: ["#a00", "#0a0", "#00a"], neutral: "#888" };
  towersView.draw2d(ctx, { simMs: 0, ownerCi: 0, towers: [{ x: 1, y: 1, taken: true, holder: 2 }] }, theme);
  assert.ok(log.some(e => e[0] === "=fillStyle" && e[1] === "#00a"), "holder 2's colour");
  assert.ok(!log.some(e => e[1] === "#a00"), "not the room owner's");
});

test("ghosts: a hero holding all four flags of a shared maze is not chased; alone it is", () => {
  const w = room(), [a, b] = w.heroes, g = w.ghosts[0];
  b.alive = false;
  a.x = g.x + 2 * w.SCALE; a.y = g.y;           // two cells from the ghost
  const near = () => GHOST_AIM_CHECKS.heroNear(w, g) || GHOST_AIM_CHECKS.canFlee(w, g);
  assert.equal(near(), true, "chased while it holds no flag");
  for (const t of w.layerState.towers.list) step(w, a, t);
  assert.equal(w.ghostIgnores(a), true);
  assert.equal(w.ghostIgnores(b), false);
  assert.equal(near(), false, "the ghost acts as if nobody were there");
  const solo = Core.createWorld({ seed: 4, mode: "conquest" });
  for (const t of solo.layerState.towers.list) step(solo, solo.heroes[0], t);
  assert.equal(solo.ghostIgnores(solo.heroes[0]), false, "a maze of one is plain conquest");
});

// owner 2026-11-28: "позицията на знамето да е постоянна локация за
// появяване на енергайзър през известно време"
test("towers: an eaten flag energizer comes back on its cell after TOWER_RESPAWN", () => {
  const w = room(), [a, b] = w.heroes, t = w.layerState.towers.list[0];
  step(w, a, t);
  assert.ok(!w.energ.has(t.key), "eaten");
  assert.equal(t.back, w.tick + w.numbers.TOWER_RESPAWN);
  assert.equal(towers.viewData(w).towers[0].ready, false, "no energizer drawn meanwhile");
  w.tick = t.back - 1; towers.methods.towersBack(0, { world: w });
  assert.ok(!w.energ.has(t.key), "not yet");
  w.tick = t.back; towers.methods.towersBack(0, { world: w });
  assert.ok(w.energ.has(t.key), "back on the flag cell");
  assert.equal(t.back, -1);
  assert.equal(towers.viewData(w).towers[0].ready, true);
  const score = b.score;
  step(w, b, t);
  assert.ok(b.pow > 0 && b.score > score, "the next hero gets the power again");
  assert.equal(t.holder, b.id, "and the flag");
  assert.deepEqual(towers.tables.timers.towersClock.world.tick, [["towersBack"]]);
});
