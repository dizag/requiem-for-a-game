// src/adapters/net-relay/catchup-watcher.js — createWatcher, the late
// watcher's side: a world from seed, restore of the snap, the cascade over
// the tail, then live rows with the hash cross-checks. The core is injected
// (opts.PacCore, opts.world or makeCatchup's PacCore), never imported.
import { cqAutoStart, unpackRules } from "./catchup-rules.js";
import { createRowFeed } from "./catchup-rowfeed.js";

// ---------- страната на закъснелия наблюдател ----------
// opts = {seed, N, T0, C, snap, tail, out, cap?, world?, now?}
export function createWatcher(opts, PacCore) {
  const Core = opts.PacCore || PacCore;
  // net §6.8: the bundle's envelope (worldOpts, plugin ids) as it is
  const w = opts.world || Core.createWorld({
    ...(opts.worldOpts || {}), ...(opts.plugins ? { plugins: opts.plugins } : {}),
    ...(opts.layout ? { layout: opts.layout } : {}),
    seed: opts.seed >>> 0, nHeroes: opts.N });
  // Сензор за карта: картата трябва да е ЕДНАКВА преди snapshot-ът да
  // е повярван — при different map позициите кацат в стени. Отказ с
  // причина, не игра във фалшив свят.
  if (opts.mapId && w.mazeId && w.mazeId() !== opts.mapId) {
    return { desync: "different map: room=" + opts.mapId +
                     ", local=" + w.mazeId() + " — общ линк, не два свята",
             cmp: 0, bad: 0, cursor: opts.T0, steps: 0,
             feed: function () {}, stepReady: function () { return 0; },
             out: unpackRules(opts.out).out, retiring: new Map(),
             rowReady: function () { return false; } };
  }
  if (opts.T0 > 0) w.restore(opts.snap); else w.start();
  const cap = opts.cap == null ? Infinity : opts.cap;
  // B0 T12: the input rows, the out/outTo/reviveAt/retiring rules, the
  // bundle's scene line and the I/F/V/BACK feed are createRowFeed's (one
  // definition, below); the watcher adds the world, the hashes and the
  // LS-like surface. Parity with net-catchup.js createWatcher:
  // test-b0/net-adapter.test.mjs ("watcher parity").
  const st = createRowFeed({ N: opts.N, start: opts.T0, out: opts.out,
                             tl: opts.tl, tail: opts.tail });
  const rows = st.rows, out = st.out, retiring = st.retiring;
  const refH = new Map();   // тик -> [wireHash, dots, live] ОТ БАНДЕЛА:
                            // реплей на релето над СЪЩИЯ поток. Не е втори
                            // източник на истина — сравнението е само на
                            // ЕДНАКВИ тикове и върху една и съща stream;
                            // монологичният tickHash по H-канала си остава
                            // единствената ЖИВА истина (договор за една
                            // имплементация, не за два паралелни източника)
  for (const r of (opts.hs || [])) if (r && r.length >= 4) refH.set(r[0], r);
  const ownH = new Map();                 // тик -> моят wireHash (mod 5)
  const hIn = new Map();                  // "тик,src" -> чужд хаш
  Object.assign(st, {
    w: w, N: opts.N, cursor: opts.T0, cap: cap,
    cmp: 0, bad: 0, firstBad: null, desync: null,
    steps: 0, rows: rows, out: out, retiring: retiring, ownH: ownH,
  });

  // Cascade + live наведнъж: стъпва докато редовете са пълни (максимум
  // maxSteps на извикване — харнесът/страницата решава темпото).
  st.stepReady = function (maxSteps) {
    let n = 0;
    while (!st.desync && st.cursor < st.cap && n < maxSteps &&
           st.rowReady(st.cursor)) {
      const T = st.cursor;
      cqAutoStart(w);
      // Събития от сцената: времева линия на бандела и живият канал
      // V/BACK. И двете са разказ за един и същ свят — при бандел с
      // линия живите събития също се прилагат (закъснял BACK = реално
      // възкресяване, нова дупка = реална смърт). Където линията вече
      // е говорила за седалката на същия тик, тя печели.
      for (const e of st.stageFor(T)) w.applySys(e[0], { k: e[1] });
      w.stepTick(st.frameAt(T));
      rows.delete(T);
      if (T % 5 === 4 || refH.has(T)) {
        const h = w.wireHash();       // net §6.3: what H carries
        const rp = refH.get(T);
        if (rp) {
          st.cmp++;
          if (rp[1] !== h && !st.desync) {
            const lc = w.layerChecksums();
            let layer = "формат само";
            if (lc.dots !== rp[2] && lc.live !== rp[3]) layer = "dots+live";
            else if (lc.dots !== rp[2]) layer = "dots";
            else if (lc.live !== rp[3]) layer = "live";
            st.desync = "bundle@tick" + T + " [" + layer + "] (аз " + h +
                        ", реф " + rp[1] + ")";
          }
        }
        if (T % 5 === 4) {
          ownH.set(T, h);
          if (ownH.size > 400) ownH.delete(T - 400 * 5);
          for (let src = 0; src < opts.N; src++) {
            const k = T + "," + src;
            if (hIn.has(k)) {
              st.cmp++;
              if (hIn.get(k) !== h && !st.desync)
                st.desync = "hash@tick" + T + " (аз " + h + ", от " + src + " " +
                            hIn.get(k) + ")";
              hIn.delete(k);
            }
          }
        }
      }
      st.cursor++; n++; st.steps++;
    }
    return n;
  };

  // LS-подобна повърхност за помпата runNet: закъснелият се качва в СЪЩИЯ
  // цикъл, без копие на помпата. me=-1 и празен press = наблюдателят само
  // слуша; редът изчезва след консумация, за да не расте паметта.
  st.me = -1;
  st.N = opts.N;
  st.hIn = hIn;                          // помпата чуди чуждите хашове оттук
  st.ownH = ownH;
  st.held = false;
  st.deadMs = 10000;
  st.execTick = opts.T0;
  st.lastRx = Date.now();          // кога за последно дойде кадрушка от потока
  st.press = function () {};
  st.status = function (T) {
    if (T < st.execTick) return "old";
    if (st.rowReady(T)) return "ok";
    /* ЧЕСТЕН КРАЙ (8 ное 2026): 10 s без нито една кадрушка значи, че
       стаята е мираж — помпата обявява прекъсване (банер и менюто), а не
       безкрайно чакане. Ръчният тест от 8 ное видя точно такава стая:
       вторият прозорец замръзна мълчаливо за 25 s в нея. */
    if (Date.now() - st.lastRx > st.deadMs)
      return "dead:няма поток " + (st.deadMs / 1000) + " s";
    return "wait";
  };
  st.frame = function (T) {
    const f = st.frameAt(T);
    rows.delete(T);
    return f;
  };
  st.advance = function () { st.execTick++; st.cursor = st.execTick; };
  st.batchAfterStep = function () {};

  // Един входен поток като на LS: I/F/V/H. Няма NACK/таймаути —observer-ът
  // не играе; при непълен ред просто спира и чака (или изтича cap-а).
  const rowFeed = st.feed;
  st.feed = function (m) {
    if (st.desync || !m) return;
    if (m.t === "I" || m.t === "F" || m.t === "V" || m.t === "BACK" ||
        m.t === "H" || m.t === "p") st.lastRx = Date.now();
    if (m.t === "I" || m.t === "F" || m.t === "V" || m.t === "BACK") {
      rowFeed(m);
    } else if (m.t === "H") {
      if (m.src === undefined) return;
      const k = m.tick + "," + m.src;
      if (ownH.has(m.tick)) {
        st.cmp++;
        if (ownH.get(m.tick) !== m.h && !st.desync)
          st.desync = "hash@tick" + m.tick + " (аз " + ownH.get(m.tick) +
                      ", от " + m.src + " " + m.h + ")";
      } else {
        hIn.set(k, m.h);
        if (hIn.size > 600) hIn.delete(hIn.keys().next().value);
      }
    }
  };
  st.onMsg = st.feed;   // страницата чува през ls.onMsg — като при играча
  return st;
}
