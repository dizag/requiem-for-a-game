// ghost-ambush-hide.test.mjs — ghost types Task 5b: the AMBUSH hiding,
// end to end without a browser: the real core, buildView and the real canvas
// renderer (a stub 2D context), tick by tick. (Moved here from the browser
// gate test-ghost-types.py, which keeps only the panel and the relay.)
//  - an owned world, 2 heroes: the owner parked a few cells from ghost 1's
//    home, the intruder walking at ghost 1 from beyond AMBUSH_SENSE;
//    ghost 1 gets {k:"tpl", kind:"ghost.ambush", home} by the command path;
//    the other ghosts lurk at homes far from the intruder's whole way.
//  - every tick until the strike: the intruder's View marks ghost 1 hidden
//    and the intruder's render draws nothing for it (the draw log equals the
//    log without ghost 1: no body, no minimap dot, no danger frame); the
//    owner's View marks it lurk (not hidden) and the owner's render draws it
//    faded ("1~", under globalAlpha < 1). At least 20 such ticks with ghost 1
//    inside the intruder's canvas, and 20 with it drawn on the owner's.
//  - the strike comes (awakeUntil set) within a bound; then the intruder's
//    render draws ghost 1 plainly ("1"). Deterministic: no randomness.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("../src/core/index.js");
const { buildView } = await import("../src/core/view.js");
const { createCanvas2D } = await import("../src/adapters/render-canvas2d/render.js");
const { loadAssets, PIXEL_NIGHT } = await import("../src/adapters/assets-pixelnight/theme.js");
const { DEFAULTS } = await import("../src/config/numbers.js");

const SENSE = DEFAULTS.AMBUSH_SENSE, RANGE = DEFAULTS.AMBUSH_RANGE;
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const key = (x, y) => x * 1000 + y;
const cellOf = m => [Math.round(m.x / 1000), Math.round(m.y / 1000)];
const reachable = (w, x, y) => w.cell(x, y) && w.reach.has(y * w.COLS + x);
const W = 460, H = 640;

// test-local BFS over open cells; Map key -> steps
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
const cellsOf = d => [...d.keys()].map(k => [(k / 1000) | 0, k % 1000]);
const wallDir = (w, x, y) => DIRS.findIndex(([dx, dy]) => !w.cell(x + dx, y + dy));

const GRAD = { addColorStop(){} };          // one object: the logs compare deeply
function stubCtx(log){
  const props = {};
  return new Proxy({}, {
    get(_, k){
      if (k in props) return props[k];
      if (k === "createRadialGradient") return () => GRAD;
      if (k === "measureText") return t => ({ width: String(t).length * 7 });
      return (...a) => { log.push([k, ...a]); };
    },
    set(_, k, v){ props[k] = v; log.push(["=" + String(k), v]); return true; },
  });
}
const ASSETS = loadAssets(PIXEL_NIGHT);
function draw(v){
  const log = [];
  const cv = { width: W, height: H, dataset: {}, getContext: () => stubCtx(log) };
  const r = createCanvas2D({ assets: ASSETS });
  r.mount(cv);
  r.frame(v, 0);
  const g = v.ghosts.find(q => q.ci === 1);
  const p = g && r.toScreen(v, g.x, g.y);
  // the renderer's own on-canvas test for a ghost (frame(): off())
  const on = !!p && p[0] >= -30 && p[0] <= W + 30 && p[1] >= -30 && p[1] <= H + 30;
  return { log, drawn: (cv.dataset.ghosts || "").split(",").filter(Boolean), on1: on };
}
const copy = v => JSON.parse(JSON.stringify(v));

