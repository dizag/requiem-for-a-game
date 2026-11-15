// run.cjs — runScenario(Core, sc) -> {hashes, sums, winTick}
// Drives one golden scenario on any core that exposes the old world API
// (createWorld, fnv1a; world: start, stepTick, setWant, setPos, ghostSet,
// dots, serialize/restore, tickHash, layerChecksums, state).
// Per tick t: script ops for t, then the scenario-local turn LCG, then
// stepTick(), then hashes[t] = tickHash(); sums every 100 ticks (t % 100 === 0).
"use strict";

function runScenario(Core, sc) {
  let w = Core.createWorld(sc.opts);
  // Turn inputs: scenario-local LCG, never w.rnd. Seed = fnv1a(sc.id).
  let s = Core.fnv1a(sc.id) >>> 0;
  const lcg = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0);
  const gap = () => 7 + (lcg() % 17);              // 7..23 ticks
  let nextTurn = gap();
  const byTick = new Map();
  for (const step of sc.script) {
    if (!byTick.has(step.t)) byTick.set(step.t, []);
    byTick.get(step.t).push(step);
  }
  const hashes = [], sums = [];
  let winTick = -1, sawCool = false;
  for (let t = 0; t < sc.ticks; t++) {
    for (const op of byTick.get(t) || []) {
      switch (op.op) {
        case "start": w.start(); break;
        case "want": w.setWant(op.i, op.d); break;
        case "setPos": w.setPos(op.i, op.x, op.y, op.h); break;
        case "ghostSet": w.ghostSet(op.i, op.x, op.y, op.h, op.rest); break;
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
    if (t === nextTurn) {
      for (let i = 0; i < w.heroes.length; i++) w.setWant(i, lcg() % 4);
      nextTurn = t + gap();
    }
    w.stepTick();
    if (w.state === "cool") sawCool = true;
    if (winTick < 0 && w.state === "win") winTick = t;
    hashes.push(w.tickHash());
    if (t % 100 === 0) sums.push({ t, s: w.layerChecksums() });
  }
  const r = { hashes, sums, winTick };
  // test-only extras, kept out of deep-equal / JSON
  Object.defineProperty(r, "world", { value: w, enumerable: false });
  Object.defineProperty(r, "sawCool", { value: sawCool, enumerable: false });
  return r;
}

module.exports = { runScenario };
