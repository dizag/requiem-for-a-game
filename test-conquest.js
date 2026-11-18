// test-conquest.js — гейтове за режима „завладей своя лабиринт" (фаза A).
//   G1 golden: classic-режимът е бит-идентичен с ядрото преди фаза A —
//      7 конфига × 600 тика, сгънат tickHash срещу закован GOLDEN.
//   G2 превключвател: createWorld({mode}) — classic (default) / conquest;
//      непознат режим хвърля; serialize/restore носят режима (и кулите).
//   T  кули: 4 ъглови кули — правило, не-точка, енерджъри в tick 0, вземане,
//      layerChecksums покриват conquest-суфикса.
//   W  къси случайни енерджъри; победа = 4 кули + всички точки.
//   F  провал → изчакване (coolTicks) → нулиране на лабиринта → нов опит.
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
// the old core knows no T: the maps' towers come as o (tools/maps.cjs)
const { oldCoreText } = require("./tools/maps.cjs");
const WEAVE = oldCoreText(fs.readFileSync(path.join(__dirname, "mazes/weave-50x70.txt"), "utf8"));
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
// G2f+: кулите преживяват serialize/restore (взета кула 0 → нов conquest-свят)
if (!(wq.cq && wq.cq.towers)) ok(false, "G2f+ взета кула преживява serialize/restore", "няма w.cq.towers");
else {
  const a = createWorld({ seed: 2, mode: "conquest" });
  a.start();
  const k0 = a.cq.towers[0].key;
  a.setPos(0, (k0 / 1000) | 0, k0 % 1000, a.DIRS.findIndex(v => a.cell(((k0 / 1000) | 0) + v[0], (k0 % 1000) + v[1])));
  a.stepTick([0]);
  const b = createWorld({ seed: 2, mode: "conquest" });
  b.restore(a.serialize());
  ok(a.cq.towers[0].taken === true && b.cq.towers[0].taken === true &&
     b.cq.towers !== a.cq.towers && b.snapshot() === a.snapshot() &&
     b.tickHash() === a.tickHash() && b.isTower(k0) === 0,
     "G2f+ взета кула преживява serialize/restore", b.snapshot().slice(b.snapshot().indexOf("|Q")));
  for (let t = 0; t < 200; t++){ a.stepTick([t % 5 ? 0 : 1]); b.stepTick([t % 5 ? 0 : 1]); }
  ok(b.tickHash() === a.tickHash(), "G2f+ след restore 200 тика в синхрон");
}
const old = JSON.parse(wc.serialize()); delete old.mo; delete old.cq;
const ro = createWorld({ seed: 1, mode: "conquest" });
ro.restore(JSON.stringify(old));
ok(ro.mode === "classic" && ro.cq === null && ro.tickHash() === wc.tickHash(),
   "G2g снап без mo се възстановява като classic");

