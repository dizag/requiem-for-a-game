// run.cjs — runScenario(Core, sc) -> {hashes, sums, winTick}
// Drives one golden scenario on any core that exposes the old world API
// (createWorld, fnv1a; world: start, stepTick, setWant, setPos, ghostSet,
// dots, energ, maze, heroes, ghosts, COLS, ROWS, serialize/restore,
// tickHash, layerChecksums, state).
// Per tick t: script ops for t, then the coverage driver (sets want for
// every alive hero while state === "play"), then stepTick(), then
// hashes[t] = tickHash(); sums every 100 ticks (t % 100 === 0).
//
// Coverage driver: scenario-local LCG s = (s*1103515245+12345)>>>0 seeded
// with fnv1a(sc.id); never touches w.rnd. For each hero it looks at the
// next cell center (current cell if exactly centered, else the cell ahead),
// takes the open non-reverse exits (all exits if stopped or dead end) and
// prefers the first step of a BFS over w.maze to the nearest target:
// a dot/energizer normally; while powered, the nearest uneaten ghost.
// Without power, cells next to an uneaten ghost are avoided in the BFS.
// 1 in 48 driver calls take a random exit instead (LCG noise); ties go by LCG.
// Every decision draws exactly 2 LCG values, so the stream is fixed.
"use strict";

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];   // N E S W, as the core
const SCALE = 1000;

function makeDriver(Core, id) {
  let s = Core.fnv1a(id) >>> 0;
  const lcg = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0);

  function open(w, x, y) {
    return x >= 0 && x < w.COLS && y >= 0 && y < w.ROWS && w.maze[y * w.COLS + x] === 0;
  }
  function nextCell(h) {
    const cx = Math.round(h.x / SCALE), cy = Math.round(h.y / SCALE);
    if (h.x === cx * SCALE && h.y === cy * SCALE) return [cx, cy];
    const d = DIRS[h.h];
    if (d[0] === 1) return [Math.floor(h.x / SCALE) + 1, cy];
    if (d[0] === -1) return [Math.ceil(h.x / SCALE) - 1, cy];
    if (d[1] === 1) return [cx, Math.floor(h.y / SCALE) + 1];
    return [cx, Math.ceil(h.y / SCALE) - 1];
  }
  // BFS from (x,y); first[] = initial direction; returns best first dir or -1
  function bfsDir(w, x, y, cand, isTarget, blocked) {
    const seen = new Set([x * 1000 + y]);
    let frontier = [];
    for (const d of cand) {
      const nx = x + DIRS[d][0], ny = y + DIRS[d][1], k = nx * 1000 + ny;
      if (blocked.has(k)) continue;
      if (isTarget(k)) return [d];
      seen.add(k); frontier.push([nx, ny, d]);
    }
    while (frontier.length) {
      const hits = [], next = [];
      for (const [fx, fy, d0] of frontier) {
        for (const [dx, dy] of DIRS) {
          const nx = fx + dx, ny = fy + dy, k = nx * 1000 + ny;
          if (seen.has(k) || blocked.has(k) || !open(w, nx, ny)) continue;
          seen.add(k);
          if (isTarget(k)) { if (hits.indexOf(d0) < 0) hits.push(d0); }
          else next.push([nx, ny, d0]);
        }
      }
      if (hits.length) return hits;
      frontier = next;
    }
    return [];
  }

  return function drive(w) {
    if (w.state !== "play") return;
    const ghosts = w.ghosts.filter(g => !g.eaten);
    const gcell = g => Math.round(g.x / SCALE) * 1000 + Math.round(g.y / SCALE);
    for (let i = 0; i < w.heroes.length; i++) {
      const h = w.heroes[i];
      if (!h.alive) continue;
      const r1 = lcg(), r2 = lcg();
      const [x, y] = nextCell(h);
      const exits = [];
      for (let d = 0; d < 4; d++) if (open(w, x + DIRS[d][0], y + DIRS[d][1])) exits.push(d);
      if (!exits.length) continue;
      const back = (h.h + 2) % 4;
      let cand = h.moving ? exits.filter(d => d !== back) : exits;
      if (!cand.length) cand = exits;
      let pick;
      if (r1 % 48 === 0) pick = cand[r2 % cand.length];
      else {
        const blocked = new Set();
        let isTarget;
        if (h.pow > 0 && ghosts.length) {
          const gs = new Set(ghosts.map(gcell));
          isTarget = k => gs.has(k);
        } else {
          for (const g of ghosts) {
            const gx = Math.round(g.x / SCALE), gy = Math.round(g.y / SCALE);
            blocked.add(gx * 1000 + gy);
            for (const [dx, dy] of DIRS) blocked.add((gx + dx) * 1000 + gy + dy);
          }
          isTarget = k => w.dots.has(k) || w.energ.has(k);
        }
        let best = bfsDir(w, x, y, cand, isTarget, blocked);
        if (!best.length) best = cand;
        pick = best[r2 % best.length];
      }
      w.setWant(i, pick);
    }
  };
}

