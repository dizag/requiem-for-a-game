// base-rules.test.mjs — B0 Task 5: eating as decision-table rows.
// `enterCell hero dot` -> eatDot, `enterCell hero energizer` -> eatEnergizer;
// the world fires them through w.fire(ctx) from the same spot in substep.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("../src/core/index.js");
const { compileTable } = await import("../src/core/rules/table.js");
const { createActions, bindActions } = await import("../src/core/rules/actions.js");
const { BASE_ROWS, BASE_DIMS, registerBaseActions } = await import("../src/core/rules/base-rules.js");

// hero starts at (1,1); dot at (2,1), energizer at (3,1), then more dots
const TINY = [
  "###########",
  "#P.o......#",
  "#.#######.#",
  "#.........#",
  "#....G....#",
  "###########",
].join("\n");
const E = 1;                                   // DIRS index: east
const key = (x, y) => x * 1000 + y;

function tinyWorld(opts = {}){
  const w = Core.createWorld({ seed: 1, layout: TINY, ...opts });
  w.start();
  w.setPos(0, 1, 1, E);
  return w;
}
// step until the hero's cell is (x,1) and it has decided there (center hit)
function walkTo(w, x){
  for (let t = 0; t < 40 && w.heroes[0].x < x * w.SCALE; t++) w.stepTick();
}

test("rows: hero entering a dot / energizer picks the matching action", () => {
  const t = compileTable(BASE_ROWS, BASE_DIMS);
  const c = { event: "enterCell", a: "hero" };
  assert.deepEqual(t.lookup({ ...c, b: "dot" }).then.map(x => x[0]), ["eatDot"]);
  assert.deepEqual(t.lookup({ ...c, b: "energizer" }).then.map(x => x[0]), ["eatEnergizer"]);
  assert.equal(t.lookup({ ...c, b: "ghost" }), null);
  // every action a row names is registered
  const acts = createActions();
  registerBaseActions(acts);
  assert.doesNotThrow(() => bindActions(t, acts));
});

test("walking onto a dot: +10 and the dot is gone", () => {
  const w = tinyWorld();
  assert.ok(w.dots.has(key(2, 1)));
  const s0 = w.heroes[0].score;
  walkTo(w, 2);
  assert.equal(w.dots.has(key(2, 1)), false);
  assert.equal(w.heroes[0].score, s0 + 10);
  assert.equal(w.heroes[0].pow, 0);
});

test("walking onto an energizer: +100, energizer gone, fright window starts", () => {
  const w = tinyWorld();
  walkTo(w, 3);
  const h = w.heroes[0];
  assert.equal(w.energ.has(key(3, 1)), false);
  assert.equal(h.score, 10 + 100);
  // the power window (fright) started at 8000 ms and is counting down
  assert.ok(h.pow > 7000 && h.pow <= 8000, "pow " + h.pow);
});

test("w.fire: direct ctx runs the row; unmatched ctx is a no-op", () => {
  const w = tinyWorld();
  const h = w.heroes[0];
  const before = w.serialize();
  assert.equal(w.fire({ event: "enterCell", a: "hero", b: "ghost", hero: h, key: key(2, 1) }), null);
  assert.equal(w.serialize(), before);
  w.fire({ event: "enterCell", a: "hero", b: "dot", hero: h, key: key(2, 1) });
  assert.equal(h.score, 10);
  assert.equal(w.dots.has(key(2, 1)), false);
});

test("conquest: tower energizer is taken with the full window, a stray one is short", () => {
  const w = Core.createWorld({ seed: 4, mode: "conquest" });
  const h = w.heroes[0];
  const tw = w.cq.towers[0];
  w.fire({ event: "enterCell", a: "hero", b: "energizer", hero: h, key: tw.key, tower: 0 });
  assert.equal(tw.taken, true);
  assert.equal(h.pow, 8000);
  const h2 = { score: 0, pow: 0 };
  w.energ.add(key(1, 1));
  w.fire({ event: "enterCell", a: "hero", b: "energizer", hero: h2, key: key(1, 1), tower: -1 });
  assert.equal(h2.pow, 4000);
  assert.equal(h2.score, 100);
  assert.equal(w.energ.has(key(1, 1)), false);
});

test("w.fire stays out of serialize / tickHash / layerSums", () => {
  const w = tinyWorld();
  assert.equal(typeof w.fire, "function");
  assert.equal(w.serialize().includes("fire"), false);
  const w2 = tinyWorld();
  delete w2.fire;
  assert.equal(w2.serialize(), w.serialize());
  assert.equal(w2.tickHash(), w.tickHash());
  assert.deepEqual(w2.layerSums(), w.layerSums());
});