// ---------- T: четирите ъглови кули (Task 2) --------------------------------
//   кула i = достижима отворена клетка с мин. Манхатън до ъгъл i
//   (0 TL, 1 TR, 2 BR, 3 BL); равенство → първата при row-major скан.
const PACMAN = oldCoreText(fs.readFileSync(path.join(__dirname, "mazes/pacman-28x31.txt"), "utf8"));
const POW_MS = 8000;
const tw = w => (w.cq && w.cq.towers) || [];   // без кули (преди Task 2) = []
function bruteTowers(w){
  const C = [[0, 0], [w.COLS - 1, 0], [w.COLS - 1, w.ROWS - 1], [0, w.ROWS - 1]];
  return C.map(([cx, cy]) => {
    let best = -1, bd = Infinity;
    for (let y = 0; y < w.ROWS; y++)
      for (let x = 0; x < w.COLS; x++){
        if (!w.reach.has(y * w.COLS + x)) continue;
        const d = Math.abs(x - cx) + Math.abs(y - cy);
        if (d < bd){ bd = d; best = x * 1000 + y; }
      }
    return best;
  });
}
function checkTowerRule(w, tag){
  const T = (w.cq && w.cq.towers) || [];
  const keys = T.map(t => t.key);
  ok(T.length === 4 && T.every(t => t.taken === false), tag + " 4 кули, всички невзети",
     JSON.stringify(T));
  ok(keys.length === 4 && keys.every(k => w.reach.has((k % 1000) * w.COLS + ((k / 1000) | 0))),
     tag + " всяка кула е достижима");
  const exp = bruteTowers(w);
  ok(JSON.stringify(keys) === JSON.stringify(exp), tag + " кулите = мин. Манхатън до ъглите",
     "получени " + keys + " очаквани " + exp);
  ok(new Set(keys).size === 4, tag + " кулите са различни");
  ok(typeof w.isTower === "function" && keys.length === 4 &&
     keys.every((k, i) => w.isTower(k) === i) && w.isTower(-1) === -1, tag + " isTower(key) = индекс, иначе -1");
}
// T1 генератор 50×70
for (const seed of [1, 2, 3]) checkTowerRule(createWorld({ seed, mode: "conquest" }), "T1 seed" + seed);
// T2 фиксирани карти
const wP = createWorld({ seed: 5, mode: "conquest", layout: PACMAN });
checkTowerRule(wP, "T2 pacman");
checkTowerRule(createWorld({ seed: 5, mode: "conquest", layout: WEAVE }), "T2 weave");
// На pacman правилото дава горния/долния открит ред до ъглите — НЕ файловите
// ъглови `o` (те са 2–5 клетки навътре). Заковано тук; виж отчета на Task 2.
{
  const got = tw(wP).map(t => t.key).join(",");
  const exp = [1003, 26003, 26027, 1027].join(",");
  ok(got === exp, "T2 pacman кулите = (1,3) (26,3) (26,27) (1,27)", "получени " + got);
}
// T3 (Review Focus 1): кулата държи кула, не точка
for (const [tag, w] of [["gen seed1", createWorld({ seed: 1, mode: "conquest" })],
                        ["pacman", createWorld({ seed: 5, mode: "conquest", layout: PACMAN })],
                        ["weave", createWorld({ seed: 5, mode: "conquest", layout: WEAVE })]]){
  const keys = tw(w).map(t => t.key);
  ok(keys.length === 4 && keys.every(k => !w.dots.has(k)), "T3 " + tag + " няма кула в w.dots");
  ok(w.dots0 === w.dots.size, "T3 " + tag + " dots0 = броят точки БЕЗ кулите",
     "dots0=" + w.dots0 + " dots=" + w.dots.size);
  ok(keys.length === 4 && keys.every(k => w.energ.has(k)), "T3 " + tag + " кулите са в w.energ");
}
// на pacman кулата (1,3) е била точка във файла: classic я има като точка,
// conquest — не; разликата в dots0 е точно броят такива кули
{
  const wc = createWorld({ seed: 5, layout: PACMAN });
  const keys = tw(wP).map(t => t.key);
  const wasDot = keys.filter(k => wc.dots.has(k)).length;
  ok(wasDot > 0 && wP.dots0 === wc.dots0 - wasDot, "T3 pacman dots0 = classic − кулите-точки",
     "classic " + wc.dots0 + " conquest " + wP.dots0 + " кули-точки " + wasDot);
}
// T4 енерджъри в tick 0
for (const seed of [1, 2, 3]){
  const w = createWorld({ seed, mode: "conquest" });
  const keys = tw(w).map(t => t.key);
  ok(keys.length === 4 && w.energ.size === 4 && keys.every(k => w.energ.has(k)),
     "T4 seed" + seed + " генератор: в energ са само 4-те кули", "energ=" + [...w.energ]);
}
{
  const fileO = [1005, 26005, 1022, 26022];
  const keys = tw(wP).map(t => t.key);
  const extra = fileO.filter(k => keys.indexOf(k) < 0);
  ok(extra.length === 4 && extra.every(k => wP.energ.has(k)) &&
     wP.energ.size === 4 + extra.length,
     "T4 pacman файловите `o` извън кулите остават енерджъри", "energ=" + [...wP.energ]);
}
// тестови помощници: замразени духове (без нови) и „изяж клетка key"
function freezeGhosts(w){
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
}
function eatAt(w, key, i){
  const x = (key / 1000) | 0, y = key % 1000;
  w.setPos(i | 0, x, y, w.DIRS.findIndex(v => w.cell(x + v[0], y + v[1])));
  w.stepTick([0]);
}
function trackPow(h){   // макс. зададено h.pow (decideHero → после тече SUB_MS)
  let pv = h.pow; const r = { max: 0 };
  Object.defineProperty(h, "pow", { configurable: true, enumerable: true,
    get(){ return pv; }, set(v){ if (v > r.max) r.max = v; pv = v; } });
  return r;
}
// T5 вземане на кула 2
if (tw(createWorld({ seed: 1, mode: "conquest" })).length !== 4) ok(false, "T5 вземане на кула 2", "няма кули");
else {
  const w = createWorld({ seed: 1, mode: "conquest" });
  const t2 = w.cq.towers[2].key, tx = (t2 / 1000) | 0, ty = t2 % 1000;
  w.start();
  const h = w.heroes[0];
  const pt = trackPow(h);
  const s0 = h.score, d0 = w.dots.size;
  w.setPos(0, tx, ty, w.DIRS.findIndex(v => w.cell(tx + v[0], ty + v[1])));
  w.stepTick([0]);
  const dotsEaten = d0 - w.dots.size;
  ok(w.cq.towers[2].taken === true && w.cq.towers.filter(t => t.taken).length === 1,
     "T5 towers[2].taken (само тя)");
  ok(pt.max === POW_MS && h.pow > 0, "T5 h.pow е зададено = POW_MS", "зададено " + pt.max + " сега " + h.pow);
  ok(h.score - s0 === 100 + 10 * dotsEaten, "T5 score +100 за кулата",
     "Δ=" + (h.score - s0) + " точки " + dotsEaten);
  ok(!w.energ.has(t2), "T5 кулата излезе от w.energ");
  // духовете замразени, без нови — героят трябва да оживее целия прозорец,
  // иначе спирането на света (over) прави „не се връща" празна проверка
  freezeGhosts(w);
  let back = -1, alive = true, spawns = 0, seen = new Set(w.energ);
  for (let t = 0; t < 2000 && back < 0; t++){
    w.stepTick([(t % 7) === 0 ? 1 : 0]);
    if (w.energ.has(t2) || !w.cq.towers[2].taken) back = w.tick;
    if (w.state !== "play" || !h.alive) alive = false;
    for (const k of w.energ) if (!seen.has(k)){ seen.add(k); spawns++; }
  }
  ok(back < 0, "T5 кулата не се връща 2000 тика", back < 0 ? "state=" + w.state : "върна се на тик " + back);
  ok(alive, "T5 героят е жив и state=play през целия прозорец", "state=" + w.state + " alive=" + h.alive);
  ok(spawns >= 1, "T5 периодична поява е станала в прозореца (пазачът на кулата е упражнен)",
     "нови енерджъри " + spawns);
}
// T6 layerChecksums покриват conquest-суфикса; classic = старата формула
{
  const a = createWorld({ seed: 1, mode: "conquest" });
  const b = createWorld({ seed: 1, mode: "conquest" });
  if (tw(b)[1]) b.cq.towers[1].taken = true;
  ok(a.snapshot() !== b.snapshot(), "T6 snapshot носи маската на кулите",
     a.snapshot().slice(a.snapshot().indexOf("|Q")) + " / " + b.snapshot().slice(b.snapshot().indexOf("|Q")));
  const la = a.layerChecksums(), lb = b.layerChecksums();
  ok(la.dots !== lb.dots && la.live === lb.live, "T6 взета кула мести dots, не и live",
     JSON.stringify(la) + " / " + JSON.stringify(lb));
  for (const opts of [{ seed: 1, nHeroes: 4 }, { seed: 7, nHeroes: 4, layout: WEAVE }]){
    const w = createWorld(opts);
    w.start();
    for (let t = 0; t < 50; t++) w.stepTick([0, 1, 0, 2]);
    const sp = w.snapshot().split(/(?=\|[HG])/);
    const dots = [...w.dots].join(",");
    const old = { live: fnv1a((sp[1] || "") + (sp[2] || "")),
                  dots: fnv1a((sp[0] || "") + (dots ? "," + dots : "")) };
    ok(JSON.stringify(w.layerChecksums()) === JSON.stringify(old),
       "T6 classic layerChecksums = формулата отпреди фаза A", JSON.stringify(old));
  }
}

