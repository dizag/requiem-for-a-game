/* test-hydrate.js — production gate на стъпка А (HANDOFF-latejoin-v1).
   Шаблона е _probe-hydrate.js (доказаният златен стандарт), но сверката е
   вдигната: per-tick tickHash + финален пълен serialize(). Причината:
   snapshot() НЕ вижда реда на dots (само size-а) нито bacc/camTarget —
   при само-снимкова сверка гарелът с разбъркан ред би бил НЕВИДИМ.

   Секции:
   (a) двоен реплей — детерминизъм на ядрото (без splice);
   (b) реплей-от-0 срещу restore+tail — бит-идентичност до края, опашка
       >= 200 тика; къса опашка е ЧЕРВЕНА, не се пропуска (пропускането
       скиваше покритие при probe-а);
   (c) слепи гарели при ВСЕКИ конфигурационен опашка: RNG маркер+1 и
       разбъркан dots-ред. И двата ТРЯБВА да се хванат; нехванат гарел
       значи сляпа сверка -> gate-ът е червен и оправята е по сверката.

   Пускане: node test-hydrate.js  (exit 0 = зелено; изход в _*.log файл) */
"use strict";
const zlib = require("zlib");
const fs = require("fs");
const path = require("path");
const { createWorld } = require("./pacman-core.js");
const { canaryRng, canaryFrame } = require("./gate-integrity.js");

const N = 2;
const TAIL_MIN = 200;
let fails = 0;

const MAPTXT = (() => {
  // the old core knows no T: the map's towers come as o (tools/maps.cjs)
  try { return require("./tools/maps.cjs").oldCoreText(fs.readFileSync(path.join(__dirname, "mazes", "pacman-28x31.txt"), "utf8")); }
  catch { return null; }
})();
if (!MAPTXT){
  console.log("ЛИПСВА mazes/pacman-28x31.txt — фиксираната карта е полюс на");
  console.log("ядрото; без нея тестът е невярен. СПИРАМ (не пропускам).");
  process.exit(1);
}

function mkWorld(opts){ const w = createWorld(opts); w.start(); return w; }
function streamFor(seed, cap){
  const rand = canaryRng(seed * 7 + N);
  const s = new Array(cap);
  for (let t = 0; t < cap; t++) s[t] = canaryFrame(rand, N);
  return s;
}

/* ================= (a) двоен реплей ================= */
console.log("(a) ДВОЕН РЕПЛЕЙ — детерминизъм на ядрото");
console.log("    (snapshot+tickHash всеки тик); вход = seed-вана canary-верига");
for (const cfg of [
    {label: "arena 4242 (3000 тика)", seed: 4242, cap: 3000},
    {label: "pacman28 555 (до края)", seed: 555, cap: 15000, layout: MAPTXT},
  ]){
  const opts = { seed: cfg.seed, nHeroes: N };
  if (cfg.layout) opts.layout = cfg.layout;
  const stream = streamFor(cfg.seed, cfg.cap);
  const wA = mkWorld({...opts}), wB = mkWorld({...opts});
  let bad = -1;
  for (let t = 0; t < cfg.cap && wA.state === "play"; t++){
    wA.stepTick(stream[t].slice()); wB.stepTick(stream[t].slice());
    if (wA.snapshot() !== wB.snapshot() || wA.tickHash() !== wB.tickHash()){
      bad = t; break;
    }
  }
  if (bad < 0) console.log(`  ${cfg.label}: ЧИСТ (${wA.tick} тика)`);
  else {
    console.log(`  ${cfg.label}: РАЗМИНА от тик ${bad} — ядрото не е детерминистично`);
    fails++;
  }
}

/* ============ (b)+(c) restore + гарели ============ */
console.log("\n(b)+(c) RESTORE срещу реплей-от-0 + слепи гарели");
console.log("    сверка: tickHash всеки тик от опашката + финален serialize();");
console.log(`    опашка >= ${TAIL_MIN} тика (къса = червена, не се пропуска)`);

function joinerRun(payload, JOIN, E, stream, tailHash, finalSer, opts){
  const w = mkWorld({...opts});
  w.restore(payload);
  let bad = -1, bads = 0;
  for (let t = JOIN; t < E; t++){
    w.stepTick(stream[t]);
    if (w.tickHash() !== tailHash[t]){ if (bad < 0) bad = t; bads++; }
  }
  return {bads, bad, serMatch: w.serialize() === finalSer, tail: E - JOIN};
}

function reportCanary(name, r){
  const pl = `${r.bads}/${r.tail}` + (r.bad >= 0 ? ` (първи разминаване #${r.bad})` : "");
  if (r.bads > 0 || !r.serMatch){
    let note = `хванат ${pl}`;
    if (r.bads === 0) note += " — САМО по финалния serialize";
    if (r.bads > 0 && r.serMatch) note += " — опашката се самозачисти (биха го видели само per-tick проверките)";
    console.log(`    ${name}: ${note}`);
  } else {
    console.log(`    ${name}: НЕХВАНАТ — нито per-tick сверката, нито финалната`);
    console.log("      го видят. СВЕРКАТА Е СЛЯПА — тя се оправя, не физиката.");
    fails++;
  }
}

