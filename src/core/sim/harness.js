// src/core/sim/harness.js — the test injections (harness, render, bot):
// put a hero or a ghost somewhere, set a want, read hero 0 in cells.
"use strict";
import { SCALE } from "../units.js";

// sets w.setPos, w.ghostSet, w.setWant, w.snap0
function installHarness(w){
  // тестови инжекции (само за харнеса; render/бот ги ползват)
  w.setPos = function(i, xCell, yCell, h){
    const p = w.heroes[i];
    if (!p) return;
    p.x = Math.round(xCell * SCALE); p.y = Math.round(yCell * SCALE);
    p.h = h; p.want = h; p.moving = true;
  };
  w.ghostSet = function(i, xCell, yCell, h, rest){
    const g = w.ghosts[i];
    if (!g) return;
    g.x = Math.round(xCell * SCALE); g.y = Math.round(yCell * SCALE);
    g.h = h; g.rest = rest; g.moving = true;
  };
  w.setWant = function(i, dir){
    const p = w.heroes[i];
    if (p) p.want = dir;
  };
  w.snap0 = function(){
    const h = w.heroes[0];
    return { state: w.state, x: h.x / SCALE, y: h.y / SCALE, h: h.h,
             want: h.want, moving: h.moving, score: h.score,
             dist: w.dots0 - w.dots.size };
  };
}

export { installHarness };