// ---------- W: къси случайни енерджъри + победа = завладяване (Task 3) ------
const POW_SHORT_MS = 4000;
const CQ_WIN = "ЛАБИРИНТЪТ Е ТВОЙ", CL_WIN = "ИЗХОД! ВСИЧКИ ТОЧКИ ОБРАНИ";
// достижима клетка: не кула, не енерджър (точка може да е), далеч от `far`
function freeCell(w, far){
  for (let y = 1; y < w.ROWS - 1; y++)
    for (let x = 1; x < w.COLS - 1; x++){
      const k = x * 1000 + y;
      if (!w.reach.has(y * w.COLS + x) || w.isTower(k) >= 0 || w.energ.has(k)) continue;
      if ((far || []).some(f => Math.abs(((f / 1000) | 0) - x) + Math.abs(f % 1000 - y) < 4)) continue;
      return k;
    }
  return -1;
}
// оставя само точка `keep` (spawn-опашката вече е спряна от freezeGhosts)
function onlyDot(w, keep){ w.dots = new Set([keep]); }
// W1 периодичен (не-кула) енерджър: conquest = POW_SHORT_MS, classic = POW_MS
for (const [mode, exp] of [["conquest", POW_SHORT_MS], ["classic", POW_MS]]){
  const w = createWorld({ seed: 1, mode });
  w.start(); freezeGhosts(w);
  const k = freeCell(w, w.cq ? w.cq.towers.map(t => t.key) : []);
  w.energ.add(k);
  const r = trackPow(w.heroes[0]);
  eatAt(w, k);
  ok(!w.energ.has(k) && r.max === exp, "W1 " + mode + " случаен енерджър дава pow=" + exp,
     "зададено " + r.max);
}
// и кулата в conquest остава POW_MS (T5) — тук: файловото `o` на pacman е къс
{
  const w = createWorld({ seed: 5, mode: "conquest", layout: PACMAN });
  w.start(); freezeGhosts(w);
  const r = trackPow(w.heroes[0]);
  eatAt(w, 1005);
  ok(!w.energ.has(1005) && r.max === POW_SHORT_MS, "W1 pacman файлово `o` в conquest = POW_SHORT_MS",
     "зададено " + r.max);
}
// W2/W3: 3 кули + всички точки → play; 4-тата кула → победа
{
  const w = createWorld({ seed: 1, mode: "conquest" });
  w.start(); freezeGhosts(w);
  const T = w.cq.towers.map(t => t.key);
  for (let i = 0; i < 3; i++) eatAt(w, T[i]);
  const last = [...w.dots].find(k => Math.abs(((k / 1000) | 0) - ((T[3] / 1000) | 0)) + Math.abs(k % 1000 - T[3] % 1000) > 4);
  onlyDot(w, last);
  eatAt(w, last);
  ok(w.dots.size === 0 && w.cq.towers.filter(t => t.taken).length === 3 && w.state === "play",
     "W2 всички точки + 3 кули → state=play", "state=" + w.state + " dots=" + w.dots.size);
  ok(w.conquered !== true, "W2 conquered още не е true");
  eatAt(w, T[3]);
  ok(w.state === "win" && w.msg === CQ_WIN && w.conquered === true,
     "W3 4-тата кула → win, \"" + CQ_WIN + "\", conquered", "state=" + w.state + " msg=" + w.msg);
  // conquered влиза в cqSnap: същата маска с/без флага → различен суфикс
  const wf = createWorld({ seed: 1, mode: "conquest" });
  wf.restore(w.serialize());
  const flagOnly = wf.snapshot();
  wf.conquered = false;
  const noFlag = wf.snapshot();
  ok(flagOnly !== noFlag, "W3 conquered влиза в cqSnap (snapshot)",
     flagOnly.slice(flagOnly.indexOf("|Q")) + " срещу " + noFlag.slice(noFlag.indexOf("|Q")));
  ok(createWorld({ seed: 9, mode: "conquest" }).conquered === false, "W3 нов conquest-свят: conquered=false");
  const b = createWorld({ seed: 1, mode: "conquest" });
  b.restore(w.serialize());
  ok(b.conquered === true && b.state === "win" && b.msg === CQ_WIN && b.tickHash() === w.tickHash(),
     "W3 conquered преживява serialize/restore");
  const c = createWorld({ seed: 1, mode: "conquest" });
  c.restore(createWorld({ seed: 1, mode: "conquest" }).serialize());
  ok(c.conquered === false, "W3 restore на незавладян снап → conquered=false");
}
// W4: 4 кули + 1 точка → play; изяждането ѝ → победа
{
  const w = createWorld({ seed: 2, mode: "conquest" });
  w.start(); freezeGhosts(w);
  const T = w.cq.towers.map(t => t.key);
  const last = [...w.dots].find(k => T.every(t => Math.abs(((k / 1000) | 0) - ((t / 1000) | 0)) + Math.abs(k % 1000 - t % 1000) > 4));
  onlyDot(w, last);
  for (let i = 0; i < 4; i++) eatAt(w, T[i]);
  ok(w.cq.towers.every(t => t.taken) && w.dots.size === 1 && w.state === "play",
     "W4 4 кули + 1 точка → state=play", "state=" + w.state + " dots=" + w.dots.size);
  eatAt(w, last);
  ok(w.state === "win" && w.msg === CQ_WIN && w.conquered === true, "W4 последната точка → win",
     "state=" + w.state + " msg=" + w.msg);
}
// W5 classic: всички точки → старата победа, без conquered
{
  const w = createWorld({ seed: 1 });
  w.start(); freezeGhosts(w);
  const last = [...w.dots][0];
  onlyDot(w, last);
  eatAt(w, last);
  ok(w.state === "win" && w.msg === CL_WIN && w.conquered !== true, "W5 classic победа непроменена",
     "state=" + w.state + " msg=" + w.msg);
}
// W6 (решение на плана): героят умира в СЪЩИЯ substep, в който взима
// последната точка → победата стои. Безправен герой, дух върху клетката.
{
  const w = createWorld({ seed: 2, mode: "conquest" });
  w.start(); freezeGhosts(w);
  const T = w.cq.towers.map(t => t.key);
  const last = [...w.dots].find(k => T.every(t => Math.abs(((k / 1000) | 0) - ((t / 1000) | 0)) + Math.abs(k % 1000 - t % 1000) > 4));
  onlyDot(w, last);
  for (let i = 0; i < 4; i++) eatAt(w, T[i]);
  w.heroes[0].pow = 0;
  const lx = (last / 1000) | 0, ly = last % 1000;
  w.ghostSet(0, lx, ly, 0, 1e9);
  // контрола: без победа същата постановка убива (духът е смъртоносен)
  const ctl = createWorld({ seed: 2, mode: "conquest" });
  ctl.restore(w.serialize());
  ctl.dots = new Set([freeCell(ctl, [last])]);
  eatAt(ctl, last);
  // (Task 4: смърт в conquest = провал на опита → "cool", не "over")
  ok(ctl.state === "cool" && !ctl.heroes[0].alive, "W6 контрола: духът на клетката убива", "state=" + ctl.state);
  eatAt(w, last);
  ok(w.state === "win" && w.msg === CQ_WIN && w.conquered === true,
     "W6 смърт в същия substep като последната точка → победата стои", "state=" + w.state + " msg=" + w.msg);
}
// W7 (carried a): периодичните енерджъри се раждат в conquest — таванът 5
// брои само НЕ-кулите. Героят е спрян (стена отпред), духовете замразени.
function nonTower(w){ let n = 0; for (const k of w.energ) if (w.isTower(k) < 0) n++; return n; }
for (const [tag, opts] of [["pacman", { seed: 5, mode: "conquest", layout: PACMAN }],
                           ["gen seed1", { seed: 1, mode: "conquest" }]]){
  const w = createWorld(opts);
  w.start(); freezeGhosts(w);
  // първата достижима не-кула и не-енерджър (row-major) със стена отпред:
  // героят спира там и нищо не яде
  let hx = -1, hy = -1, hd = -1;
  for (let y = 1; y < w.ROWS - 1 && hd < 0; y++)
    for (let x = 1; x < w.COLS - 1 && hd < 0; x++){
      if (!w.reach.has(y * w.COLS + x) || w.energ.has(x * 1000 + y)) continue;
      const d = w.DIRS.findIndex(v => !w.cell(x + v[0], y + v[1]));
      if (d >= 0){ hx = x; hy = y; hd = d; }
    }
  w.setPos(0, hx, hy, hd);
  const n0 = nonTower(w);
  let mx = n0, firstAt = -1;
  for (let t = 0; t < 12 * 1200 + 1; t++){
    w.stepTick([0]);
    const n = nonTower(w);
    if (n > n0 && firstAt < 0) firstAt = w.tick;
    if (n > mx) mx = n;
  }
  ok(w.state === "play" && firstAt > 0 && mx > n0, "W7 " + tag + " периодичен енерджър се ражда",
     "не-кули " + n0 + " → макс " + mx + ", първи на тик " + firstAt + ", energ=" + w.energ.size);
  ok(mx === 5 && w.cq.towers.every(t => w.energ.has(t.key)),
     "W7 " + tag + " таванът = 5 не-кули, кулите не се броят", "макс " + mx + " energ=" + w.energ.size);
}

