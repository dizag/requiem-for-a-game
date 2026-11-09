// _probe-catchup.js — бърз probe: bundle + watcher срещу референден свят.
// Доказва ПЪРВО чистата логика (без сокети): 20k тика, N=2, убийство на
// седалка 1 при 10000, после cascade + догонване. Изход 0 = бит-идентично.
"use strict";
const Core = require("./pacman-core.js");
const Catchup = require("./net-catchup.js");

function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = prng(4242);
const TICKS = 20000, N = 2, KILL_TICK = 10000;

// 1) референден свят + архив като на релето
const ref = Core.createWorld({ seed: 31337, nHeroes: N });
ref.start();
const arch = new Map();
for (let s = 0; s < N; s++) arch.set(s, new Map());
let dead = false;
for (let t = 0; t < TICKS; t++) {
  if (t === KILL_TICK) {
    const h = ref.heroes[1];
    h.alive = false; h.moving = false;
    dead = true;
  }
  const f = [];
  for (let s = 0; s < N; s++) {
    if (s === 1 && t >= KILL_TICK) { f.push(0); continue; }  // правило
    const r = rnd();
    f.push(r < 0.08 ? 1 : r < 0.16 ? 2 : r < 0.168 ? 3 : 0);
  }
  // архив = само писаното от "играчите": при убийство сокетът се затваря
  // и strийм-ът спира (V-потокът по-нататък е отделно)
  for (let s = 0; s < N; s++)
    if (!(s === 1 && t >= KILL_TICK)) arch.get(s).set(t, f[s]);
  ref.stepTick(f);
}
console.log("ref: tick", ref.tick, "hash", ref.tickHash(),
            "h1 alive", ref.heroes[1].alive);

// 2) стая като на релето: седалка 1 е free (архивът ѝ спира на KILL_TICK)
const room = {
  seed: 31337, N: N, arch: arch, free: new Set([1]),
  players: [{ readyState: 1 }, { readyState: 0 }],
};
const t0 = Date.now();
const b = Catchup.buildBundle(room, Core, { window: 2000 });
const tBuild = Date.now() - t0;
if (!b.ok) { console.log("REFUSED:", b.why); process.exit(1); }
const kb = (JSON.stringify(b.msg).length / 1024).toFixed(1);
console.log("bundle ok: T0=" + b.T0 + " C=" + b.C + " (" + kb + "KB), build " +
            tBuild + "ms, out=" + JSON.stringify(b.msg.out));

// 3) наблюдател: cascade + live-догонване до cap
const t1 = Date.now();
const wt = Catchup.createWatcher(Object.assign({ PacCore: Core }, b.msg));
let n = wt.stepReady(1e9);
const tReplay = Date.now() - t1;
console.log("cascade:", n, "стъпки за", tReplay + "ms, cursor", wt.cursor,
            "hash", wt.w.tickHash(),
            "h1 alive", wt.w.heroes[1].alive);

// 4) критерий: бит-идентичност с референдния свят на СЪЩИЯ тик
let fail = 0;
if (wt.cursor !== TICKS) { console.log("FAIL: cursor", wt.cursor, "≠", TICKS); fail++; }
if (wt.w.tickHash() !== ref.tickHash()) {
  console.log("FAIL: разминаване в хаша — cascade-ът НЕ е точен"); fail++;
}
if (wt.w.heroes[1].alive !== false) { console.log("FAIL: убийството не възпроиз."); fail++; }
if (wt.desync) { console.log("FAIL: фалшив desync", wt.desync); fail++; }

// 5) сляп канадец: разбъркан bundle ТРЯБВА да се хване от H-проверките
const bad = JSON.parse(b.msg.snap);
bad.he[1].x += 700;                         // местим героя със 7 клетки
const wt2 = Catchup.createWatcher(Object.assign({ PacCore: Core },
  Object.assign({}, b.msg, { snap: JSON.stringify(bad) })));
// референдни H-записи: минаваме през валидния наблюдател и вдигаме hash-ите
const wtRef = Catchup.createWatcher(Object.assign({ PacCore: Core }, b.msg));
const refH = [];
for (let t = TICKS - 300; t < TICKS; t++)
  if (t % 5 === 4) { while (wtRef.cursor <= t) wtRef.stepReady(50); refH.push({ t: "H", tick: t, h: wtRef.w.tickHash(), src: 0 }); }
for (const h of refH) wt2.feed(h);
wt2.stepReady(1e9);
console.log("канадец snap: cmp=" + wt2.cmp + " flagged:",
            wt2.desync || "НЕ ХВАННАТ — ЧЕРВЕНО");
if (!wt2.desync) { console.log("FAIL: разбитият снап не се хвана"); fail++; }

