
"use strict";
const { createWorld } = require("/Users/dizag/projects/pacman-scroll-maze/pacman-core.js");
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const rnd = mulberry32(12345);
const CAP=1500, REVIVE_T=900, VAC=[2,3];
// shared stream: seats 0,1 always random-ish input; seat2 real input only from REVIVE_T; seat3 none
const stream=[]; const dirs=[0,1,2,3,4];
for(let t=0;t<CAP;t++){ const f=[]; for(let i=0;i<4;i++){
  if(VAC.includes(i) && t<REVIVE_T) f.push(0);
  else f.push(rnd()<0.65?0:dirs[1+((rnd()*4)|0)]); } stream.push(f); }
function mkWorld(seed){
  const w = createWorld({seed, nHeroes:4});
  for(const s of VAC) w.heroes[s].alive=false;   // declared rule: vacant seats dead from tick 0
  w.start();
  for(const s of VAC) w.heroes[s].moving=false;  // start() sets moving only for alive — sanity
  return w;
}
// reference
const W1 = mkWorld(4242);
const snaps=[];
for(let t=0;t<CAP && W1.state==="play";t++){
  if(t===REVIVE_T) W1.heroes[2].alive=true;      // JOIN stream event, same tick everywhere
  W1.stepTick(stream[t]);
  snaps.push(W1.snapshot());
}
const refEnd = W1.snapshot(), refLen = snaps.length;
console.log("ref:", W1.state, "ticks", refLen);
// 1) full replay (stream-replay hydration from t=0)
const W4 = mkWorld(4242);
let bad1=-1;
for(let t=0;t<refLen && W4.state==="play";t++){
  if(t===REVIVE_T) W4.heroes[2].alive=true;
  W4.stepTick(stream[t]);
  if(t%100===99 && W4.snapshot()!==snaps[t]){ bad1=t; break; }
}
console.log("full-replay identical:", bad1<0 && W4.snapshot()===refEnd, bad1<0?"":"diverged@"+bad1);
// 2) SPLIT: fresh world, restore snapshot at t=1000, replay rest
const W5 = mkWorld(4242);
// snapshot must come FROM ref-style run: take from a fresh full run at 1000
const W6 = mkWorld(4242);
for(let t=0;t<1000 && W6.state==="play";t++){ if(t===REVIVE_T) W6.heroes[2].alive=true; W6.stepTick(stream[t]); }
const midSer = W6.serialize();
const W7 = createWorld({seed:123, nHeroes:1}); // build from wire N — must come from restored data
W7.restore(midSer);
for(let t=1000;t<refLen && W7.state==="play";t++){ W7.stepTick(stream[t]); }
console.log("mid-snapshot restore identical:", W7.snapshot()===refEnd, "| restored heroes alive:", W7.heroes.map(h=>h.alive).join(","), "| state", W7.state);
// 3) ARMED GUARD: same but revive omitted -> must diverge
const W8 = mkWorld(4242);
let badG=false;
for(let t=0;t<refLen && W8.state==="play";t++){ W8.stepTick(stream[t].slice()); if(W8.snapshot()!==snaps[t]){badG=true;break;} }
console.log("guard: no-revive diverges:", badG, "(must be TRUE)");
// timing of hydration
const t0=Date.now(); const W9=mkWorld(4242);
for(let t=0;t<refLen && W9.state==="play";t++){ if(t===REVIVE_T) W9.heroes[2].alive=true; W9.stepTick(stream[t]); }
console.log("full replay of", refLen, "ticks in", Date.now()-t0, "ms");
