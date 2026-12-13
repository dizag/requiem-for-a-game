// world-grid.test.mjs — the world grid (relay-world.cjs, world-map Task 5):
// a pure module. Squares sit on a spiral around (0,0); a new player takes the
// vacated square with the lowest idx, or the next spiral square. rnd is
// injected (seeded here); no I/O, no time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";

const require = createRequire(import.meta.url);
const { spiralAt, squareCode, createGrid } = require("../relay-world.cjs");
const WORLD = JSON.parse(fs.readFileSync(new URL("../src/config/world.json", import.meta.url), "utf8"));

// a small seeded int rnd in [0, 2^31)
function seeded(s) {
  return () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s >>> 1; };
}
const grid = (squares) => createGrid({ world: WORLD, squares, rnd: seeded(42) });
const near = ([ax, ay], [bx, by]) => Math.abs(ax - bx) + Math.abs(ay - by) === 1;

test("spiral order", () => {
  const first = [[0, 0], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  first.forEach((p, i) => assert.deepEqual(spiralAt(i), p, "spiralAt(" + i + ")"));
  const seen = [spiralAt(0)];
  for (let i = 1; i <= 400; i++) {
    const p = spiralAt(i);
    assert.ok(seen.some((q) => near(p, q)), "spiralAt(" + i + ") touches an earlier one");
    assert.ok(!seen.some((q) => q[0] === p[0] && q[1] === p[1]), "spiralAt(" + i + ") is new");
    seen.push(p);
  }
});

test("squareCode is MAZE- plus 8 upper hex digits of fnv1a(sq:x,y#gen)", () => {
  const PacCore = require("../legacy-core.js");
  const want = "MAZE-" + PacCore.fnv1a("sq:3,-2#5").toString(16).padStart(8, "0").toUpperCase();
  assert.equal(squareCode(3, -2, 5), want);
  assert.match(squareCode(0, 0, 0), /^MAZE-[0-9A-F]{8}$/);
  assert.notEqual(squareCode(0, 0, 0), squareCode(0, 0, 1));
});

test("place is idempotent and unique", () => {
  const g = grid();
  const a = g.place("a");
  assert.deepEqual(g.place("a"), a);
  const b = g.place("b"), c = g.place("c");
  assert.deepEqual([a.idx, b.idx, c.idx], [0, 1, 2]);
  assert.deepEqual([a.x, a.y, b.x, b.y, c.x, c.y], [0, 0, 1, 0, 1, 1]);
  assert.deepEqual([a.owner, b.owner, c.owner], ["a", "b", "c"]);
  assert.deepEqual([a.gen, b.gen, c.gen], [0, 0, 0]);
  assert.equal(b.code, squareCode(1, 0, 0));
  const all = g.all();
  assert.equal(all.length, 3);
  assert.equal(new Set(all.map((s) => s.x + "," + s.y)).size, 3);
  assert.equal(new Set(all.map((s) => s.code)).size, 3);
});

test("vacated first", () => {
  const g = grid();
  g.place("a"); const b = g.place("b"); g.place("c");
  const freed = g.vacate("b");
  assert.equal(freed.length, 1);
  const sq = g.at(1, 0);
  assert.equal(sq.idx, 1);
  assert.equal(sq.owner, null);
  assert.equal(sq.gen, 1);
  assert.notEqual(sq.code, b.code);
  assert.equal(sq.code, squareCode(1, 0, 1));
  assert.notEqual(sq.seed, b.seed);
  assert.equal(g.byCode(b.code), null, "the old code no longer finds it");
  assert.deepEqual(g.byCode(sq.code), sq);
  assert.equal(g.homeOf("b"), null);
  const d = g.place("d");
  assert.equal(d.idx, 1, "d takes the vacated square, not idx 3");
  assert.equal(d.owner, "d");
  assert.equal(g.at(spiralAt(3)[0], spiralAt(3)[1]), null);
});

test("always connected", () => {
  const g = grid();
  const r = seeded(7);
  const pids = Array.from({ length: 12 }, (_, i) => "p" + i);
  for (let step = 0; step < 50; step++) {
    const pid = pids[r() % pids.length];
    (r() % 3 === 0 ? g.vacate : g.place)(pid);
  }
  const all = g.all();
  assert.ok(all.length > 0);
  const reached = new Set(["0,0"]);
  const todo = [g.at(0, 0)];
  assert.ok(todo[0], "(0,0) exists");
  while (todo.length) {
    const s = todo.pop();
    for (const side of Object.keys(WORLD.sides)) {
      const n = g.neighbour(s.x, s.y, side);
      if (n && !reached.has(n.x + "," + n.y)) { reached.add(n.x + "," + n.y); todo.push(n); }
    }
  }
  assert.equal(reached.size, all.length);
});

test("forms by order, out of newForms only (owner 2026-12-05: classic only)", () => {
  const g = grid();
  const forms = ["a", "b", "c"].map((p) => g.place(p).form);
  const n = WORLD.newForms;
  assert.deepEqual(forms, [0, 1, 2].map((i) => n[i % n.length]));
  assert.deepEqual(n, ["maze-28x31-portals"]);
});

test("neighbour and sides", () => {
  const g = grid();
  for (let i = 0; i < 7; i++) g.place("p" + i);
  assert.deepEqual(g.neighbour(0, 0, "E"), g.at(1, 0));
  assert.equal(g.neighbour(0, 0, "E").idx, 1);
  assert.equal(g.neighbour(0, 0, "N"), null);
  g.place("p7");
  assert.equal(g.neighbour(0, 0, "N").idx, 7);
  assert.equal(g.neighbour(0, 0, "nope"), null);
});

test("give keeps the place", () => {
  const g = grid();
  const a = g.place("a"); const b = g.place("b");
  g.give(1, 0, "a");
  const moved = g.at(1, 0);
  assert.equal(moved.owner, "a");
  assert.equal(moved.code, b.code);
  assert.equal(moved.seed, b.seed);
  assert.equal(moved.gen, b.gen);
  assert.equal(g.ownedBy("a").length, 2);
  assert.deepEqual(g.homeOf("a"), g.at(0, 0));
  assert.equal(g.homeOf("a").idx, a.idx);
  assert.deepEqual(g.ownedBy("b"), []);
});

test("home falls back", () => {
  const g = grid();
  g.place("x"); g.place("y"); g.place("a"); // a placed at idx 2
  g.give(1, 0, "a");                       // a also owns idx 1
  assert.equal(g.homeOf("a").idx, 2, "the placed square first");
  g.give(1, 1, "b");                       // the placed one is given away
  assert.equal(g.homeOf("a").idx, 1, "then the lowest-idx owned");
  g.give(1, 0, "b");
  assert.equal(g.homeOf("a"), null);
  assert.equal(g.place("a").owner, "a", "no square left: placed anew");
});

test("changed lists the touched squares once, then clears", () => {
  const g = grid();
  g.place("a"); g.place("b");
  assert.deepEqual(g.changed().map((s) => s.idx).sort(), [0, 1]);
  assert.deepEqual(g.changed(), []);
  g.place("a");
  assert.deepEqual(g.changed(), [], "a home lookup changes nothing");
  g.vacate("b");
  assert.deepEqual(g.changed().map((s) => s.idx), [1]);
  g.give(1, 0, "a");
  assert.deepEqual(g.changed().map((s) => s.owner), ["a"]);
});

test("records are plain JSON copies", () => {
  const g = grid();
  const a = g.place("a");
  assert.deepEqual(Object.keys(a).sort(), ["code", "form", "gen", "idx", "owner", "placed", "seed", "x", "y"]);
  assert.equal(a.placed, "a");
  assert.ok(Number.isInteger(a.seed) && a.seed >= 0 && a.seed < 2 ** 31);
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
  a.owner = "hacked";
  assert.equal(g.at(0, 0).owner, "a", "callers cannot reach the grid's own records");
});

test("ids like __proto__ are plain keys", () => {
  const g = grid();
  const p = g.place("__proto__"), c = g.place("constructor");
  assert.equal(p.owner, "__proto__");
  assert.deepEqual(g.homeOf("__proto__"), p);
  assert.deepEqual(g.homeOf("constructor"), c);
  assert.equal(g.homeOf("toString"), null);
  assert.equal(g.byCode("__proto__"), null);
});

test("restore from squares", () => {
  const g = grid();
  ["a", "b", "c", "d", "e"].forEach((p) => g.place(p));
  g.vacate("c");
  const all = g.all();
  const h = grid(all.map((s) => ({ ...s, fee: null })));   // as the store hands them back
  for (const s of all) {
    assert.equal(h.at(s.x, s.y).code, s.code);
    assert.equal(h.byCode(s.code).idx, s.idx);
  }
  assert.equal(h.at(9, 9), null);
  assert.deepEqual(h.changed(), [], "restoring touches nothing");
  for (const p of ["a", "b", "d", "e"]) assert.equal(h.place(p).idx, g.place(p).idx);
  const hf = h.place("f"), gf = g.place("f");
  assert.deepEqual([hf.idx, hf.x, hf.y, hf.code], [gf.idx, gf.x, gf.y, gf.code]);
  const hn = h.place("n"), gn = g.place("n");
  assert.deepEqual([hn.idx, hn.x, hn.y, hn.code], [gn.idx, gn.x, gn.y, gn.code]);
  assert.equal(h.at(hf.x, hf.y).fee, null, "fields the store adds are kept");
});

test("placed field: set by place, cleared by give away and vacate", () => {
  const g = grid();
  g.place("x"); g.place("y"); g.place("a");
  assert.equal(g.at(1, 1).placed, "a");
  g.give(1, 0, "a");
  assert.equal(g.at(1, 0).placed, null, "a given square is not a placed one");
  g.give(1, 1, "a");
  assert.equal(g.at(1, 1).placed, "a", "giving to the same owner keeps it");
  g.give(1, 1, "b");
  assert.equal(g.at(1, 1).placed, null, "given away");
  g.vacate("x");
  assert.equal(g.at(0, 0).placed, null);
});

test("home survives a restore (R8)", () => {
  const g = grid();
  g.place("x"); g.place("y"); g.place("a");   // a placed at idx 2
  g.give(1, 0, "a");                         // a also owns idx 1
  assert.equal(g.homeOf("a").idx, 2);
  const h = grid(g.all());
  assert.equal(h.homeOf("a").idx, 2, "still the placed square, not the lowest idx");
  assert.equal(h.place("a").idx, 2);
  h.give(1, 1, "b");
  assert.equal(h.homeOf("a").idx, 1, "then the fallback");
});

test("vacateAt frees one square (R13)", () => {
  const g = grid();
  g.place("a"); g.place("b");
  g.give(1, 0, "a");                         // a owns idx 0 (placed) and idx 1
  g.changed();
  const before = g.at(1, 0);
  const sq = g.vacateAt(1, 0);
  assert.equal(sq.owner, null);
  assert.equal(sq.placed, null);
  assert.equal(sq.gen, before.gen + 1);
  assert.equal(sq.code, squareCode(1, 0, before.gen + 1));
  assert.notEqual(sq.seed, before.seed);
  assert.equal(g.byCode(before.code), null);
  assert.deepEqual(g.byCode(sq.code), sq);
  assert.deepEqual(g.changed(), [sq]);
  assert.deepEqual(g.ownedBy("a").map((s) => s.idx), [0], "the other square stays his");
  assert.equal(g.homeOf("a").idx, 0);
  assert.equal(g.vacateAt(5, 5), null, "an empty spot");
  assert.deepEqual(g.changed(), []);
  assert.equal(g.place("c").idx, 1, "the freed square is reused first");
  const v = g.vacateAt(0, 0);
  assert.equal(v.placed, null);
  assert.equal(g.homeOf("a"), null);
});

// Market T2: a market square kind in the grid
const nine = () => { const g = grid(); for (let i = 0; i < 9; i++) g.place("p" + i); g.changed(); return g; };
const free9 = (g) => { for (let i = 0; i < 9; i++) g.vacate("p" + i); g.changed(); return g; };

test("ensureMarket on a free spot marks it", () => {
  const g = free9(nine());
  const m = g.ensureMarket({ x: 1, y: 0 });
  assert.equal(m.kind, "market");
  assert.equal(m.owner, null);
  assert.equal(g.at(1, 0).kind, "market");
  assert.deepEqual(g.changed(), [m], "touched, so it is saved");
  assert.equal(g.ensureMarket(undefined), null, "no spot, nothing");
});

test("ensureMarket keeps the first market", () => {
  const g = free9(nine());
  const a = g.ensureMarket({ x: 1, y: 0 });
  g.changed();
  const b = g.ensureMarket({ x: -1, y: 0 });
  assert.equal(b.code, a.code);
  assert.equal(g.markets().length, 1);
  assert.deepEqual(g.changed(), [], "nothing new to save");
});

test("taken spot -> nearest free, ties to the lowest idx; none free -> fresh", () => {
  const g = nine();
  g.vacateAt(1, 1);   // idx 2, |dx|+|dy| = 1 from (1,0)
  g.vacateAt(0, 0);   // idx 0, distance 1 too -> the tie goes to idx 0
  g.vacateAt(-1, 1);  // farther
  assert.equal(g.ensureMarket({ x: 1, y: 0 }).idx, 0);
  const h = nine();
  const m = h.ensureMarket({ x: 1, y: 0 });
  assert.equal(m.idx, 9, "no free square: the next spiral one");
  assert.equal(m.kind, "market");
  assert.equal(h.at(1, 0).owner, "p1");
  assert.equal(h.markets().length, 1);
});

test("place skips the market; give and vacate never make it anyone's", () => {
  const g = grid();
  g.place("a"); g.vacateAt(0, 0);
  const m = g.ensureMarket({ x: 0, y: 0 });
  assert.equal(g.place("p").idx, 1, "a new square, not the market");
  for (let i = 0; i < 20; i++) assert.notEqual(g.place("q" + i).code, m.code);
  assert.equal(g.give(0, 0, "z"), null);
  assert.equal(g.at(0, 0).owner, null);
  assert.equal(g.at(0, 0).kind, "market");
  const before = g.at(0, 0);
  assert.equal(g.vacateAt(0, 0), null, "vacateAt on the market is a no-op");
  assert.deepEqual(g.at(0, 0), before, "code and gen unchanged");
  assert.deepEqual(g.vacate("a"), []);
});

test("the market survives a reload", () => {
  const g = free9(nine());
  const m = g.ensureMarket({ x: 1, y: 0 });
  const r = createGrid({ world: WORLD, squares: g.all(), rnd: seeded(7) });
  assert.equal(r.markets()[0].kind, "market");
  assert.equal(r.ensureMarket({ x: 0, y: 0 }).code, m.code);
});

test("an empty grid: the spiral grows to the spot; the squares before it stay free and saved", () => {
  const g = grid();
  const m = g.ensureMarket({ x: 2, y: 0 });
  assert.deepEqual([m.x, m.y], [2, 0]);
  assert.equal(m.kind, "market");
  const all = g.all();
  assert.deepEqual(all.map((s) => s.idx), all.map((_, i) => i), "no gaps");
  assert.ok(all.filter((s) => s !== m && s.idx !== m.idx).every((s) => s.owner === null && s.kind === undefined));
  assert.equal(g.changed().length, all.length, "all saved");
  assert.deepEqual([g.place("p").x, g.place("p").y], [0, 0], "first player at (0,0)");
});

test("a spot far outside the spiral cannot hang: the last created square is the market", () => {
  const g = grid();
  const m = g.ensureMarket({ x: 99999, y: 99999 });
  assert.equal(m.kind, "market");
  assert.equal(g.markets().length, 1);
  assert.ok(g.all().length <= 1000);
});

test("a free idx-0 square does not become the market while the spot has no square", () => {
  const g = grid();
  g.place("a"); g.vacateAt(0, 0);
  const m = g.ensureMarket({ x: 2, y: 0 });
  assert.deepEqual([m.x, m.y], [2, 0]);
  assert.equal(g.at(0, 0).kind, undefined);
  assert.equal(g.at(0, 0).owner, null, "idx 0 stays free");
  assert.equal(g.markets().length, 1);
});

test("a world without marketGrowCap still gets a market", () => {
  const { marketGrowCap, ...bare } = WORLD;
  const g = createGrid({ world: bare, squares: [], rnd: seeded(42) });
  const m = g.ensureMarket({ x: 2, y: 0 });
  assert.equal(m.kind, "market");
  assert.equal(g.markets().length, 1);
});

// owner 2026-12-13: the maze form's old name (world.json renamed) loads
// under its name now, and the square is written back
test("a saved square of an old form name loads under the new one, marked changed", () => {
  const old = Object.keys(WORLD.renamed)[0];
  const g = createGrid({ world: WORLD, rnd: () => 7,
    squares: [{ x: 0, y: 0, code: "Q", form: old, owner: null, seed: 1, gen: 0, idx: 0, placed: null }] });
  assert.equal(g.byCode("Q").form, WORLD.renamed[old]);
  assert.deepEqual(g.changed().map((s) => s.code), ["Q"]);
});
