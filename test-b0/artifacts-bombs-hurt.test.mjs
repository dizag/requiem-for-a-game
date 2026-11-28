// artifacts-bombs-hurt.test.mjs — artifacts Task 7 (spec §6.5): a bomb
// hurts a hero once per (bomb, hero) through w.hurtHero; a shield takes the
// bomb's damage; the use button with bombs selected drops one. Split out of
// artifacts-bombs-hits.test.mjs (follow-up 2026-11-22, files under 300
// lines; the tests are unchanged).
import { test } from "node:test";
import assert from "node:assert/strict";

const Weave = (await import("./fixtures/core.mjs")).onMap("weave");
const { artOf, packOf } = await import("../src/plugins/artifacts/layer.js");
const { addTo, turnOn } = await import("../src/plugins/artifacts/pack.js");
const { CATALOG } = await import("../src/plugins/artifacts/catalog.js");
const artifacts = (await import("../src/plugins/artifacts/index.js")).default;
const { INTENT } = await import("../src/core/units.js");
const USE = INTENT.indexOf("use");
const { keyOf, cellOf, cellKey } = await import("../src/core/machine/util.js");
const { started, freeCell, burn } = await import("./fixtures/art-bombs.mjs");

// ---- artifacts Task 7: hurt once per (bomb, hero) ------------------------

// a shield in hero h's pack, selected and on (follow-up 2026-11-22: a
// timed slot runs only once turned on); its slot
function shielded(w, h){
  const p = packOf(w, h);
  addTo(p, CATALOG, "shield", 1);
  artOf(w).sel[h.id] = p.findIndex(s => s.type === "shield");
  turnOn(p, artOf(w).sel[h.id]);
  return p.find(s => s.type === "shield");
}
// the first open cell (row by row, top half) where every [dx, open] of
// `pattern` holds for the cell dx to the east, away from every ghost
function findRow(w, pattern){
  for (let y = 1; y < w.ROWS / 2; y++)
    for (let x = 1; x < w.COLS - 8; x++)
      if (w.cell(x, y) && pattern.every(([dx, open]) => w.cell(x + dx, y) === open) &&
          w.ghosts.every(g => Math.abs(cellOf(g).x - x) + Math.abs(cellOf(g).y - y) > 8)) return [x, y];
  throw new Error("no cell for the pattern");
}
const SHIELD_HP = CATALOG.types.shield.hp;

test("one bomb hurts once: a shielded hero standing in its flame loses one damage", () => {
  const w = started(Weave, { seed: 3 });
  const h = w.heroes[0];
  const [x, y] = freeCell(w);
  const slot = shielded(w, h);
  burn(w, x, y, h.id);
  for (let t = 0; t < w.numbers.BOMB_FLAME; t++){
    w.setPos(0, x, y, h.h);
    w.stepTick();
  }
  assert.deepEqual(artOf(w).flames, [], "the flame is out");
  assert.equal(slot.hp, SHIELD_HP - w.numbers.BOMB_SHIELD_DAMAGE, "shield 5 -> 3, not 1");
  assert.equal(h.alive, true);
  assert.equal(h.hp, w.numbers.HERO_HP, "the shield took it all");
  assert.deepEqual(artOf(w).hit, {}, "the bomb's hits go with its last flame");
});

test("walking into a live flame hurts, once", () => {
  const w = started(Weave, { seed: 3 });
  const h = w.heroes[0];
  // the hero two cells west of a long-burning flame, heading east
  const [x, y] = findRow(w, [[1, true], [2, true], [3, true], [4, true], [5, true]]);
  const slot = shielded(w, h);
  const EAST = w.DIRS.findIndex(([dx, dy]) => dx === 1 && dy === 0);
  w.setPos(0, x, y, EAST);
  h.want = EAST;
  burn(w, x + 2, y, 1, 1000);
  const fire = keyOf(x + 2, y);
  w.stepTick();
  assert.equal(slot.hp, SHIELD_HP, "not hurt next to the flame");
  let t = 0;
  for (; t < 200 && cellKey(h) !== fire; t++) w.stepTick();
  assert.equal(cellKey(h), fire, "the hero walked into the flame");
  assert.equal(slot.hp, SHIELD_HP, "the move comes after this tick's flame check");
  w.setPos(0, x + 2, y, EAST);
  w.stepTick();
  assert.equal(slot.hp, SHIELD_HP - w.numbers.BOMB_SHIELD_DAMAGE, "hit on entering");
  for (let i = 0; i < 5; i++){ w.setPos(0, x + 2, y, EAST); w.stepTick(); }
  assert.equal(slot.hp, SHIELD_HP - w.numbers.BOMB_SHIELD_DAMAGE, "hit once");
  assert.deepEqual(Object.values(artOf(w).hit), [[h.id]]);
});

