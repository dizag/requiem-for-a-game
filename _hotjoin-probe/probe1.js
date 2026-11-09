
"use strict";
const { createWorld } = require("/Users/dizag/projects/pacman-scroll-maze/pacman-core.js");
// helper rng (same as gate-integrity canary? just local mulberry)
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const rnd = mulberry32(12345);
function frame(){ // random dirs for 4 seats, mostly 0
  const f=[]; for(let i=0;i<4;i++) f.push(rnd()<0.7?0:1+((rnd()*4)|0)); return f;
}
// W1: reference — 4 heroes, seats 2,3 rule-vacant (hero dead from tick 0), seat2 revives at JOIN
const W = createWorld({seed: 4242, nHeroes: 4});
W.start();
// mark heroes 2,3 dead from start:
console.log("heroes initial:", W.heroes.map(h=>({alive:h.alive,x:h.x,y:h.y})));
const REVIVE_T = 900, VAC = [2,3];
const stream = []; const hashes = [];
for(let t=0;t<1500 && W.state==="play";t++){
  const f = frame();
  for(const s of VAC) f[s]=0;
  if(t>=REVIVE_T){ /* seat 2 alive from here */ }
  else f[2]=0;
  // apply revive BEFORE stepping t=REVIVE_T:
  if(t===REVIVE_T){ W.heroes[2].alive=true; W.heroes[2].x=W.heroes[2].sx!==undefined?W.heroes[2].sx:W.heroes[2].x; }
  stream.push(f);
  W.stepTick(f);
  if(t%100===99) hashes.push([t,W.tickHash()]);
}
console.log("ref end state:", W.state, "tick", W.tick);
const refSer = W.serialize();
// W2: late joiner at t=1200 — restore from snapshot taken at t=1200, then continue stream.
// take snapshot mid-run in a fresh replay:
const W3 = createWorld({seed:4242,nHeroes:4}); W3.start();
for(const s of VAC) W3.heroes[s].alive=false;
let snapAt=-1, snapStr=null;
for(let t=0;t<1200 && W3.state==="play";t++){
  if(t===REVIVE_T) W3.heroes[2].alive=true;
  W3.stepTick(stream[t]);
}
const mid = W3.serialize();
// continue W3 to 1500
for(let t=1200;t<stream.length && W3.state==="play";t++){
  if(t===REVIVE_T) W3.heroes[2].alive=true;
  W3.stepTick(stream[t]);
}
console.log("W3 end state:", W3.state, "tick", W3.tick);
console.log("BIT-IDENTICAL:", W3.serialize()===refSer);
// Also check: full replay W4 == W1 (sanity)
const W4 = createWorld({seed:4242,nHeroes:4}); W4.start();
for(const s of VAC) W4.heroes[s].alive=false;
for(let t=0;t<stream.length && W4.state==="play";t++){
  if(t===REVIVE_T) W4.heroes[2].alive=true;
  W4.stepTick(stream[t]);
}
console.log("W4 (full replay from t0 with same rule) identical:", W4.serialize()===refSer);
// Guard: if we NEVER revive seat2, does it diverge at the end? (proves revive has effect → armed gate)
const W5 = createWorld({seed:4242,nHeroes:4}); W5.start();
for(const s of VAC) W5.heroes[s].alive=false;
const stream2 = stream.map((f,i)=>{const g=f.slice(); g[2]=0; return g;});
for(let t=0;t<stream2.length && W5.state==="play";t++) W5.stepTick(stream2[t]);
console.log("W5 (no revive) identical to ref:", W5.serialize()===refSer, "(must be FALSE — revive must matter)");
// Does stepTick even read input for dead heroes? quick probe: does hero2 move while dead?
const W6 = createWorld({seed:99,nHeroes:4}); W6.start();
const h=W6.heroes[2]; h.alive=false;
const p0=[h.x,h.y]; const f6=[1,2,3,1]; // hero2 input = 1
W6.stepTick(f6);
console.log("dead hero moved while dead:", Math.abs(h.x-p0[0])+Math.abs(h.y-p0[1])>0 ? "YES (BAD)" : "no (good)");
// does alive=false survive serialize/restore?
const s6 = W6.serialize();
const W7 = createWorld({seed:1,nHeroes:1}); W7.start();
try { W7.restore(s6); console.log("restore cross-N:", W7.nHeroes, "heroes:", W7.heroes.length, W7.heroes.map(h=>h.alive)); }
catch(e){ console.log("restore cross-N threw:", e.message.slice(0,80)); }