function runScenario(Core, sc) {
  let w = Core.createWorld(sc.opts);
  const drive = makeDriver(Core, sc.id);
  const byTick = new Map();
  for (const step of sc.script) {
    if (!byTick.has(step.t)) byTick.set(step.t, []);
    byTick.get(step.t).push(step);
  }
  const hashes = [], sums = [];
  let winTick = -1, sawCool = false;
  // coverage counters (test-only): what stepTick itself did
  const cov = { dots0: w.dots.size, dotsEaten: 0, energEaten: 0, ghostsEaten: 0,
                deaths: 0, naturalDeaths: 0 };
  let lastGhostSet = -1e9;
  for (let t = 0; t < sc.ticks; t++) {
    for (const op of byTick.get(t) || []) {
      switch (op.op) {
        case "start": w.start(); break;
        case "want": w.setWant(op.i, op.d); break;
        case "setPos": w.setPos(op.i, op.x, op.y, op.h); break;
        case "ghostSet": w.ghostSet(op.i, op.x, op.y, op.h, op.rest); lastGhostSet = t; break;
        case "eatAllBut": {
          const keep = new Set(op.keep);
          for (const k of [...w.dots]) if (!keep.has(k)) w.dots.delete(k);
          break;
        }
        case "snapRestore": {
          const w2 = Core.createWorld(sc.opts);
          w2.restore(w.serialize());
          w = w2;
          break;
        }
        default: throw new Error("golden: unknown op " + op.op + " in " + sc.id);
      }
    }
    drive(w);
    const d0 = w.dots.size, en0 = new Set(w.energ);
    const alive0 = w.heroes.map(h => h.alive), eaten0 = w.ghosts.map(g => !!g.eaten);
    w.stepTick();
    if (w.state !== "ready") {             // a reset (cool -> ready) refills the maze
      cov.dotsEaten += Math.max(0, d0 - w.dots.size);
      for (const k of en0) if (!w.energ.has(k)) cov.energEaten++;
    }
    w.ghosts.forEach((g, i) => { if (g.eaten && i < eaten0.length && !eaten0[i]) cov.ghostsEaten++; });
    w.heroes.forEach((h, i) => {
      if (alive0[i] && !h.alive) {
        cov.deaths++;
        if (t - lastGhostSet > 40) cov.naturalDeaths++;   // not caused by a ghostSet op
      }
    });
    if (w.state === "cool") sawCool = true;
    if (winTick < 0 && w.state === "win") winTick = t;
    hashes.push(w.tickHash());
    if (t % 100 === 0) sums.push({ t, s: w.layerChecksums() });
  }
  const r = { hashes, sums, winTick };
  // test-only extras, kept out of deep-equal / JSON
  Object.defineProperty(r, "world", { value: w, enumerable: false });
  Object.defineProperty(r, "sawCool", { value: sawCool, enumerable: false });
  Object.defineProperty(r, "cov", { value: cov, enumerable: false });
  return r;
}

module.exports = { runScenario };
