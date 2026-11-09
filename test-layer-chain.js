// test-layer-chain.js — гейт на ЕТАП 2 (верига от зареждащи се лейъри).
// Доказва ЧЕТИРЕ неща с червен/зелен изход, не с думи:
//  P1 registry/верига: редът е единственен; цикъл и непознат deps = хвърля.
//  P2 разсякане: chainHash (проектният поглед на веригата) ВЪЗСТАНОВЯВА
//     monolithic tickHash-а точно — един truth, две гледни точки. Плюс
//     fault-двойка: dots-бъгът се атрибутира на dots, live-бъгът — на live.
//  P3 верига през ЛУПБЕКК транспорт: manifest → replay → live. Истинският
//     ред на жиците: bundle-ът не изпраща кодове за live-а; live-ът е един
//     поток (седалка 0) + V-обява за мъртвата седалка. Наблюдението е
//     ВИДИМО (каскадата сравнява срещу банделния референд на ЕДНАКВИ
//     тикове — bundle@tick; live-то дава късните H, после по жиците).
//  P4 fault-и: отровен replay / отровен live / данни без manifest /
//     дуплиран и неепълен товар = flag или отказ, НИКОГА тих грешен свят.
// Стартиране: node test-layer-chain.js (loopback-ът е честен транспорт;
// WS-климентът си остава couvert от test-net).
"use strict";
const Core = require("./pacman-core.js");
const Catchup = require("./net-catchup.js");
const Layers = require("./net-layers.js");

let fails = [];
function ok(cond, name) {
  console.log((cond ? "  OK " : "  ФАЛШ ") + name);
  if (!cond) fails.push(name);
}
const mul = (s) => () => (s = (s * 1103515245 + 12345) >>> 0) / 4294967296;

// ---------- P1: registry + ред ----------
{
  const ch = Layers.chain(Layers.defaultSpecs());
  const ids = ch.map(l => l.id);
  ok(ids[ids.length - 1] === "live", "P1: live е винаги последен");
  ok(ids.indexOf("dots") > ids.indexOf("map.gen"), "P1: dots след map.gen (deps-first)");
  let threw = 0;
  try {
    Layers.chain([{ id: "a", kind: "STATIC", deps: ["b"] },
                  { id: "b", kind: "LIVE", deps: ["a"] }]);
  } catch (e) { threw = 1; }
  ok(threw === 1, "P1: цикълът ХВЪРЛЯ (не гадае ред)");
  threw = 0;
  try { Layers.chain([{ id: "a", kind: "LIVE", deps: ["ghost"] }]); }
  catch (e) { threw = 1; }
  ok(threw === 1, "P1: непознат deps ХВЪРЛЯ");
  const fx = Layers.chain(Layers.fixedMapSpecs());
  ok(fx[0].id === "map" && fx[0].kind === "STATIC" &&
     fx[fx.length - 1].id === "live",
     "P1: фиксирана карта = STATIC първи (файлът е източникът, не seed-ът)");
}

// ---------- P2: разсякаването е вярно + атрибуция ----------
{
  let mismatch = 0, checked = 0;
  for (let s = 0; s < 200; s++) {
    const w = Core.createWorld({ seed: (1000 + s) >>> 0, nHeroes: 2 });
    w.start();
    const rnd = mul(s * 7919 + 13);
    for (let t = 0; t < 40; t++) {
      w.stepTick([1 + ((rnd() * 4) | 0), 1 + ((rnd() * 4) | 0)]);
      if (t % 5 === 4) {
        checked++;
        if (Layers.chainHash(w) !== w.tickHash()) mismatch++;
      }
    }
  }
  ok(mismatch === 0, "P2: chainHash === tickHash (" + checked +
     " проверки, " + mismatch + " разлики)");

  const mk = () => {
    const w = Core.createWorld({ seed: 777, nHeroes: 2 });
    w.start();
    for (let t = 0; t < 60; t++) w.stepTick([1, 2]);
    return w;
  };
  const wa = mk();
  const refA = Layers.project(wa);
  const wb = mk();
  wb.dots.delete([...wa.dots][0]);
  ok(Layers.attribute(wb, refA) === "dots", "P2: мъртва точка → атрибуция dots");
  const wb2 = mk();
  wb2.heroes[0].x += 3;
  ok(Layers.attribute(wb2, refA) === "live", "P2: изместен герой → атрибуция live");
}

