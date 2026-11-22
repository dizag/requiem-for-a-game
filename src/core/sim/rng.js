// src/core/sim/rng.js — the world's one seeded RNG chain (mulberry32) with
// its draw count. The count only counts: the sequence is bit-identical to the
// plain chain; the position (seed + draws) goes into serialize().
"use strict";

function mulberry32(a){
  return function(){
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// [HYDRATE] RNG-веригата е ЕДНА mulberry32. Броят rndN САМО брои
// тегленията — последователността е бит-идентична с преди (няма отместване
// на seed-калибрираните сценарии; проверено с _hyg-probe.js срещу
// _archive/първия core). Позицията (seed + брой тегления) влиза в
// serialize()-а, защото без нея духовете се различават за ~130 тика.
// -> {rnd, seed, count(), resume(seed, n)}: rnd is w.rnd; resume restarts
// the chain at an absolute position (restore).
function createRng(seed){
  let r0 = mulberry32(seed >>> 0);
  let rndN = 0;
  const rnd = () => { rndN++; return r0(); };
  return {
    rnd,
    seed: seed >>> 0,
    count: () => rndN,
    resume(s, n){
      r0 = mulberry32(s >>> 0);
      for (let i = 0; i < n; i++) r0();
      rndN = n;
    },
  };
}

export { mulberry32, createRng };
