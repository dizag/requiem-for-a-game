// src/adapters/net-relay/layers.js — ESM port of net-layers.js (B0 T12).
// The UMD factory body is moved verbatim into makeLayers(PacCore): the core
// is injected (only .fnv1a is used), never imported — the adapter does not
// import src/core. The pure parts are also exported directly (bottom).
// net-layers.js — ЕДИНЕН sync-път като верига от зареждащи се лейъри
// (DESIGN-layers-v2, Етап 2). Общ UMD: релей (node) + страница + харнеси.
//
// ДОГОВОР (три неща, и само три):
// 1. REGISTRY: всеки свят е списък от лейъри {id, kind, deps}. kind-овете:
//      STATIC   — файл/масив като източник (фиксирана карта: стените И
//                 точките идват от файла; seed не участва).
//      DERIVED  — нищо не се предава; само seed + правилото.
//      EVENT    — логове {tick, layerId, key, value} (портали/скриптове —
//                 днес ги няма, но договорът ги вече има).
//      LIVE     — чекпоинт (snapshot) + доиграване на входния стррийм.
// 2. RED: deps-first, после STATIC→DERIVED→EVENT→LIVE, после id.
//    Цикъл/нещо нееднозначно = ХВЪРЛЯ, не гадае. Веригата е чиста функция
//    → релей и клиент я смятат НЕЗАВИСИМО и задължително стигат до един
//    и същи ред (доказва се с тест, не с вяра).
// 3. PROJECTIONS: snapshot-ът на core-а се разсята по долната граница
//    точно — "DOTS:" и нататък е tudo за dots-слоя, "LIVE:" е всичко за
//    живото. sum на проекциите = целият snapshot, затова сензорът за
//    дивергенция НЕ се сменя (няма втори truth, няма version schism по
//    жиците); веригата само добавя АТРИБУЦИЯ: при разминаване се вижда
//    КОЙ лейър пръв се е разминал.
//
// Капани, закодирани тук (всички платени с часове миналата седмица):
// - Мъртъв seed-отпечатък ≠ валиден свет: само seed не стига, ако един
//   от играчите е заредил ДРУГА карта или е счупил ?maze=. manifest-ът
//   носи hash-и, за да се види ТОВА, а не да се мълчи 5 тика.
// - Фалшивият свят е по-лош от менюто: счупен projection/разреден ред =
//   отказ с причина, никога нула-нагаждане.
export function makeLayers(PacCore) {

  const KIND_ORDER = { STATIC: 0, DERIVED: 1, EVENT: 2, LIVE: 3 };

  // ---------- registry ----------
  // СЪСТОЯНИЕТО НА ИГРАТА (default) = generators свят: map и dots са
  // DERIVED (само seed + rnd-prefix ги описват), live-ът е чекпоинт+стррийм.
  function defaultSpecs() {
    return [
      { id: "map.gen",  kind: "DERIVED", deps: [] },
      { id: "dots",     kind: "DERIVED", deps: ["map.gen"] },
      { id: "vacancies", kind: "EVENT",  deps: [] },
      { id: "live",     kind: "LIVE",    deps: ["map.gen", "dots", "vacancies"] },
    ];
  }
  // Фиксирана карта (?maze=): стените, точките, енерджерите и кастингите
  // идват ОТ ФАЙЛА при всички — ЕДИН STATIC лек слой, не се пращат.
  function fixedMapSpecs() {
    return [
      { id: "map",      kind: "STATIC",  deps: [] },
      { id: "vacancies", kind: "EVENT",  deps: [] },
      { id: "live",     kind: "LIVE",    deps: ["map", "vacancies"] },
    ];
  }
  function specsFor(opts) {
    opts = opts || {};
    if (opts.specs) return opts.specs.map(s => Object.assign({}, s));
    if (typeof opts.mazeRef === "string" && opts.mazeRef !== "")
      return fixedMapSpecs();
    return defaultSpecs();
  }

  // ---------- верига (ред на товарене) ----------
  // Чиста функция: един inputs-обект → единствен правилен ред. Релейто я
  // вика при manifest, клиентът — ПРИ ВСЯКО товарене, и сравнява реда с
  // манифеста (различие = отказ с причина: някъде се е появила втора
  // истина). Цикъл = ХВЪРЛЯ ("cycles would deadlock the chain").
  function chain(specs) {
    const byId = new Map();
    for (const s of (specs || defaultSpecs())) {
      if (byId.has(s.id)) throw new Error("дуплиран лейър " + s.id);
      if (!(s.kind in KIND_ORDER))
        throw new Error("лейър " + s.id + " е с непознат kind " + s.kind);
      for (const d of (s.deps || []))
        if (![...byId.keys(), ...specs.map(t => t.id)].includes(d))
          throw new Error("лейър " + s.id + " зависи от непознат " + d);
      byId.set(s.id, s);
    }
    const done = new Set();
    const out = [];
    // Kanon na Verigoi: posochvame vsichki "nulavi" (vsichki zavisimosti
    // statichni) i iztirname po edin red po edin — redat e ednoznachen
    // sled vsyaka stъпка (posle kind, posle id).
    let size = byId.size;
    while (out.length < size) {
      const ready = [...byId.values()]
        .filter(s => !done.has(s.id) && (s.deps || []).every(d => done.has(d)))
        .sort((a, b) => (KIND_ORDER[a.kind] - KIND_ORDER[b.kind]) ||
                        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      if (!ready.length) {
        const stuck = [...byId.values()].filter(s => !done.has(s.id)).map(s => s.id);
        throw new Error("цикъл в веригата: " + stuck.join(","));
      }
      for (const s of ready) { out.push(s); done.add(s.id); }
    }
    return out.map(s => ({ id: s.id, kind: s.kind, deps: (s.deps || []).slice() }));
  }

  // ---------- manifest ----------
  // hash-ите са НА РЕЛЕТО (нещо като authority). При resync клиентът
  // сравнява СВОИТЕ проекции със тях — това е сензорът за нови обикновени
  // бъгове (разреден файл, различна опашка, объркан seed).
  function manifest(room) {
    const specs = specsFor(room);
    const ch = chain(specs);
    return { t: "M", tickNow: room.tickNow | 0,
             chain: ch.map(l => l.id),
             kinds: Object.fromEntries(ch.map(l => [l.id, l.kind])),
             deps: Object.fromEntries(ch.map(l => [l.id, l.deps])),
             checksums: room.checksums || {} };
  }

  // ---------- projections (долната граница е ДОКАЗАНА с test-layer-chain) ----------
  // Една-едва дефиниция на слоевете: СЪЩАТА разсяка като layerChecksums()
  // на core-а (split по "|" пред H/G). Където и да се появи втора дефиниция,
  // тя става втори truth — затова и двете страни я споделят, не я копират.
  function splitSnapshot(s) {
    return s.split(/(?=\|[HG])/);   // [summary, |H..., |G...]
  }
  function dotsKeys(w) {
    let s = "";
    for (const k of w.dots) s += "," + k;
    return s;
  }
  function project(w) {
    // conquest-суфиксът |Q… (последен в snapshot-а) — в слоя dots, както в
    // core-ския layerChecksums(); в classic го няма => същото като преди.
    const s = w.snapshot(), qi = s.indexOf("|Q");
    const q = qi < 0 ? "" : s.slice(qi);
    const sp = splitSnapshot(qi < 0 ? s : s.slice(0, qi));
    return {
      live: PacCore.fnv1a((sp[1] || "") + (sp[2] || "")),
      dots: PacCore.fnv1a((sp[0] || "") + q + dotsKeys(w)),
    };
  }

  // Атрибуция на разминаване: кой лейър пръв се е разминал. Извиква се
  // САМО след хванат дивергенция — на топъл свят, за минути, не на минути.
  // net §6.3: first every id of w.layerSums() (base and plugin layers, in
  // the layer set's order) that ref carries, then the legacy dots/live
  // projections — a {dots, live}-only ref is attributed as before.
  function attribute(w, ref) {
    const sums = w.layerSums ? w.layerSums() : {};
    for (const id of Object.keys(sums))
      if (ref[id] !== undefined && sums[id] !== ref[id]) return id;
    const p = project(w);
    for (const l of ["dots", "live"])
      if (ref[l] !== undefined && p[l] !== ref[l]) return l;
    return "unknown (форматът съвпада — търси извън проекциите)";
  }

  // Допълнителният поглед ВЪРХУ единния truth: project() разсята точния
  // материал на tickHash по слоеве (за атрибуция). chainHash пренася СЪЩИЯ
  // material — ако някога се различат по flag-ите, имаме втори truth.
  function chainHash(w) {
    const sp = splitSnapshot(w.snapshot());
    return PacCore.fnv1a(sp.join("") + dotsKeys(w));
  }

  return { defaultSpecs, fixedMapSpecs, specsFor, chain, manifest,
           splitSnapshot, project, attribute, chainHash, KIND_ORDER };
}

// The parts that never touch the core, usable without injecting it.
const PURE = makeLayers(null);
export const { defaultSpecs, fixedMapSpecs, specsFor, chain, manifest,
               splitSnapshot, KIND_ORDER } = PURE;
