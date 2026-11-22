// art-bombs.mjs — helpers of the artifacts bomb tests (artifacts-bombs-hits
// and artifacts-bombs-hurt; split in the follow-up 2026-11-22, files under
// 300 lines): a started world with resting ghosts, a free cell far from
// everything, and a flame put straight into the layer.
const { artOf } = await import("../../src/plugins/artifacts/layer.js");
const { keyOf, cellOf } = await import("../../src/core/machine/util.js");

export const FAR = 1e9;
// a started world, every ghost resting where it is, no box queued
export function started(Core, opts){
  const w = Core.createWorld(opts);
  w.start(); w.stepTick();
  for (const g of w.ghosts) g.rest = FAR;
  w.spawnQueue = [];
  return w;
}
// an open cell in the top half, at least `gap` cells (Manhattan) from every
// hero, every ghost and every nest cell
export function freeCell(w, gap = 6, skip = []){
  const far = (x, y, m) => Math.abs(cellOf(m).x - x) + Math.abs(cellOf(m).y - y) > gap;
  for (let y = 1; y < w.ROWS / 2; y++)
    for (let x = 1; x < w.COLS - 1; x++){
      const ok = w.cell(x, y) && w.heroes.every(h => far(x, y, h)) && w.ghosts.every(g => far(x, y, g)) &&
        w.gsawns.every(([nx, ny]) => Math.abs(nx - x) + Math.abs(ny - y) > gap) &&
        skip.every(([sx, sy]) => Math.abs(sx - x) + Math.abs(sy - y) > gap);
      if (ok) return [x, y];
    }
  throw new Error("no free cell");
}
// a flame on (x, y) of a new bomb of hero `by`, burning for `left` ticks
export function burn(w, x, y, by, left = w.numbers.BOMB_FLAME){
  const s = artOf(w);
  s.flames.push({ id: s.nextBomb, key: keyOf(x, y), left, by });
  s.nextBomb += 1;
}