// 6) канадец: дупка в архива на жива седалка = отказ
const hole = new Map();
for (let s = 0; s < N; s++) {
  const m = new Map();
  for (let t = 0; t < 1500; t++) if (!(s === 1 && t === 700)) m.set(t, 0);
  hole.set(s, m);
}
const roomH = { seed: 1, N: N, arch: hole, free: new Set() };
const bh = Catchup.buildBundle(roomH, Core, {});
console.log("канадец дупка:", bh.ok ? "ПРОПУСНАТ — ЧЕРВЕНО" : "refused: " + bh.why);
if (bh.ok) { console.log("FAIL: дупка мина"); fail++; }

// 7) НОВ ДОГОВОР 6 Nov 2026 (MODEL E, edit на net-catchup 20:36):
//    "късо != невалидно" — плътният от тик 0 архив е валиден стрийм;
//    нулите са обявеното правило, не patch. Истинският предпазител е
//    проверката за ДУПКА + референдният реплей (hs). Старият тест
//    ("архив без реален вход = отказ") encode-ваше мъртвия договор:
//    релето записВА ВСЕКИ минал вход, т.е. рядката архивна форма е или
//    стая на тик≈0 (неотровена), или неконструируем мъртъв поток.
// 7a) roomE от стария дограмат: сега ТРЯБВА да мине без фалшив desync.
const roomE = { seed: 1, N: N, arch: new Map([[0, new Map([[0, 1]])], [1, new Map()]]), free: new Set() };
const be = Catchup.buildBundle(roomE, Core, {});
if (!be.ok) { console.log("FAIL 7a: плътен стрийм refusal:", be.why); fail++; }
else {
  const wE = Catchup.createWatcher(Object.assign({ PacCore: Core }, be.msg));
  wE.stepReady(1e9);
  if (wE.desync) { console.log("FAIL 7a: фалшив desync", wE.desync); fail++; }
  else console.log("7a: плътен стрийм = OK (T0=" + be.T0 + " C=" + be.C + ")");
}

// 7b) реалният горещ вход (категория D от test-hotjoin-e2e): седалка 1 е
//    ВАКАНТНА ОТ ТИК 0 — никога не е държана; опашката реплицира стрийма
//    на седалка 0. Изискване: каскадата = бит-идентична с директен реплей
//    на СЪЩИЯ стрийм (инвариант ЕДНА ОБЩА СЛЕДА, през bundle-пътя).
const TT7 = 600;
const r7 = prng(4243);
const arch7 = new Map([[0, new Map()], [1, new Map()]]);
const ref7 = Core.createWorld({ seed: 4243, nHeroes: N });
ref7.start();
// вакантна седалка = героят-дупка ОТ ТИК 0 (не жив и без вход!) — иначе
// геймите го третират като плячка и светът се разминава с реплея.
ref7.heroes[1].alive = false; ref7.heroes[1].moving = false;
for (let t = 0; t < TT7; t++) {
  const r = r7();
  const c0 = r < 0.08 ? 1 : r < 0.16 ? 2 : r < 0.168 ? 3 : 0;
  arch7.get(0).set(t, c0);
  ref7.stepTick([c0, 0]);
}
const roomD = { seed: 4243, N: N, arch: arch7, free: new Set([1]) };
const bd = Catchup.buildBundle(roomD, Core, {});
if (!bd.ok) { console.log("FAIL 7b: bundle refused:", bd.why); fail++; }
else {
  const wD = Catchup.createWatcher(Object.assign({ PacCore: Core }, bd.msg));
  wD.stepReady(1e9);
  const id7 = wD.cursor === TT7 && wD.w.tickHash() === ref7.tickHash() && !wD.desync;
  console.log("7b: каскада " + wD.cursor + "/" + TT7 + " тика, hash " +
              (id7 ? "ИДЕНТИЧЕН с референда" : "РАЗМИНАВАНЕ — ЧЕРВЕНО"));
  if (!id7) { console.log("FAIL 7b: каскадата не е точна (cmp=" + wD.cmp + ")"); fail++; }

  // 7c) гардът е armed: 10 отровени кода в опашката (тик 300..) ТРЯБВА
  //     да се хванат от hs-записа до ~25 тика. Минават ли незабелязани —
  //     каскадата е сляпа и новият договор купи скорост с вярност.
  const poison = JSON.parse(JSON.stringify(bd.msg));
  for (let t = 300; t < 310; t++) poison.tail[0][t] = (poison.tail[0][t] + 1) % 4;
  const wP = Catchup.createWatcher(Object.assign({ PacCore: Core }, poison));
  wP.stepReady(1e9);
  console.log("7c: отровената опашка", wP.desync ? "хваната @tick " + wP.cursor : "НЕ ХВАННАТ — ЧЕРВЕНО");
  if (!wP.desync) { console.log("FAIL 7c: сляпа каскада"); fail++; }
}

console.log(fail === 0 ? "PROBE PASS" : "PROBE FAIL " + fail);
process.exitCode = fail ? 1 : 0;
