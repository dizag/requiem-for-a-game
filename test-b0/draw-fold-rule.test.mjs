// draw-fold-rule.test.mjs — the drawing reads a pressed turn by the WORLD'S OWN rule (review
// 2026-12-18: the drawing folded where the world refused, and the drawn hero ran down a passage
// the world's hero never took). One predicate, core seenPast (controllers/seen-turn.js), is asked
// by the world's step and by the drawing's fold (src/app/draw/fold.js): here they are held to
// agree over many places, junctions, sides and windows on a real map — where the fold bends a
// place the world turns its hero, to the very same point; where the world does not turn, the
// fold leaves the place as it is.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as Core from "./fixtures/core.mjs";
import { seenPast, seenTurn } from "../src/core/controllers/seen-turn.js";
import { makeFold, foldPast, folded } from "../src/app/draw/fold.js";
import { SCALE, DIRS } from "../src/core/units.js";

function rng(seed){ let s = seed; return () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff; }
// the world's walk as seen-turn.js is handed it: along the heading, cell by cell, held by a wall
function walkOn(open){
  return (h, mc) => {
    const [dx, dy] = DIRS[h.h];
    while (mc > 0){
      const tx = dx ? (dx > 0 ? Math.floor(h.x / SCALE) + 1 : Math.ceil(h.x / SCALE) - 1) : h.x / SCALE;
      const ty = dy ? (dy > 0 ? Math.floor(h.y / SCALE) + 1 : Math.ceil(h.y / SCALE) - 1) : h.y / SCALE;
      if (!open(tx, ty)) return;
      const step = Math.min(mc, Math.abs(tx * SCALE - h.x) + Math.abs(ty * SCALE - h.y));
      h.x += dx * step; h.y += dy * step; mc -= step;
    }
  };
}

test("the fold and the world's seen turn are one rule: the same yes / no and the same place, over a map", () => {
  const w = Core.createWorld({ seed: 11, ghosts: 0 }); w.start();
  const open = (x, y) => !!w.canEnter("hero", x, y), walk = walkOn(open), rnd = rng(5);
  let turned = 0, refused = 0;
  for (let n = 0; n < 6000; n++){
    // a hero on a corridor's middle line somewhere, a junction named somewhere near on (mostly) its line
    const cx = 1 + Math.floor(rnd() * (w.COLS - 2)), cy = 1 + Math.floor(rnd() * (w.ROWS - 2));
    if (!open(cx, cy)) continue;
    const h = Math.floor(rnd() * 4), [dx, dy] = DIRS[h], off = Math.floor(rnd() * 5) * 250;
    const to = (h + (rnd() < 0.5 ? 1 : 3) + (rnd() < 0.08 ? 1 : 0)) % 4;            // a side; now and then not one
    const back = Math.floor(rnd() * 6), skew = rnd() < 0.1 ? 1 : 0;
    const cell = [cx - dx * back + skew * dy, cy - dy * back + skew * dx];
    const window = [3000, 3000, 1500, 400, 0][Math.floor(rnd() * 5)];
    const place = { x: cx * SCALE + dx * off, y: cy * SCALE + dy * off, h };
    const hero = { ...place, want: to, alive: true, moving: true, camTarget: 0, cam: 0 };
    const said = seenPast(hero, cell, window, open);
    const f = makeFold({ cell, to, open, window });
    const drawn = f ? folded(place, 0, [f], open) : place;
    const did = seenTurn(hero, cell, window, open, walk);
    assert.equal(did, said > 0);
    assert.equal(f ? foldPast(place, f, open) > 0 : false, did, `fold and world disagree: place ${JSON.stringify(place)} cell ${cell} to ${to} window ${window}`);
    if (did){
      turned++;
      assert.deepEqual([drawn.x, drawn.y, drawn.h], [hero.x, hero.y, hero.h], `the folded place is where the world put the hero (cell ${cell}, place ${JSON.stringify(place)})`);
    } else {
      refused++;
      assert.deepEqual(drawn, place, "not turned by the world: not folded");
    }
  }
  assert.ok(turned > 40 && refused > 500, `both answers were met (${turned} turns, ${refused} refusals)`);
});

test("the fold refuses what the world refuses: past the window, a wall between, a closed side, a want not across", () => {
  // a corridor along y = 5 (x 0..10), a side passage north at x = 5 (y 4..5), a wall cell at x = 8
  const open = (x, y) => (y === 5 && x >= 0 && x <= 10 && x !== 8) || (x === 5 && y >= 4 && y <= 5);
  const fold = (window = 3000, cell = [5, 5], to = 0) => makeFold({ cell, to, open, window });
  const m = (x, h = 1) => ({ x, y: 5000, h });
  assert.equal(foldPast(m(5800), fold(), open), 800);
  assert.deepEqual(folded(m(5800), 0, [fold()], open), { x: 5000, y: 4200, h: 0 });
  assert.deepEqual(folded(m(6500), 0, [fold()], open), { x: 5000, y: 4000, h: 0 }, "never past the side passage's wall: the world's walk stops there too");
  assert.equal(foldPast(m(6500), fold(1000), open), 0, "past the window");
  assert.equal(foldPast(m(9500), fold(5000), open), 0, "a wall between the junction and the place");
  assert.equal(foldPast(m(6500), fold(3000, [5, 5], 2), open), 0, "the side is closed");
  assert.equal(foldPast(m(6500), fold(3000, [5, 5], 1), open), 0, "a want along the heading is no turn");
  assert.equal(foldPast(m(4500), fold(), open), 0, "not past the junction yet");
  assert.equal(foldPast(m(4500, 3), fold(), open), 500, "past it the other way");
  assert.equal(makeFold({ cell: null, to: 0, open, window: 3000 }), null, "a code with no junction makes no fold");
  assert.equal(makeFold({ cell: [5, 5], to: 0, open, window: 0 }), null, "the rule switched off");
});