// ---------- сценарий за P3/P4 (истинският ред на нещата) ----------
// Свят-източник: seed 777, N=2. Седалка 1 ПАДА на 1000 (архивът спира
// дотам). bundle: window=400 → T0=1000, C=1400 (плътност по седалка 0);
// replay-ят носи [1000..1400), включително V-репликите на мъртвата
// седалка; live-ът е ЕДИН поток (седалка 0) 1400..1600 + V-обявата, която
// идва в live-фазата (от >= cursor = законно). Наблюдението ВИЖДА:
// банделният референд дава чекпоинт на всеки 25 тика в самата каскада.
const SEED = 777, DROP = 1000, T_END = 1600;
const hist = [];
{
  const rnd = mul(424242);
  for (let t = 0; t < T_END; t++) {
    const f = [1 + ((rnd() * 4) | 0), 1 + ((rnd() * 4) | 0)];
    if (t >= DROP) f[1] = 0;
    hist.push(f);
  }
}
const a0 = new Map(), a1 = new Map();
for (let t = 0; t < 1400; t++) {          // архив на седалка 0: до C=1400
  a0.set(t, hist[t][0]);
  if (t < DROP) a1.set(t, hist[t][1]);
}
const room = { seed: SEED, N: 2, arch: new Map([[0, a0], [1, a1]]),
               free: new Set([1]), tickNow: T_END };
const bundle = Catchup.buildBundle(room, Core, { window: 400 });
ok(bundle.ok === true, "P3: bundle при пълен архив (T0=" + bundle.T0 +
   ", C=" + bundle.C + ")" + (bundle.ok ? "" : " — " + bundle.why));
const C = bundle.msg;

// Референдни хашове: каноничен реплей на един и същи поток (сензорът от
// P1/P2). Сега същите записи пътуват и по жиците — bundle-ът ги носи в
// msg.hs; единият реплей е еталон, не втори източник на истина.
// след DROP — седалка 1 = правило 0. Хашовете се сричат веднъж.
const refHashes = (() => {
  const w = Core.createWorld({ seed: SEED, nHeroes: 2 });
  w.start();
  const hs = new Map();
  for (let t = 0; t < T_END; t++) {
    const f = hist[t].slice();
    if (t >= DROP) f[1] = 0;
    // wire truth: освободената седалка НЕ е „жив с код 0" —героят умира
    // на DROP-тика (същото, което прави watcher-ът при retiring и което
    // твърди P3-асерцията heroes[1].alive===false). Референда, която не
    // убива, тества несъществуващ протокол.
    if (t === DROP) { const hh = w.heroes[1]; if (hh) { hh.alive = false; hh.moving = false; } }
    w.stepTick(f);
    if (t % 5 === 4 && t >= C.C) hs.set(t, w.tickHash());
  }
  return { w, hs, finalH: w.tickHash() };
})();

function makeWatcher(c) {
  return Catchup.createWatcher({
    PacCore: Core, seed: c.seed, N: c.N, T0: c.T0, C: c.C,
    snap: c.snap, tail: c.tail, out: c.out,
    // банделният референд върви по веригата като част от C-товара;
    // отровата в replay-а е СЛЕД него, значи се вижда в каскадата
    hs: c.hs,
  });
}

// ---------- P3/P4 харнес: веригата през loopback ----------
// wire = редът на жиците: M → C (replay) → live-редове (един поток) +
// V-обява + H-записи. Темпо: по 20 реда; стъпка след всеки short-блок —
// сравнението на еднакви тикове задържа стъпката, докато H-ът не е в прозореца.
function runChain({ poisonTail = false, poisonLiveFrom = undefined } = {}) {
  const replay = Object.assign({}, C, { layer: "live", i: 0, n: 1 });
  if (poisonTail) replay.tail = replay.tail.map(r => r.map(c => c ^ 4));
  // manifest-ът СЕ СГЛАСЯВА от Layers.manifest — същият чист function,
  // който ще вика и релето (един truth за реда, после и за хешовете).
  const manifest = Object.assign({ t: "M" },
    Layers.manifest({ tickNow: T_END, checksums: {} }),
    { parts: [{ id: "live", n: 1 }] });
  const wire = [manifest, replay];
  // live-ът е само седалка 0; V-обявата идва в live-фазата (от >= cursor).
  // Groups по 5 тика + референтният H за групата — законният transport
  // формат (прозорците от 5 са срязващите единици; page-бавният темпо-
  // пуфкач е отделен въпрос, тук верижният договор се тества стъпково).
  wire.push({ t: "V", seat: 1, from: 1400 });
  // ВНИМАНИЕ: I.codes е BURST — поредица кодове за седалката, започваща
  // от tick. "[c, undefined]" пишеше 0 в СЛЕДВАЩИЯ тик (undefined|0=0):
  // при пълен пре-feed се триеше от следващия ред, при поблоковия pump
  // се консумираше от стъпката = отрова. Един код = един елемент.
  for (let t = C.C; t < T_END; t += 5) {
    for (let k = t; k < Math.min(t + 5, T_END); k++) {
      let c0 = hist[k][0];
      if (poisonLiveFrom !== undefined && k >= poisonLiveFrom) c0 ^= 4;
      wire.push({ t: "I", src: 0, tick: k, codes: [c0] });
    }
    if (refHashes.hs.has(t + 4))
      wire.push({ t: "H", src: 0, tick: t + 4, h: refHashes.hs.get(t + 4) });
  }
  const loader = Catchup.createChainLoader({
    maxWaitMs: 15000,
    makeWatcher: (c) => makeWatcher(c),
  });
  // единен pump (един front за всичко): докато веригата се товаря —
  // loader.feed; готово — feedът се препраща към watcher-а. Стъпка след
  // всеки 20-блока; H-ите за блока влизат ПРЕД стъпката (сляпото
  // сравнение задържа стъпката, докато референтният хаш не е в прозореца).
  let stall = 0;
  const CH = 20;
  for (let cur = 0; cur < wire.length && !(loader.watcher && loader.watcher.desync); ) {
    const blk = wire.slice(cur, cur + CH);
    cur += CH;
    for (const m of blk) loader.feed(m);
    if (loader.watcher && !loader.watcher.stepReady(50)) stall++;
  }
  const w2 = loader.watcher;
  if (w2) w2.stepReady(5000);
  return { w2, stall, refused: loader.status(), loader };
}