// ---------- F: провал → изчакване → нулиране → нов опит (Task 4) ----------
const COOLDOWN_TICKS = 600, CQ_FAIL = "ОПИТЪТ ПРОПАДНА";
const cq = w => w.cq || {};
// духът 0 сяда върху безправния герой 0 → смърт в първия substep
function killHero(w){
  const h = w.heroes[0];
  h.pow = 0; h.moving = true;   // спрян герой = замръзнал свят (без killCheck)
  w.ghostSet(0, h.x / 1000, h.y / 1000, 0, 1e9);
  const t0 = w.tick;
  w.stepTick([0]);
  return t0;
}
function movers(w){
  return JSON.stringify([w.heroes.map(h => [h.x, h.y, h.h, h.want, h.moving, h.pow]),
                         w.ghosts.map(g => [g.x, g.y, g.h, g.rest, g.moving])]);
}
// опит: взема кула 0 (точки/кула/score се пипат), после умира; връща t0
function failAttempt(w){
  const T = w.cq.towers.map(t => t.key);
  eatAt(w, T[0]);
  return killHero(w);
}
function runTo(w, tk){ let n = 0; while (w.tick < tk && n++ < 100000) w.stepTick([1]); }
// след нулиране светът = началото: точки (същия ред), енерджъри, кули,
// брой духове, герои на старта, опашката за поява
function checkReset(w, fresh, tag, attempt){
  ok(w.state === "ready" && cq(w).attempt === attempt, tag + " state=ready, attempt=" + attempt,
     "state=" + w.state + " attempt=" + cq(w).attempt);
  ok(JSON.stringify([...w.dots]) === JSON.stringify([...fresh.dots]), tag + " точките = началните (същия ред)",
     w.dots.size + " срещу " + fresh.dots.size);
  ok(JSON.stringify([...w.energ]) === JSON.stringify([...fresh.energ]), tag + " енерджърите = началните",
     [...w.energ] + " срещу " + [...fresh.energ]);
  ok(w.cq.towers.every(t => t.taken === false), tag + " кулите са невзети");
  ok(w.ghosts.length === fresh.ghosts.length && w.ghosts.every(g => !g.eaten),
     tag + " броят духове = началния", w.ghosts.length + " срещу " + fresh.ghosts.length);
  const h = w.heroes[0], f = fresh.heroes[0];
  ok(h.x === f.x && h.y === f.y && h.h === f.h && h.alive && h.score === 0 && h.pow === 0 && !h.moving,
     tag + " героят е на старта, жив, score 0, pow 0", JSON.stringify([h.x, h.y, h.h, h.alive, h.score, h.pow]));
  ok(JSON.stringify(w.spawnQueue) === JSON.stringify(fresh.spawnQueue), tag + " опашката за поява = началната");
  ok(cq(w).coolUntil === -1 && w.ct === fresh.ct && w.frt === false, tag + " coolUntil=-1, ct=CT0, frt=false");
  ok(cq(w).t0 === w.tick, tag + " t0 = тика на reset-а", "t0=" + cq(w).t0 + " tick=" + w.tick);
}
for (const [tag, opts] of [["gen seed1", { seed: 1, mode: "conquest" }],
                           ["pacman", { seed: 5, mode: "conquest", layout: PACMAN }]]){
  const w = createWorld(opts);
  const fresh = createWorld(opts);
  ok(cq(w).attempt === 1 && cq(w).coolUntil === -1, "F0 " + tag + " нов свят: attempt=1, coolUntil=-1");
  w.start(); freezeGhosts(w);
  // F1 смърт → cool
  const t0 = failAttempt(w);
  ok(w.cq.towers[0].taken && w.heroes[0].score > 0, "F1 " + tag + " преди смъртта: кула взета, score>0");
  ok(w.state === "cool" && w.msg === CQ_FAIL && cq(w).coolUntil === t0 + COOLDOWN_TICKS,
     "F1 " + tag + " смърт от дух → cool, \"" + CQ_FAIL + "\", coolUntil = tick + 600",
     "state=" + w.state + " msg=" + w.msg + " coolUntil=" + cq(w).coolUntil + " t0=" + t0);
  const m0 = movers(w), r0 = w.dots.size;
  let still = true;
  for (let t = 0; t < 300; t++){
    w.stepTick([1 + (t % 3)]);
    if (movers(w) !== m0 || w.state !== "cool" || w.dots.size !== r0) still = false;
  }
  ok(still && w.tick === t0 + 301, "F1 " + tag + " в cool нищо не мърда, тиковете вървят", "tick=" + w.tick);
  runTo(w, cq(w).coolUntil - 1);
  ok(w.state === "cool", "F1 " + tag + " на coolUntil-1 още е cool");
  // F2 на coolUntil → reset
  w.stepTick([0]);
  ok(w.tick === t0 + COOLDOWN_TICKS, "F2 " + tag + " reset точно на coolUntil", "tick=" + w.tick);
  checkReset(w, fresh, "F2 " + tag, 2);
  // F3 още два провала подред → всеки reset = F2
  for (let a = 3; a <= 4; a++){
    w.start(); freezeGhosts(w);
    ok(w.state === "play", "F3 " + tag + " start() от ready → play (опит " + (a - 1) + ")");
    failAttempt(w);
    ok(w.state === "cool", "F3 " + tag + " провал " + (a - 1) + " → cool");
    runTo(w, cq(w).coolUntil);
    checkReset(w, fresh, "F3 " + tag + " опит " + a, a);
  }
}
// F4 serialize на coolUntil-100 → restore в свеж свят; 1500 тика в синхрон
{
  const opts = { seed: 3, mode: "conquest" };
  const a = createWorld(opts);
  a.start();
  failAttempt(a);
  const cu = cq(a).coolUntil;
  runTo(a, cu - 100);
  const b = createWorld(opts);
  b.restore(a.serialize());
  ok(b.state === "cool" && cq(b).coolUntil === cu && b.tickHash() === a.tickHash(),
     "F4 restore по средата на cool: същият state/coolUntil/hash");
  const r = mulberry32(77);
  let same = true, at = -1, resets = 0, plays = 0;
  for (let t = 0; t < 1500; t++){
    if (a.state === "ready"){ a.start(); b.start(); }   // ready не тиктака
    const f = [r() < 0.8 ? 0 : 1 + ((r() * 3) | 0)];
    a.stepTick(f); b.stepTick(f);
    if (a.state === "play") plays++;
    if (a.tick === cu) resets++;
    if (same && a.tickHash() !== b.tickHash()){ same = false; at = a.tick; }
  }
  ok(same && resets === 1 && plays > 0, "F4 1500 тика през reset-а и новия опит: tickHash еднакъв всеки тик",
     same ? "attempt=" + cq(a).attempt + " state=" + a.state + " play-тика=" + plays : "разминаване на тик " + at);
}
// F5 последната точка + 4-те кули в същия substep, в който дух докосва героя → win
{
  const w = createWorld({ seed: 2, mode: "conquest" });
  w.start(); freezeGhosts(w);
  const T = w.cq.towers.map(t => t.key);
  const last = [...w.dots].find(k => T.every(t => Math.abs(((k / 1000) | 0) - ((t / 1000) | 0)) + Math.abs(k % 1000 - t % 1000) > 4));
  onlyDot(w, last);
  for (let i = 0; i < 4; i++) eatAt(w, T[i]);
  w.heroes[0].pow = 0;
  w.ghostSet(0, (last / 1000) | 0, last % 1000, 0, 1e9);
  eatAt(w, last);
  ok(w.state === "win" && w.conquered === true && cq(w).coolUntil === -1,
     "F5 смърт в substep-а на победата → win, не cool", "state=" + w.state + " coolUntil=" + cq(w).coolUntil);
}
// F6 два свята, същият seed, същата скриптирана смърт → еднакви хашове през reset-а
{
  const opts = { seed: 4, mode: "conquest", layout: PACMAN };
  const a = createWorld(opts), b = createWorld(opts);
  let same = true, at = -1;
  const step = f => { a.stepTick(f); b.stepTick(f); if (same && a.tickHash() !== b.tickHash()){ same = false; at = a.tick; } };
  a.start(); b.start();
  for (let t = 0; t < 30; t++) step([t % 4 ? 0 : 2]);
  killHero(a); killHero(b);
  if (a.tickHash() !== b.tickHash()){ same = false; at = a.tick; }
  const cu = cq(a).coolUntil;
  while (a.tick < cu) step([0]);
  ok(a.state === "ready" && b.state === "ready", "F6 и двата свята са в ready след reset-а");
  for (let t = 0; t < 5; t++) step([1]);      // ready: tick стои, входът не се чете
  a.start(); b.start();
  for (let t = 0; t < 400; t++) step([t % 6 ? 0 : 1]);
  ok(same, "F6 два свята, еднаква смърт → еднакъв tickHash през reset-а",
     same ? "attempt=" + cq(a).attempt + " state=" + a.state : "разминаване на тик " + at);
  ok(cq(a).attempt >= 2, "F6 reset-ът е станал", "attempt=" + cq(a).attempt);
}
// F7 attempt и coolUntil влизат в snapshot/tickHash; start-копието — не
{
  const a = createWorld({ seed: 1, mode: "conquest" }), b = createWorld({ seed: 1, mode: "conquest" });
  b.cq.attempt = 2;
  ok(a.snapshot() !== b.snapshot() && a.tickHash() !== b.tickHash(), "F7 attempt влиза в snapshot/tickHash");
  const c = createWorld({ seed: 1, mode: "conquest" });
  c.cq.coolUntil = 123;
  ok(a.snapshot() !== c.snapshot(), "F7 coolUntil влиза в snapshot/tickHash");
  const e = createWorld({ seed: 1, mode: "conquest" });
  e.cq.t0 = 7;
  ok(a.cq.t0 === 0 && a.snapshot() !== e.snapshot(), "F7 t0 (0 при create) влиза в snapshot/tickHash");
  const d = createWorld({ seed: 1, mode: "conquest" });
  d.cq.start = null;
  ok(a.tickHash() === d.tickHash(), "F7 start-копието не се хешира (константа)");
  const s = JSON.parse(a.serialize());
  ok(s.cq && s.cq.start && Array.isArray(s.cq.start.dots) && s.cq.start.dots.length === a.dots0,
     "F7 serialize носи start-копието");
}
// F8 coolTicks: conquest-опция, default 600, положително цяло; пътува в serialize
{
  const w = createWorld({ seed: 1, mode: "conquest", coolTicks: 40 });
  w.start(); freezeGhosts(w);
  const t0 = killHero(w);
  ok(w.state === "cool" && cq(w).coolUntil === t0 + 40, "F8 coolTicks:40 → coolUntil = tick + 40",
     "coolUntil=" + cq(w).coolUntil + " t0=" + t0);
  runTo(w, t0 + 40);
  ok(w.state === "ready" && cq(w).attempt === 2, "F8 reset след 40 тика", "state=" + w.state);
  // късен влизащ: свят с default-а, restore → носи 40
  const b = createWorld({ seed: 1, mode: "conquest" });
  b.restore(w.serialize());
  b.start(); freezeGhosts(b);
  const t1 = killHero(b);
  ok(b.state === "cool" && cq(b).coolUntil === t1 + 40, "F8 coolTicks пътува в serialize/restore",
     "coolUntil=" + cq(b).coolUntil + " t1=" + t1);
  for (const bad of [0, -5, 1.5, "40", NaN, null]){
    let e = null;
    try { createWorld({ seed: 1, mode: "conquest", coolTicks: bad }); } catch (x){ e = x; }
    ok(!!e && /^coolTicks: /.test(e.message), "F8 coolTicks:" + JSON.stringify(bad) + " хвърля",
       e ? e.message : "не хвърли");
  }
  const wc = createWorld({ seed: 1 });
  ok(!("cw" in JSON.parse(wc.serialize())) && wc.cq === null, "F8 classic: без cq в serialize");
}
// F9 restore е строг: conquest-снап без cq или без start-копие хвърля
{
  const w = createWorld({ seed: 1, mode: "conquest" });
  for (const [tag, mut] of [["без cq", d => { delete d.cq; }],
                            ["без cq.start", d => { delete d.cq.start; }],
                            ["cq.start без dots", d => { delete d.cq.start.dots; }],
                            ["cq.start.he не е масив", d => { d.cq.start.he = {}; }],
                            ["cq.start.n0 липсва", d => { delete d.cq.start.n0; }],
                            ["cq без t0", d => { delete d.cq.t0; }],
                            ["cq.coolTicks = 0", d => { d.cq.coolTicks = 0; }]]){
    const d = JSON.parse(w.serialize()); mut(d);
    const t = createWorld({ seed: 1, mode: "conquest" });
    const before = t.tickHash();
    let e = null;
    try { t.restore(JSON.stringify(d)); } catch (x){ e = x; }
    ok(!!e && /^restore: /.test(e.message) && t.tickHash() === before,
       "F9 conquest-снап " + tag + " хвърля, светът непокътнат", e ? e.message : "не хвърли");
  }
}
// F11 (review Important #1) енерджър-графикът и разсейката текат от началото
// на опита (cq.t0): опит 2 = опит 1 спрямо t0. Без духове (единият се пази
// за смъртта), за да не мре героят; coolTicks 450 → изместване ≠ 0 mod 300.
{
  const SCTP = 300, SCTW = 140, REL = 1200;
  const w = createWorld({ seed: 1, mode: "conquest", coolTicks: 450 });
  const g0 = JSON.parse(JSON.stringify(w.ghosts[0]));
  // клетка със стена отпред (W7): героят спира там и нищо не яде
  let hx = -1, hy = -1, hd = -1;
  for (let y = 1; y < w.ROWS - 1 && hd < 0; y++)
    for (let x = 1; x < w.COLS - 1 && hd < 0; x++){
      if (!w.reach.has(y * w.COLS + x) || w.energ.has(x * 1000 + y)) continue;
      const d = w.DIRS.findIndex(v => !w.cell(x + v[0], y + v[1]));
      if (d >= 0){ hx = x; hy = y; hd = d; }
    }
  function attemptRun(){
    w.start(); freezeGhosts(w); w.ghosts = [];
    const t0 = cq(w).t0, r = { first: 0, sctBad: [], sctN: 0, bonusAt: -1 };
    const n0 = nonTower(w);
    w.stepTick([0]);
    r.first = nonTower(w) - n0;                       // бонус на първия play-тик
    for (let t = 0; t < 400; t++){                     // движение: sct се смята
      const rel = w.tick - t0, x0 = w.heroes[0].x, y0 = w.heroes[0].y;
      w.stepTick([t % 3 ? 0 : 1]);
      if (w.heroes[0].x !== x0 || w.heroes[0].y !== y0){
        r.sctN++;
        if (w.sct !== ((rel % SCTP) >= SCTP - SCTW)) r.sctBad.push(rel);
      }
    }
    w.setPos(0, hx, hy, hd);                            // спрян до REL+1
    while (w.tick - t0 <= REL){
      const rel = w.tick - t0, n = nonTower(w);
      w.stepTick([0]);
      if (nonTower(w) > n && r.bonusAt < 0) r.bonusAt = rel;
    }
    r.state = w.state;
    w.ghosts = [JSON.parse(JSON.stringify(g0))];        // дух за смъртта
    killHero(w);
    runTo(w, cq(w).coolUntil);
    return r;
  }
  const a1 = attemptRun(), a2 = attemptRun();
  ok(w.state === "ready" && cq(w).attempt === 3, "F11 два пълни опита и два reset-а", "attempt=" + cq(w).attempt);
  for (const [tag, r] of [["опит 1", a1], ["опит 2", a2]]){
    ok(r.first === 1, "F11 " + tag + " бонус-енерджър на първия play-тик", "Δ не-кули=" + r.first);
    ok(r.sctN > 300 && r.sctBad.length === 0, "F11 " + tag + " разсейката = фазата спрямо t0",
       "проверени " + r.sctN + ", разминавания " + r.sctBad.slice(0, 5));
    ok(r.bonusAt === REL && r.state === "play", "F11 " + tag + " следващият бонус точно на t0+" + REL,
       "на " + r.bonusAt + " state=" + r.state);
  }
}
// F10 classic: смърт = "over" (непроменено)
{
  const w = createWorld({ seed: 1 });
  w.start(); freezeGhosts(w);
  killHero(w);
  ok(w.state === "over" && w.cq === null, "F10 classic смърт → over", "state=" + w.state);
}

console.log(fail === 0 ? "== TEST-CONQUEST: ВСИЧКО ЗЕЛЕНО ==" : "== TEST-CONQUEST: " + fail + " FAIL-a ==");
process.exit(fail ? 1 : 0);