// The layout: ghost 1's home H; the intruder at BFS distance SENSE + 5 from
// it (it lurks at home at first) and its shortest way P to H; the owner
// parked (facing a wall) 3..6 steps from H, 3+ steps off P; the other ghosts
// at reachable homes more than SENSE + 3 steps from every cell of P.
function setup(){
  const D0 = SENSE + 5;
  for (let seed = 1; seed < 200; seed++){
    const w = Core.createWorld({ seed, mode: "conquest", owned: true, nHeroes: 2 });
    assert.equal(w.mode, "owned");
    const owner = w.ownerSeat, intr = w.heroes.find(h => h.id !== owner).id;
    const homes = cellsOf(bfs(w, ...cellOf(w.heroes[intr])))
      .filter(([x, y]) => reachable(w, x, y));
    for (let hi = 0; hi < homes.length; hi += 7){
      const home = homes[hi];
      const dh = bfs(w, home[0], home[1]);
      const start = cellsOf(dh).find(([x, y]) => dh.get(key(x, y)) === D0
                                    && reachable(w, x, y) && wallDir(w, x, y) >= 0);
      if (!start) continue;
      const path = [start];
      while (dh.get(key(...path[path.length - 1])) > 0){
        const [x, y] = path[path.length - 1], s = dh.get(key(x, y));
        path.push(DIRS.map(([dx, dy]) => [x + dx, y + dy]).find(c => dh.get(key(...c)) === s - 1));
      }
      const fromPath = new Map();             // key -> min steps to the way
      for (const c of path)
        for (const [k, v] of bfs(w, ...c)) if (!(fromPath.get(k) <= v)) fromPath.set(k, v);
      const ownAt = cellsOf(dh).find(([x, y]) => {
        const d = dh.get(key(x, y));
        return d >= 3 && d <= 6 && fromPath.get(key(x, y)) >= 3
            && reachable(w, x, y) && wallDir(w, x, y) >= 0;
      });
      if (!ownAt) continue;
      const far = cellsOf(fromPath).filter(([x, y]) => fromPath.get(key(x, y)) > SENSE + 3
                                           && reachable(w, x, y));
      const others = [];
      for (const c of far){
        if (others.length === w.ghosts.length - 1) break;
        if (others.every(o => Math.abs(o[0] - c[0]) + Math.abs(o[1] - c[1]) >= 4)) others.push(c);
      }
      if (others.length < w.ghosts.length - 1) continue;
      return { w, seed, owner, intr, home, start, ownAt, others };
    }
  }
  throw new Error("no layout found");
}