function runConfig(label, opts, cap, joinSpec){
  const stream = streamFor(opts.seed, cap);
  // Пас 1: само дължината. Същият stream => същата физика, предминаването
  // не е измама — то дава реалния край, спрямо който мерим JOIN-а.
  const wLen = mkWorld({...opts});
  for (let t = 0; t < cap && wLen.state === "play"; t++) wLen.stepTick(stream[t]);
  const E = wLen.tick;
  const joins = joinSpec.map(j => (typeof j === "function") ? j(E) : j);
  // Пас 2: оркулът. Опашковите хашове се записват ОТ НЕГО (от реплей-от-0),
  // същите после се сравняват с restore-надинтияcontinuation.
  const wTrue = mkWorld({...opts});
  const tailHash = new Array(E);
  const dumps = new Map();
  for (let t = 0; t < E; t++){
    for (const j of joins) if (t === j) dumps.set(j, wTrue.serialize());
    wTrue.stepTick(stream[t]);
    tailHash[t] = wTrue.tickHash();
  }
  const finalSer = wTrue.serialize();

  for (const JOIN of joins){
    const tail = E - JOIN;
    const tag = `${label} JOIN@${JOIN}`;
    if (JOIN < 0 || tail < TAIL_MIN){
      console.log(`  ${tag}: НЕУСПЕХ — опашка ${tail} < ${TAIL_MIN} (или JOIN<0);`);
      console.log("    къса опашка е ЧЕРВЕНА, не се пропуска.");
      fails++;
      continue;
    }
    const dumpJoin = dumps.get(JOIN);
    const kb = (n) => (n / 1024).toFixed(1) + " KB";
    console.log(`\n  ${tag}: ${tail}-тиков опашка, край=${wTrue.state}, ` +
                `снап ${kb(dumpJoin.length)} raw / ` +
                `${kb(zlib.gzipSync(Buffer.from(dumpJoin)).length)} gz`);
    const clean = joinerRun(dumpJoin, JOIN, E, stream, tailHash, finalSer, opts);
    if (clean.bads === 0 && clean.serMatch)
      console.log(`    ЧИСТ: 0/${clean.tail} hash-разминавания, serialize съвпада`);
    else {
      console.log(`    НЕЧИСТ: ${clean.bads}/${clean.tail} разминавания` +
                  (clean.serMatch ? "" : " + различен serialize") +
                  " — възстановяването разминава физиката");
      fails++;
    }
    // гарел 1: RNG-маркерът с едно тегене напред (probe V3; там хванат 10/10)
    const d1 = JSON.parse(dumpJoin); d1.rn += 1;
    reportCanary("гарел RNG+1",
      joinerRun(JSON.stringify(d1), JOIN, E, stream, tailHash, finalSer, opts));
    // гарел 2: разбъркан dots-ред при ЕДИЩА membership. Физиката е
    // идентична (пътите пипат dots само през .has/.size/.delete), затова
    // snapshot би бил сляп — изискваме tickHash да го гръмне от тик 0.
    const d2 = JSON.parse(dumpJoin);
    const a = d2.dots.slice();
    for (let i = 0; i + 1 < a.length; i += 2){ const t = a[i]; a[i] = a[i + 1]; a[i + 1] = t; }
    if (a.join(",") === d2.dots.join(",")){
      console.log("    гарел dots: НЕУСПЕХ — редът не се разбърка (малък масив?)");
      fails++; continue;
    }
    d2.dots = a;
    reportCanary("гарел dots-разбъркван",
      joinerRun(JSON.stringify(d2), JOIN, E, stream, tailHash, finalSer, opts));
  }
}

const CONFIGS = [
  {label: "arena 4242 J12k",   seed: 4242,     cap: 12500, joins: [12000]},
  {label: "arena 4242 J25k",   seed: 4242,     cap: 25500, joins: [25000]},
  {label: "arena 4242 J40k",   seed: 4242,     cap: 40500, joins: [40000]},
  {label: "arena 777 J10k",    seed: 777,      cap: 12000, joins: [10000]},
  {label: "arena 777 J22k",    seed: 777,      cap: 25000, joins: [22000]},
  {label: "arena 20261102 J30k", seed: 20261102, cap: 33000, joins: [30000]},
  // Фиксираната карта: JOIN спрямо РЕАЛНИЯ край на играта (5.5k–11.5k), не
  // фиксиран номер — при фиксиран номер промененият с seed-а край би
  // скрил или смачкал опашката.
  {label: "pacman28 4242", seed: 4242, cap: 15000, layout: MAPTXT,
   joins: [E => E - 2500, E => E - 800]},
  {label: "pacman28 555",  seed: 555,  cap: 15000, layout: MAPTXT,
   joins: [E => E - 2000, E => E - 600]},
];
for (const cfg of CONFIGS){
  const opts = { seed: cfg.seed, nHeroes: N };
  if (cfg.layout) opts.layout = cfg.layout;
  runConfig(cfg.label, opts, cfg.cap, cfg.joins);
}

console.log("\n" + (fails
  ? `${fails} ЧЕРВЕНИ точки — стъпка А не мина`
  : "ЗЕЛЕНО: restore ражда бит-идентично продължение; двата слепи гарела " +
    "се хващат във всички опашки"));
process.exitCode = fails ? 1 : 0;
