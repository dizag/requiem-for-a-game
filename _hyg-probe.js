/* _hyg-probe.js — доказателство, че rnd-обвивката с брояч НЕ е отместила
   RNG-веригата: старият core (_archive/pacman-core-pre-hydrate.js, зашит
   еталон) срещу новия pacman-core.js. Един и същи seed + един и същ входен
   поток, сравнение snapshot() И tickHash() на всеки тик. Каквото и да е
   отместване на тегенията щеше да гръмне веднага (духовете divergват за
   ~130 тика). Това е еднократният инструмент за стъпка А, т.2. */
"use strict";
const fs = require("fs");
const oldCore = require("./_archive/pacman-core-pre-hydrate.js");
const newCore = require("./pacman-core.js");
const { canaryRng, canaryFrame } = require("./gate-integrity.js");
const N = 2;
const MAPTXT = fs.readFileSync(__dirname + "/mazes/pacman-28x31.txt", "utf8");
let fails = 0;
const configs = [
  {name: "arena 4242", seed: 4242, cap: 3000},
  {name: "arena 777", seed: 777, cap: 3000},
  {name: "pacman28 seed 4242", seed: 4242, cap: 3000, mapTxt: MAPTXT},
  {name: "pacman28 seed 555", seed: 555, cap: 3000, mapTxt: MAPTXT},
];
for (const cfg of configs){
  const optsOld = { seed: cfg.seed, nHeroes: N };
  const optsNew = { seed: cfg.seed, nHeroes: N };
  if (cfg.mapTxt){ optsOld.layout = cfg.mapTxt; optsNew.layout = cfg.mapTxt; }
  const wO = oldCore.createWorld(optsOld); wO.start();
  const wN = newCore.createWorld(optsNew); wN.start();
  // ДВЕ НЕЗАВИСИМИ вериги: input-.stream е единствен — еднакви кадри за двата
  // света; canaryRng е seed-вана, не Math.random (харт-рул №3 на скила).
  const rand = canaryRng(cfg.seed * 7 + N);
  let bad = -1, nRngOld = -1, nRngNew = -1;
  for (let t = 0; t < cfg.cap && wO.state === "play"; t++){
    const f = canaryFrame(rand, N);
    wO.stepTick(f.slice()); wN.stepTick(f.slice());
    if (bad < 0 && (wO.snapshot() !== wN.snapshot() ||
                    wO.tickHash() !== wN.tickHash())){ bad = t; break; }
  }
  // броячът на новия core трябва да е приключил ЕДНАКВО с дължината на
  // реплейна — ако има отместване, ще личи по разминаване на горните
  // hash-ове; тук вадим самото число за документа
  if (bad < 0){
    nRngNew = JSON.parse(wN.serialize()).rn;
    console.log(`  ${cfg.name}: ЧИСТ — ${wO.tick} тика, snapshot+tickHash ` +
                `съвпадат всеки тик; rnd-тегения в новия core: ${nRngNew}`);
  } else {
    console.log(`  ${cfg.name}: ОТМЕСТВАНЕ на веригата от тик ${bad} — ` +
                `обвивката е разместила тегенията`);
    fails++;
  }
}
console.log(fails ? `\n${fails} КОНФИГА С ОТМЕСТВАНЕ — спирам, не допускам` :
            "\nБЕЗ ОТМЕСТВАНЕ — seed-калибровките са живи");
process.exitCode = fails;
