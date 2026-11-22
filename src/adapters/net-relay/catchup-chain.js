// src/adapters/net-relay/catchup-chain.js — createChainLoader, the loader
// over the chain manifest (M) -> data layers (P) -> stream (C).

// ---------- Етап 2: верига от зареждащи се лейъри ----------
// createChainLoader({makeWatcher, maxWaitMs}) — преносим товарач ВЪРХУ
// веригата M → данни (P) → поток (C). Транспортът е под него (WS с
// гарантиран ред или двойка loopback тръби — единият и същ товарач). Правила:
//  - manifest ПЪРВИ: той носи реда; без него данни не се пипат
//    (без ред няма как да знаеш какво е едно и кое е друго);
//  - ПЪЛНО или нищо: счупен/непълен товар = отказ с причина, никога
//    частично кърпене (урок 0.2516);
//  - ready = всички layers applied → тогава се сглобява watcher-ът;
//  - feed() връща състояние ("wait"/"ready"/"refused:…"), main loop-ът
//    само го чете.
export function createChainLoader(opts) {
  const st = {
    manifest: null,
    got: new Map(),                 // part id -> {i, n, …}
    missing: new Map(),             // layer id -> {n, have} за дупките
    refused: null,
    watcher: null,
    maxWaitMs: opts.maxWaitMs || 15000,
    born: Date.now(),
  };
  st.feed = function (m) {
    if (st.refused || !m) return st.status();
    if (st.watcher) { st.watcher.feed(m); return st.status(); }
    if (m.t === "M") {
      if (st.manifest)
        return (st.refused = "втор manifest — веригата вече се товареше");
      st.manifest = m;
      for (const p of (m.parts || []))
        st.missing.set(p.id, { n: p.n, have: 0 });
      return st.status();
    }
    if (!st.manifest) {
      if (m.t === "C" || m.t === "P")
        return (st.refused = "данни преди manifest — нямам ред на товарене");
      // живи редове преди manifest: буфер (техният часовник тръгва от
      // готовия свят; old-стойностите се прецедират от watcher-а).
      (st.pending = st.pending || []).push(m);
      return st.status();
    }
    if (m.t === "P" || m.t === "C") {
      const id = (m.t === "C") ? "live" : m.layer;
      if (!id) return (st.refused = "P-съобщение без слой");
      const rec = st.missing.get(id);
      if (!rec) return (st.refused = "слой " + id + " не е в манифеста");
      const n = m.t === "C" ? 1 : (m.n || 1);
      rec.have++;
      const key = id + "#" + (m.i == null ? 0 : m.i);
      if (st.got.has(key))
        return (st.refused = "дуплиран част " + key);
      st.got.set(key, m);
      if (st.missing.get(id)) st.missing.set(id, rec);
      if (rec.have < rec.n) return st.status();
      st.missing.delete(id);
      if (st.missing.size === 0) st.assemble();
      return st.status();
    }
    // Живи редове, дошли ПРЕДИ веригата е готова: ПЪЛНО или нищо важи и
    // за транспорта — не се изхвърлят, а се буферират и флашват при
    // assembly (техният порядък е запазен, каналът не лъже за реда).
    (st.pending = st.pending || []).push(m);
    return st.status();
  };
  st.assemble = function () {
    const parts = (st.manifest.parts || [])
      .map(p => st.got.get(p.id + "#" + (p.i == null ? 0 : p.i)));
    let C = null;
    for (const p of parts) if (p && p.t === "C") C = p;
    if (!C) return (st.refused = "няма поток в веригата — веригата не стига до края");
    // Данните на layer-ите P се прилагат ПЪРВО по манифестния ред (тук
    // са само статични файлови layer-и; после веригата дава потока).
    const applied = [];
    for (const p of parts) if (p && p.t === "P") applied.push(p);
    try {
      st.watcher = opts.makeWatcher(C, applied, st.manifest);
      // буферът на транспорта се изсипва В ПОРЪДЪКА си, после редът на
      // канала продължава нормално (никоя буфера не се губи).
      for (const pm of (st.pending || [])) st.watcher.feed(pm);
    } catch (e) {
      st.refused = "сглобката падна: " + e.message;
    }
  };
  st.status = function () {
    if (st.refused) return "refused:" + st.refused;
    if (st.watcher) return "ready";
    if (Date.now() - st.born > st.maxWaitMs)
      return (st.refused = "веригата не дойде до " + st.maxWaitMs + " ms");
    return "wait (" + st.got.size + "/" +
           ((st.manifest && st.manifest.parts) || []).length + " чисти)";
  };
  return st;
}
