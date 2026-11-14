// test-conquest.js — гейтове за режима „завладей своя лабиринт" (фаза A).
//   G1 golden: classic-режимът е бит-идентичен с ядрото преди фаза A —
//      7 конфига × 600 тика, сгънат tickHash срещу закован GOLDEN.
//   G2 превключвател: createWorld({mode}) — classic (default) / conquest;
//      непознат режим хвърля; serialize/restore носят режима (и кулите).
//   T  кули: 4 ъглови кули — правило, не-точка, енерджъри в tick 0, вземане,
//      layerChecksums покриват conquest-суфикса.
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
const PACMAN = fs.readFileSync(path.join(__dirname, "mazes/pacman-28x31.txt"), "utf8");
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
  let pv = h.pow, maxSet = 0;
  Object.defineProperty(h, "pow", { configurable: true, enumerable: true,
    get(){ return pv; }, set(v){ if (v > maxSet) maxSet = v; pv = v; } });
  const s0 = h.score, d0 = w.dots.size;
  w.setPos(0, tx, ty, w.DIRS.findIndex(v => w.cell(tx + v[0], ty + v[1])));
  w.stepTick([0]);
  const dotsEaten = d0 - w.dots.size;
  ok(w.cq.towers[2].taken === true && w.cq.towers.filter(t => t.taken).length === 1,
     "T5 towers[2].taken (само тя)");
  ok(maxSet === POW_MS && h.pow > 0, "T5 h.pow е зададено = POW_MS", "зададено " + maxSet + " сега " + h.pow);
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
// свободна достижима клетка: не кула, не точка, не енерджър, далеч от `far`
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
  const q0 = w.snapshot().slice(w.snapshot().indexOf("|Q"));
  eatAt(w, T[3]);
  ok(w.state === "win" && w.msg === CQ_WIN && w.conquered === true,
     "W3 4-тата кула → win, \"" + CQ_WIN + "\", conquered", "state=" + w.state + " msg=" + w.msg);
  const q1 = w.snapshot().slice(w.snapshot().indexOf("|Q"));
  // conquered влиза в cqSnap: същата маска с/без флага → различен суфикс
  const wf = createWorld({ seed: 1, mode: "conquest" });
  wf.restore(w.serialize());
  const flagOnly = wf.snapshot();
  wf.conquered = false;
  ok(flagOnly !== wf.snapshot(), "W3 conquered влиза в cqSnap (snapshot)", q0 + " → " + q1);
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
  ok(ctl.state === "over" && !ctl.heroes[0].alive, "W6 контрола: духът на клетката убива", "state=" + ctl.state);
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

console.log(fail === 0 ? "== TEST-CONQUEST: ВСИЧКО ЗЕЛЕНО ==" : "== TEST-CONQUEST: " + fail + " FAIL-a ==");
process.exit(fail ? 1 : 0);
