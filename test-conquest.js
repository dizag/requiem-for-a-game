// test-conquest.js — гейтове за режима „завладей своя лабиринт" (фаза A).
//   G1 golden: classic-режимът е бит-идентичен с ядрото преди фаза A —
//      7 конфига × 600 тика, сгънат tickHash срещу закован GOLDEN.
//   G2 превключвател: createWorld({mode}) — classic (default) / conquest;
//      непознат режим хвърля; serialize/restore носят режима.
"use strict";
const fs = require("fs");
const path = require("path");
const { createWorld, fnv1a } = require("./pacman-core.js");

let fail = 0;
function ok(cond, label, detail){
  if (cond){ console.log("PASS " + label + (detail ? " — " + detail : "")); }
  else { fail++; console.log("FAIL " + label + (detail ? " — " + detail : "")); }
}
function mulberry32(a){
  return function(){
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- G1: golden classic hashes ---------------------------------------
const WEAVE = fs.readFileSync(path.join(__dirname, "mazes/weave-50x70.txt"), "utf8");
const CONFIGS = [];
for (const seed of [1, 11, 23])
  for (const nHeroes of [1, 4]) CONFIGS.push({ name: "seed" + seed + "/n" + nHeroes, opts: { seed, nHeroes } });
CONFIGS.push({ name: "weave/seed7/n4", opts: { seed: 7, nHeroes: 4, layout: WEAVE } });

function runGolden(opts, ticks){
  const w = createWorld(opts);
  const r = mulberry32((opts.seed ^ 0x5eed) >>> 0);
  w.start();
  let acc = fnv1a("");
  for (let t = 0; t < ticks; t++){
    const frame = [];
    for (let i = 0; i < w.nHeroes; i++)
      frame.push(r() < 0.85 ? 0 : 1 + ((r() * 3) | 0));
    w.stepTick(frame);
    acc = fnv1a("," + w.tickHash(), acc);
  }
  return acc;
}

// Взети на ядрото СЛЕД Task 0 (61c16c1), преди превключвателя.
const GOLDEN = {
  "seed1/n1": 2261518254, "seed1/n4": 597293753,
  "seed11/n1": 4210619605, "seed11/n4": 2429278269,
  "seed23/n1": 3845067194, "seed23/n4": 1178676892,
  "weave/seed7/n4": 2793079540,
};
for (const c of CONFIGS){
  const got = runGolden(c.opts, 600);
  ok(got === GOLDEN[c.name], "G1 golden " + c.name, "получен " + got + " очакван " + GOLDEN[c.name]);
}

// ---------- G2: превключвател на режима -------------------------------------
const wc = createWorld({ seed: 1 });
ok(wc.mode === "classic" && wc.cq === null, "G2a default = classic, cq null",
   "mode=" + wc.mode + " cq=" + JSON.stringify(wc.cq));
const wc2 = createWorld({ seed: 1, mode: "classic" });
ok(wc2.mode === "classic" && wc2.cq === null, "G2b mode:classic, cq null");
const wq = createWorld({ seed: 1, mode: "conquest" });
ok(wq.mode === "conquest" && wq.cq !== null && typeof wq.cq === "object",
   "G2c mode:conquest, cq обект", "mode=" + wq.mode + " cq=" + JSON.stringify(wq.cq));
let thrown = null;
try { createWorld({ seed: 1, mode: "bogus" }); } catch (e){ thrown = e; }
ok(!!thrown && /^mode: /.test(thrown.message), "G2d mode:bogus хвърля (съобщение \"mode: ...\")",
   thrown ? thrown.message : "не хвърли");
// serialize/restore носят режима; стар снап без `mo` = classic
const sq = JSON.parse(wq.serialize());
ok(sq.mo === "conquest" && sq.cq !== null, "G2e serialize носи mo/cq", "mo=" + sq.mo);
const rq = createWorld({ seed: 1 });
rq.restore(wq.serialize());
ok(rq.mode === "conquest" && rq.cq !== null && rq.tickHash() === wq.tickHash(),
   "G2f restore на conquest-снап = conquest, същият tickHash");
const old = JSON.parse(wc.serialize()); delete old.mo; delete old.cq;
const ro = createWorld({ seed: 1, mode: "conquest" });
ro.restore(JSON.stringify(old));
ok(ro.mode === "classic" && ro.cq === null && ro.tickHash() === wc.tickHash(),
   "G2g снап без mo се възстановява като classic");

console.log(fail === 0 ? "== TEST-CONQUEST: ВСИЧКО ЗЕЛЕНО ==" : "== TEST-CONQUEST: " + fail + " FAIL-a ==");
process.exit(fail ? 1 : 0);