{
  const r = runChain({});
  ok(r.w2 && !r.w2.desync, "P3: чиста верига = 0 флага " +
     "(cmp=" + (r.w2 ? r.w2.cmp : "refused: " + r.refused) + ")");
  ok(r.w2 && r.w2.cmp >= 40, "P3: сравението на ЕДНАКВИ тикове е РЕАЛНО (" +
     (r.w2 ? r.w2.cmp : 0) + " точки)");
  ok(r.w2 && r.w2.w.heroes[1].alive === false,
     "P3: V-правилото мина по веригата (освободената седалка е мъртва)");
  ok(r.w2 && r.w2.cursor >= T_END,
     "P3: cascade+live изтича до " + T_END + " (cursor=" +
     (r.w2 ? r.w2.cursor : "-") + ")");
  ok(r.w2 && !r.stall, "P3: pump-ът не затъва (stall=" + r.stall + ")");
  ok(r.w2 && r.w2.w.tickHash() === refHashes.finalH,
     "P3: верижният свят е битово-идентичен с референда");

  // ---- P4 ----
  const pt = runChain({ poisonTail: true });
  ok(pt.w2 ? !!pt.w2.desync : false,
     "P4: отровен replay = flag " + (pt.w2 ? "(" + pt.w2.desync + ")"
        : "(refused: " + pt.refused + ")"));
  ok(pt.w2 && /bundle@tick/.test(pt.w2.desync || ""),
     "P4: отровата в бандела се хваща В КАСКАДАТА (банделен референд), " +
     "не се чака късен H: " + (pt.w2 ? pt.w2.desync : "-"));
  ok(pt.w2 && /\[(dots|live|dots\+live)\]/.test(pt.w2.desync || ""),
     "P4: десинхът назовава слоя: " + (pt.w2 ? pt.w2.desync : "-"));
  const pl = runChain({ poisonLiveFrom: DROP + 450 });
  ok(pl.w2 ? !!pl.w2.desync : false, "P4: отровен live = flag");
  if (pl.w2 && pl.w2.desync) {
    // Атрибуцията сравнява СЪЩИЯ ТИК: референда се стъпва чисто до
    // cursor-а на flag-натия свят. Сравнение между различни моменти е
    // шум (всичко се различава), не атрибуция.
    const refP = (() => {
      const w = Core.createWorld({ seed: SEED, nHeroes: 2 });
      w.start();
      for (let t = 0; t < pl.w2.cursor; t++) {
        const f = hist[t].slice();
        if (t >= DROP) f[1] = 0;
        if (t === DROP) { const hh = w.heroes[1]; if (hh) { hh.alive = false; hh.moving = false; } }
        w.stepTick(f);
      }
      return w;
    })();
    const layer = Layers.attribute(pl.w2.w, Layers.project(refP));
    ok(layer === "live", "P4: атрибуцията сочи live (живият слой, не dots)");
  } else ok(false, "P4: атрибуцията изисква flag");

  const p2 = (() => {
    const loader = Catchup.createChainLoader({
      makeWatcher: () => { throw new Error("не трябваше да стигне дотук"); } });
    loader.feed({ t: "C", seed: 1, N: 2, T0: 0, C: 1, snap: "x", tail: [[]], out: [] });
    return loader.status();
  })();
  ok(/^refused/.test(p2), "P4: данни без manifest = отказ с причина");

  const p3 = (() => {
    const loader = Catchup.createChainLoader({
      makeWatcher: () => { throw new Error("не трябваше да стигне дотук"); } });
    loader.feed({ t: "M", tickNow: 1, chain: ["live"],
                  parts: [{ id: "live", n: 2 }] });
    const frag = { t: "C", layer: "live", i: 0, n: 2, seed: 1, N: 2, T0: 0, C: 1,
                   snap: "x", tail: [[]], out: [] };
    loader.feed(frag);
    loader.feed(JSON.parse(JSON.stringify(frag)));   // дупlicate на част 0
    return loader.status();
  })();
  ok(/^refused/.test(p3), "P4: дуплиран/неепълен товар = отказ (ПЪЛНО или нищо)");
}

console.log(fails.length ? "\nЧЕРВЕНО: " + fails.join(" | ")
                        : "\nЗЕЛЕНО: веригата е доказана");
process.exit(fails.length ? 1 : 0);
