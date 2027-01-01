// src/core/sim/spots.js — where bodies stand at the start: the reach of
// the hero start (reachFrom), the heroes' start spots (freeSpots), a seat's
// entry cell (entrySpot) and a new hero (newHero). Pure: no rnd.
"use strict";
import { SCALE, DIRS } from "../units.js";
import { keyOf as cellAt } from "../machine/util.js";

// c: {w, NUM, KILL2, COLS, PSX, PSY, nHeroes, openNeighbors} ->
// {reachFrom, freeSpots, entrySpot, newHero}
function installSpots(c){
  const { w, NUM, KILL2, COLS, PSX, PSY, nHeroes, openNeighbors } = c;
  function reachFrom(sx, sy){
    // BFS през отворените клетки: точки и духове само в достъпната зона —
    // „обери всички точки" да е реална цел, без недостижими джобове.
    const set = new Set([sy * COLS + sx]);
    const q = [[sx, sy]];
    while (q.length){
      const [x, y] = q.pop();
      for (const [dx, dy] of DIRS){
        const nx = x + dx, ny = y + dy, k = ny * COLS + nx;
        if (!w.cell(nx, ny) || set.has(k)) continue;
        set.add(k); q.push([nx, ny]);
      }
    }
    return set;
  }

  // Героите НЕ раждат в една клетка: при 6-ма е тълпа, а с взаимното
  // убийство щяха да се избият още в тик 0. Търсим отворени клетки по
  // спирала около старта — без rnd(), за да остане светът възпроизводим.
  // spawn.heroGap: no two start spots closer (mc, squared here)
  const GAP2 = NUM.HERO_GAP * NUM.HERO_GAP;
  // a map with a centre portal (w.entryCell): all of them stand in it, held
  // and untouchable until they come out one by one (plugins/gates)
  const inGate = (n) => Array.from({ length: n }, () => w.entryCell.slice());
  function freeSpots(n){
    if (w.entryCell) return inGate(n);
    const out = [], sx = PSX, sy = PSY;
    for (let r = 0; r <= NUM.HERO_RING && out.length < n; r++){
      for (let dy = -r; dy <= r && out.length < n; dy++)
        for (let dx = -r; dx <= r && out.length < n; dx++){
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const gx = sx + dx, gy = sy + dy;
          if (!w.cell(Math.round(gx), Math.round(gy))) continue;
          if (out.some(q => ((q[0] - gx) * (q[0] - gx) + (q[1] - gy) * (q[1] - gy)) * SCALE * SCALE < GAP2)) continue;
          out.push([gx, gy]);
        }
    }
    while (out.length < n) out.push([sx, sy]);
    return out;
  }
  // Siege Task 16 (spec §7.1 "Къде влиза нападателят"): the cell a seat
  // enters at: its start spot, or the nearest open cell (BFS from it,
  // neighbours in DIRS order) with no other alive hero and no ghost (eyes
  // aside) closer than KILL2 to its centre; none free = the start spot.
  // Pure, no w.rnd() draw.
  function entrySpot(seat){
    if (w.entryCell) return w.entryCell.slice();
    const sp = freeSpots(Math.max(nHeroes, seat + 1))[seat];
    const sx = Math.round(sp[0]), sy = Math.round(sp[1]);
    const near = (o, px, py) => (o.x - px) * (o.x - px) + (o.y - py) * (o.y - py) < KILL2;
    const free = (x, y) => {
      const px = x * SCALE, py = y * SCALE;
      for (const o of w.heroes) if (o.id !== seat && o.alive && near(o, px, py)) return false;
      for (const g of w.ghosts) if (!g.eaten && near(g, px, py)) return false;
      return true;
    };
    const seen = new Set([cellAt(sx, sy)]), q = [[sx, sy]];
    for (let i = 0; i < q.length; i++){
      const [x, y] = q[i];
      if (free(x, y)) return [x, y];
      for (const [nx, ny] of openNeighbors(x, y)){
        const k = cellAt(nx, ny);
        if (!seen.has(k)){ seen.add(k); q.push([nx, ny]); }
      }
    }
    return [sx, sy];
  }
  function newHero(i, sp){
    return { id: i, x: sp[0] * SCALE, y: sp[1] * SCALE, h: 0, want: 0,
             moving: false, rest: 0, alive: true, done: false, deadTo: null,
             score: 0, side: 0, inWall: 0, pow: 0, hp: NUM.HERO_HP,
             camTarget: 0, lastTurnDir: -1 };
  }
  return { reachFrom, freeSpots, entrySpot, newHero };
}

export { installSpots };
