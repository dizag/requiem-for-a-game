/* _probe-hydrate.js — разширен експеримент за „вземам ТЕКУЩОТО СЪСТОЯНИЕ
   от стаята" (идеята на Адит). Закъснял играч влиза в тик JOIN_T, наваксва
   до live-сега и трябва да ОСТАНЕ бит-идентичен на истината до края.
   V2 = снап + RNG позиция (кандидат-механизъм). V3 = гарел: RNG отметнат
   с +1 тегене (ТРЯБВА да е червен). Минава само ако: V2 чист НАВСЯКО И
   V3 червен НАВСЯКО (оракулът да не е сляп — урокът от 29-те дупки).
   Сверката е тик-по-тик върху snapshot()-оракула + финален пълен снап. */
"use strict";
const zlib = require("zlib");
const fs = require("fs");
const { createWorld } = require("./_hydrate-core.js");
const { canaryRng, canaryFrame } = require("./gate-integrity.js");

const N = 2;
const MAPTXT = (() => { try {
  return fs.readFileSync(require("path").join(__dirname, "mazes/pacman-28x31.txt"), "utf8");
} catch { return null; } })();

function mkWorld(opts){ const w = createWorld(opts); w.start(); return w; }
function streamFor(seed, cap){
  const rand = canaryRng(seed * 7 + N);
  const s = new Array(cap);
  for (let t = 0; t < cap; t++) s[t] = canaryFrame(rand, N);
  return s;
}

function enter(w, cascade, tailSnaps, JOIN_T, liveLen, finalSnap, stream){
  cascade(w);
  let bad = -1, bads = 0;
  for (let t = JOIN_T; t < liveLen && w.state === "play"; t++){
    w.stepTick(stream[t]);
    if (w.snapshot() !== tailSnaps[t]){ if (bad < 0) bad = t; bads++; }
  }
  const silent = bads === 0 && w.snapshot() !== finalSnap;
  return { bads, bad, silent, tail: liveLen - JOIN_T };
}

function runConfig(cfg){
  const { seed, JOIN_T, cap } = cfg;
  const opts = { seed, nHeroes: N };
  if (cfg.mapTxt) opts.layout = cfg.mapTxt;
  const stream = streamFor(seed, cap);

  // ИСТИНА: една непрекъсната стая; дъмп в JOIN_T, после snapshot-и до края.
  const wTrue = mkWorld(opts);
  let dumpJoin = null;
  for (let t = 0; t < cap && wTrue.state === "play"; t++){
    if (t === JOIN_T) dumpJoin = wTrue.dump();
    wTrue.stepTick(stream[t]);
  }
  const liveLen = wTrue.tick;
  if (dumpJoin == null || liveLen - JOIN_T < 200){
    console.log(`${cfg.name}: пропусната (свърши твърде рано при вход ${JOIN_T})`);
    return null;
  }
  // пресъздаема истина за опашката = пак пълен реплей (детерминизъм)
  const wOracle = mkWorld(opts);
  const tailSnaps = new Array(liveLen);
  for (let t = 0; t < liveLen && wOracle.state === "play"; t++){
    wOracle.stepTick(stream[t]); tailSnaps[t] = wOracle.snapshot();
  }
  const finalSnap = wOracle.snapshot();
  const kb = (dumpJoin.length/1024).toFixed(2);
  const gkb = (zlib.gzipSync(dumpJoin).length/1024).toFixed(2);

  const v2 = enter(mkWorld(opts), w => w.load(dumpJoin),
                   tailSnaps, JOIN_T, liveLen, finalSnap, stream);
  const v3 = enter(mkWorld(opts), w => w.load(dumpJoin, { rng: 1 }),
                   tailSnaps, JOIN_T, liveLen, finalSnap, stream);
  console.log(`${cfg.name}: дъмп ${kb}KB raw/${gkb}KB gzip, liveLen ${liveLen}, ` +
    `tail ${v2.tail} тика → V2 размин ${v2.bads}` +
    (v2.bad >= 0 ? ` (от тик ${v2.bad})` : " [ЧИСТ]") +
    ` · V3 размин ${v3.bads}` + (v3.bads > 0 ? " [хванат]" : " [СЛЯП!]") +
    (v2.silent ? " V2-ТИХ РАЗМИН?!" : ""));
  return { v2, v3 };
}

const configs = [];
for (const [seed, JOIN_T, cap] of [
  [4242, 12000, 12500], [4242, 25000, 25500], [4242, 40000, 40500],
  [777, 10000, 12000], [777, 22000, 25000], [20261102, 30000, 33000]])
  configs.push({ name: `arena seed${seed}@${JOIN_T}`, seed, JOIN_T, cap, mapTxt: null });
if (MAPTXT) for (const [seed, JOIN_T, cap] of [
  [4242, 9000, 11558], [4242, 10500, 11558], [555, 4500, 5509], [555, 5000, 5509]])
  configs.push({ name: `pacman28 seed${seed}@${JOIN_T}`, seed, JOIN_T, cap,
                 mapTxt: MAPTXT });
else console.log("(няма mazes/pacman-28x31.txt — само генерирани арени)");

let fails = 0, ran = 0;
console.log("— експеримент: влизане в заварена стая, сверка тик-по-тик до края —");
for (const cfg of configs){
  const r = runConfig(cfg);
  if (r){ ran++; if (r.v2.bads > 0 || r.v2.silent || r.v3.bads === 0) fails++; }
}
console.log("");
console.log(fails === 0
  ? `ВСИЧКИ ${ran} КОНФИГУРАЦИИ: V2 чист + V3 хванат → текущото състояние ` +
    "(с RNG-позицията) Е валиден и ПРОВЕРИМ начин за вход по всяко време."
  : `ПРОБЛЕМ в ${fails} от ${ran} конфигурации — ви по-горе.`);
process.exitCode = fails === 0 ? 0 : 1;