test("chain bombs hurt separately: two bombs on a shielded hero leave the shield at 1", () => {
  const w = started(Weave, { seed: 3 });
  const h = w.heroes[0];
  // A at x (blows now), B at x+2 (lit by A's flame), the hero between them
  const [x, y] = findRow(w, [[1, true], [2, true], [3, true]]);
  const slot = shielded(w, h);
  const s = artOf(w);
  s.bombs.push({ id: s.nextBomb++, key: keyOf(x, y), fuse: 1, by: h.id });
  s.bombs.push({ id: s.nextBomb++, key: keyOf(x + 2, y), fuse: 30, by: h.id });
  w.setPos(0, x + 1, y, h.h);
  w.stepTick();
  assert.deepEqual(s.bombs, [], "the chain blew in one tick");
  assert.equal(slot.hp, SHIELD_HP - 2 * w.numbers.BOMB_SHIELD_DAMAGE, "5 -> 3 -> 1");
  assert.equal(h.alive, true);
  for (let t = 0; t < 5; t++){ w.setPos(0, x + 1, y, h.h); w.stepTick(); }
  assert.equal(slot.hp, SHIELD_HP - 2 * w.numbers.BOMB_SHIELD_DAMAGE, "no more hits from the same bombs");
});

test("a third bomb breaks the shield and kills (5 hp: 2 + 2 + 2)", () => {
  const w = started(Weave, { seed: 3 });
  const h = w.heroes[0];
  const [x, y] = freeCell(w);
  shielded(w, h);
  for (let i = 0; i < 3; i++){
    burn(w, x, y, h.id);
    w.setPos(0, x, y, h.h);
    w.stepTick();
    if (i < 2) assert.equal(h.alive, true, "bomb " + (i + 1));
  }
  assert.equal(h.alive, false);
  assert.deepEqual(h.deadTo, { key: "by.ownBomb" });
});

test("a bomb kills an unshielded hero", () => {
  const w = started(Weave, { seed: 3, nHeroes: 2 });
  const v = w.heroes[0];
  const [x, y] = freeCell(w);
  const s = artOf(w);
  s.bombs.push({ id: s.nextBomb++, key: keyOf(x, y), fuse: 1, by: w.heroes[1].id });
  w.setPos(0, x, y, v.h);
  w.stepTick();
  assert.equal(v.alive, false);
  assert.deepEqual(v.deadTo, { key: "by.bomb", n: w.heroes[1].id + 1 });
});

test("use with bombs selected drops a bomb and spends one", () => {
  const w = started(Weave, { seed: 3 });
  const h = w.heroes[0];
  const [x, y] = freeCell(w);
  w.setPos(0, x, y, h.h);
  addTo(packOf(w, h), CATALOG, "bombs", 2);
  const want0 = h.want, key = cellKey(h);
  w.stepTick([USE]);
  assert.deepEqual(artOf(w).bombs, [{ id: 0, key, fuse: w.numbers.BOMB_FUSE, by: h.id }]);
  assert.equal(artOf(w).nextBomb, 1);
  assert.equal(packOf(w, h)[0].count, 1);
  assert.equal(h.want, want0, "no turn");
});

test("use on a bombed cell does nothing; nothing is spent", () => {
  const w = started(Weave, { seed: 3 });
  const h = w.heroes[0];
  const [x, y] = freeCell(w);
  w.setPos(0, x, y, h.h);
  addTo(packOf(w, h), CATALOG, "bombs", 2);
  const s = artOf(w);
  s.bombs.push({ id: s.nextBomb++, key: cellKey(h), fuse: 50, by: h.id });
  const back = (h.h + 2) % 4;
  w.stepTick([USE]);
  assert.equal(s.bombs.length, 1, "no second bomb");
  assert.equal(packOf(w, h)[0].count, 2);
  assert.notEqual(h.want, back, "no turn back");
});
