// hunts.test.mjs — has a guard found a ship (src/core/hunts.js, the View's
// ghosts[].hunts): the word of the guard's own state, in every mode, under
// orders and templates; a read that changes nothing in the world.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hunts } from "../src/core/hunts.js";
import { buildView } from "../src/core/view.js";
import { newEvent, give } from "../src/plugins/ghost-orders/index.js";
import { bfs } from "../src/plugins/ghost-patrol/index.js";
import { cellOf, keyXY } from "../src/core/machine/util.js";

const Core = (await import("./fixtures/core.mjs")).onMap("test:gen9-50x70");   // a maze wide enough to be far in
const OWNER = 0, FOE = 1, REST = 1e9;

// a world whose first guard stands `steps` cells of walking from the foe
function world(opts, steps) {
  const w = Core.createWorld({ seed: 5, mode: "conquest", nHeroes: 2, ...opts });
  w.state = "play";
  w.heroes.forEach((h) => { h.alive = h.id === FOE; h.pow = 0; });
  w.sct = false; w.frt = false;
  const c = cellOf(w.heroes[FOE]);
  const far = [...bfs(w, c.x, c.y, null, steps)].filter(([, d]) => d === steps)[0][0];
  w.ghosts.forEach((g) => { g.eaten = false; });
  w.ghostSet(0, ...keyXY(far), 0, REST);
  return w;
}
const owned = (steps, extra) => world({ owned: true, ...extra }, steps);
const says = (w) => hunts(w, w.ghosts[0], Core.STD_PLUGINS);
const order = (w, act) => {
  const ev = newEvent(w, { kind: act === "flee" ? "flee" : "ambush", by: 0, hero: FOE });
  const c = cellOf(w.heroes[FOE]);
  give(w, 0, { ev, act, cell: act === "hold" ? c.x * 1000 + c.y : null, hero: FOE });
};
const tpl = (w, c) => assert.equal(w.applyCmd(OWNER, { k: "tpl", ghost: 0, ...c }), true);
const here = (w) => { const c = cellOf(w.ghosts[0]); return [c.x, c.y]; };
const FAR = 60;

test("a free maze: near a ship it hunts, far from every ship it roams", () => {
  for (const mode of ["conquest", "classic"]) {
    assert.equal(says(world({ mode }, 3)), true, mode);
    const w = world({ mode }, 3);
    w.heroes[FOE].alive = false;
    assert.equal(says(w), false, mode + ": nobody to hunt");
  }
  assert.equal(says(world({}, FAR)), false);
});

test("frightened, scattered or eaten: it hunts nobody", () => {
  const fright = world({}, 3); fright.frt = true;
  const scatter = world({}, 3); scatter.sct = true;
  const eaten = world({}, 3); eaten.ghosts[0].eaten = true;
  for (const w of [fright, scatter, eaten]) assert.equal(says(w), false);
});

test("an owned maze: it defends against an attacker, not against the owner", () => {
  assert.equal(says(owned(3)), true);
  assert.equal(says(owned(FAR)), false);
  const w = owned(3);
  w.heroes[OWNER].alive = true; w.heroes[FOE].alive = false;
  w.setPos(OWNER, ...Object.values(cellOf(w.heroes[FOE])), 0);
  assert.equal(says(w), false);
});

test("under orders: a chase and a jaw of the pincer hunt, a flight does not", () => {
  for (const [act, yes] of [["chase", true], ["hold", true], ["flee", false]]) {
    const w = owned(3);
    order(w, act);
    assert.equal(says(w), yes, act);
  }
});

test("by template: aggressive and seen, it hunts; passive or unseen, not; HUNT from anywhere", () => {
  const guard = (onDetect, range, steps) => {
    const w = owned(steps);
    tpl(w, { kind: "ghost.patrol", center: here(w), onDetect, range });
    return says(w);
  };
  assert.equal(guard("aggressive", 6, 3), true);
  assert.equal(guard("aggressive", 2, 5), false);
  assert.equal(guard("passive", 6, 3), false);
  const route = (onDetect, steps) => {
    const w = owned(steps), c = cellOf(w.heroes[FOE]);
    tpl(w, { kind: "ghost.route", route: [here(w), [c.x, c.y]], onDetect, range: 6 });
    return says(w);
  };
  assert.equal(route("aggressive", 3), true);
  assert.equal(route("aggressive", 12), false);
  assert.equal(route("passive", 3), false);
  const hunter = owned(FAR);
  tpl(hunter, { kind: "ghost.hunt" });
  assert.equal(says(hunter), true);
});

test("the View: true while the round runs; false once it is won or stopped, or the guard is hidden", () => {
  const seen = (w, me = FOE) => buildView(w, me).ghosts[0];
  assert.equal(seen(world({}, 3)).hunts, true);
  const won = world({}, 3); won.conquered = true;
  const stopped = world({}, 3); stopped.state = "over";
  for (const w of [won, stopped]) assert.equal(seen(w).hunts, false);
  const taken = owned(3); taken.conquered = true;   // won live, then owned: the flag stays up
  assert.equal(seen(taken).hunts, true);
  for (const me of [OWNER, FOE]) for (const g of buildView(owned(3), me).ghosts) assert.ok(g.see.maze || !g.hunts);
});

test("asking changes nothing: the same world, the same draws, tick after tick", () => {
  const run = (ask) => {
    const w = Core.createWorld({ seed: 7, mode: "conquest", owned: true, nHeroes: 2 });
    for (let t = 0; t < 200; t++) { if (ask) buildView(w, FOE); w.stepTick(); }
    return w.serialize();
  };
  assert.equal(run(true), run(false));
});