test("AMBUSH: hidden from the intruder's View and canvas until the strike, faded for the owner, seen after", (t) => {
  const t0 = Date.now();
  const { w, seed, owner, intr, home, start, ownAt, others } = setup();
  w.energ.clear();                           // no fright: the colours stay plain
  w.setPos(intr, start[0], start[1], wallDir(w, ...start));
  w.setPos(owner, ownAt[0], ownAt[1], wallDir(w, ...ownAt));
  w.ghostSet(1, home[0], home[1], w.ghosts[1].h, 0);
  let oi = 0;
  for (let i = 0; i < w.ghosts.length; i++){
    if (i === 1) continue;
    const c = others[oi++];
    w.ghostSet(i, c[0], c[1], w.ghosts[i].h, 0);
    assert.equal(w.applyCmd(owner, { k: "tpl", ghost: i, kind: "ghost.ambush", home: c }), true);
  }
  assert.equal(w.applyCmd(owner, { k: "tpl", ghost: 1, kind: "ghost.ambush", home }), true);
  assert.equal(w.tpl[1].awakeUntil, -1);

  const g1 = w.ghosts[1];
  const col1 = PIXEL_NIGHT.palette.ghost[1];
  let lurkOn = 0, ownerFaded = 0, struck = -1, ticks = 0;
  const MAXT = 600;
  for (; ticks < MAXT && struck < 0; ticks++){
    // the intruder walks at ghost 1 (one BFS step toward its current cell)
    const dg = bfs(w, ...cellOf(g1));
    const [hx, hy] = cellOf(w.heroes[intr]);
    const s = dg.get(key(hx, hy));
    const dir = DIRS.findIndex(([dx, dy]) => dg.get(key(hx + dx, hy + dy)) === s - 1);
    if (dir >= 0) w.setWant(intr, dir);
    w.stepTick();
    assert.equal(w.loopErr, "");
    if (w.tpl[1].awakeUntil !== -1){ struck = w.tick; break; }

    // still lurking: the intruder's View hides it, its canvas draws nothing of it
    assert.equal(w.heroes[intr].alive, true, "the intruder died before the strike");
    const fv = buildView(w, intr, {});
    assert.equal(fv.ghosts[1].lurk, true, "tick " + w.tick);
    assert.equal(fv.ghosts[1].hidden, true, "tick " + w.tick);
    const f = draw(fv);
    assert.ok(!f.drawn.includes("1") && !f.drawn.includes("1~"), "tick " + w.tick + ": " + f.drawn);
    const without = copy(fv);
    without.ghosts.splice(1, 1);
    assert.deepEqual(f.log, draw(without).log, "tick " + w.tick + ": ghost 1 left a trace");
    if (f.on1){
      lurkOn++;
      // not vacuous: the same ghost, not hidden, would have been drawn
      const shown = copy(fv);
      shown.ghosts[1].hidden = false; shown.ghosts[1].lurk = false;
      const sd = draw(shown);
      assert.ok(sd.drawn.includes("1"), "tick " + w.tick + ": " + sd.drawn);
      assert.ok(sd.log.some(e => e[0] === "=fillStyle" && e[1] === col1));
    }

    // the owner's View: lurk, not hidden; its canvas draws it faded
    const ov = buildView(w, owner, {});
    assert.equal(ov.ghosts[1].lurk, true);
    assert.equal(ov.ghosts[1].hidden, false);
    const o = draw(ov);
    assert.ok(!o.drawn.includes("1"), "plain for the owner while it lurks, tick " + w.tick);
    if (o.on1){
      assert.ok(o.drawn.includes("1~"), "tick " + w.tick + ": " + o.drawn);
      const body = o.log.findIndex(e => e[0] === "=fillStyle" && e[1] === col1);
      assert.ok(body >= 0, "ghost 1's body for the owner, tick " + w.tick);
      const alpha = o.log.slice(0, body).filter(e => e[0] === "=globalAlpha").pop();
      assert.ok(alpha && alpha[1] > 0 && alpha[1] < 1, "faded: " + JSON.stringify(alpha));
      ownerFaded++;
    }
  }
  assert.ok(struck >= 0, "no strike within " + MAXT + " ticks");
  assert.ok(lurkOn >= 20, "only " + lurkOn + " lurk ticks with ghost 1 on the intruder's canvas");
  assert.ok(ownerFaded >= 20, "only " + ownerFaded + " ticks with ghost 1 faded on the owner's canvas");

  // the strike: within AMBUSH_RANGE, awake; the intruder sees it now
  const n = bfs(w, ...cellOf(g1)).get(key(...cellOf(w.heroes[intr])));
  assert.ok(n <= RANGE + 1, "struck at " + n + " steps");
  const fv = buildView(w, intr, {});
  assert.equal(fv.ghosts[1].lurk, false);
  assert.equal(fv.ghosts[1].hidden, false);
  const f = draw(fv);
  assert.ok(f.on1, "ghost 1 on the intruder's canvas at the strike");
  assert.ok(f.drawn.includes("1") && !f.drawn.includes("1~"), "seen plainly: " + f.drawn);
  assert.ok(f.log.some(e => e[0] === "=fillStyle" && e[1] === col1), "its body is drawn");
  t.diagnostic("seed " + seed + " home " + home + ": strike at tick " + struck + " after " + ticks +
               " ticks; " + lurkOn + " hidden on the intruder's canvas, " + ownerFaded + " faded on the owner's");
  assert.ok(Date.now() - t0 < 5000, "took " + (Date.now() - t0) + " ms");
});
