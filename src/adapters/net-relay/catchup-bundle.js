// src/adapters/net-relay/catchup-bundle.js — buildBundle, the relay's side
// of the late join: from the room's archive a snapshot at T0, the tail of
// codes up to C, the scene line and the reference hashes (see catchup.js).
import { cqAutoStart } from "./catchup-rules.js";
import { archiveView, baseTickOf, liveSeats, commitFront } from "./catchup-archive.js";
import { stageLine, stageTools } from "./catchup-stage.js";

// ---------- страната на релето ----------
// room = стаята на net-server: {seed, N, arch: Map(seat->Map(тик->код)),
// free: Set(освободени седалки), started}. window = големина на опашката.
export function buildBundle(room, Core, opts) {
  opts = opts || {};
  const WINDOW = opts.window == null ? 2000 : opts.window;
  if (room.seed === undefined || room.seed === null)
    return { ok: false, why: "стаята е без seed (Math.random) — светът не е възстановим" };
  const N = room.N;
  // Net §6.8: the room's world options (room.worldOpts) and plugin set
  // (room.plugins, ids) are an envelope: every createWorld here gets them
  // as they are, the bundle echoes them unchanged. opts.pluginSet (the
  // relay's plugin objects for those ids) wins over the ids when given.
  // The room's own facts (seed, nHeroes, map) go last: an option never
  // overrides them. A room without them builds exactly as before.
  const plugins = opts.pluginSet || room.plugins;
  // one merge style everywhere (net §6.8): object spread copies a key such as
  // "__proto__" as a plain own key, as the page does; Object.assign would
  // run its setter and build a different world
  const rules = { ...(room.worldOpts || {}), ...(plugins ? { plugins: plugins } : {}) };
  const arch = room.arch || new Map();
  const free = room.free || new Set();
  const { cmdsAt, applyCmds, offAt, segsAt } = archiveView(room);
  const baseAt = baseTickOf(room);
  const lv = liveSeats(room, N, arch, free, baseAt, segsAt);
  if (!lv.ok) return lv;
  const live = lv.live;
  const C = commitFront(room, live, arch, baseAt);
  // (Нямаше такова правило: кратко != невалидно — целият архив до C
  //  е плътен, cascade-ът просто репликира ВСИЧКО от 0. Твърде
  //  краткият archive убиваше и връщащия се играч, и наблюдателя;
  //  реалният предпазител е проверката за ДУПКА по-горе.)
  const T0 = Math.max(baseAt, C - WINDOW);
  if (C < T0)
    return { ok: false, why: "архивът не стига до снимката (тик " + baseAt + ")" };

  const { out, stage } = stageLine(room, N, free, arch);

  // 4) Референден headless-реплей за снапшота: целият стррийм [0..T0),
  //    със същите убийства на седалките в точния им тик.
  let w;
  try {
    w = Core.createWorld({
      ...rules, seed: room.seed >>> 0, nHeroes: N,
      ...(opts.layout ? { layout: opts.layout } : {}),
      ...(opts.cols ? { cols: opts.cols, rows: opts.rows } : {}) });
    // B0 T11: стая от снимката на собственика (r.base) тръгва от нея:
    // createWorld(opts) -> restore(base) -> rebase(), както и страницата.
    // (fix 3: room.baseAt set = a base from this session, not rebased)
    if (room.base !== undefined && room.base !== null) {
      w.restore(room.base);
      if (Number.isInteger(room.baseAt)) {
        // Task 9: the snap's world tick (w.tick steps only in play/cool,
        // so it may differ from the net tick baseAt)
        const bt = Number.isInteger(room.baseTick) ? room.baseTick : room.baseAt;
        if (w.tick !== bt) throw new Error("base tick " + w.tick + " ≠ " + bt);
      } else w.rebase();
    } else w.start();
  } catch (e) {
    return { ok: false, why: "свят не се построи: " + e.message };
  }
  const { openAt, zeroAt, applyStage, tl } = stageTools(out, stage, T0);
  // B0 T11: в try — команда или снимка, която чупи ядрото, дава отказ
  // (ok:false), а не изключение в релето.
  try {
  for (let t = baseAt; t < T0; t++) {
    cqAutoStart(w);
    applyStage(w, t);
    const f = [];
    for (let s = 0; s < N; s++) {
      if (zeroAt(s, t)) { f.push(0); continue; }  // V-поток
      const a = arch.get(s);
      const c = a && a.get(t);
      // Записаният код минава такъв, какъвто е — и вътре в празния
      // прозорец. Реплеят върви по същия ред, по който живата игра е
      // приложила входа. «Героят на сцената ли е» го казва tl/applyStage,
      // не тикът: вакантността не е доказателство, че вход не е имало.
      if (c !== undefined) { f.push(c | 0); continue; }
      if (offAt(s, t)) { f.push(0); continue; }  // празно: наистина няма
      if (!free.has(s))                           // запис, а не измислица
        return { ok: false, why: "дупка под снапшота: седалка " + s + ", тик " + t };
      f.push(0);                // V-реплика (обяснено по-горе)
    }
    applyCmds(w, t);
    w.stepTick(f);
  }
  } catch (e) {
    return { ok: false, why: "реплей до снапшота се счупи: " + e.message };
  }

  // 5) Опашка [T0..C) — кодовете, от които закъснелият строи отново.
  const tail = [];
  for (let s = 0; s < N; s++) {
    const a = arch.get(s);
    const from = openAt.get(s);
    const end = from !== undefined ? Math.min(from, C) : C;
    const row = [];
    for (let t = T0; t < end; t++) {
      const c = a && a.get(t);
      // Същото и тук: редът в живата игра е носил записания код, а не
      // нула. Опашка с измислени нули би построила свят, който НИКОЙ не
      // е гледал, и кръстоската с hs би лъжала, че е съвпаднал.
      if (c !== undefined) { row.push(c | 0); continue; }
      if (offAt(s, t)) { row.push(0); continue; }  // празно: няма запис
      if (!free.has(s))
        return { ok: false, why: "дупка в опашката: седалка " + s + ", тик " + t };
      row.push(0);              // V-реплика
    }
    tail.push(row);
  }

  // 6) Референден запис на опашката [T0..C): снапшотът се взима на T0,
  //    после СВЕЖ свят + restore + същата опашка = битово ИДЕНТИЧЕН
  //    поток с реплея на наблюдателя. Не продължение върху live-света —
  //    това би било replay-срещу-live, две stream-а, които се разминат
  //    веднага (инвариант DESIGN-layers-v2: сравняват се ЕДНАКВИ stream-
  //    а, не паралелни източници). На всеки 25 тика: [tick, wireHash,
  //    dots, live] (25 = кратно на 5 — аларменият период не се чупи).
  //    Слоевите хешове са само за атрибуция на слоя. Без записа каскадата
  //    е сляпа; с него отрова се вижда до 25 тика след влизането ѝ.
  //    При guest layout (opts.layout/cols) zapis-ът отпада — референдът
  //    важи само за стандартна карта, строена от seed.
  //    maps-are-data: a room with rules (the new core) always has a map,
  //    so its reference is built on that same map; an old-core room keeps
  //    the rule above.
  const HS_EVERY = opts.hsEvery == null ? 25 : opts.hsEvery;
  const hs = [];
  const snapStr = w.serialize();          // състояние НА T0 — то се предава
  if (!opts.cols && (!opts.layout || !!room.rules)) try {
    const rw = Core.createWorld(
      { ...rules, seed: room.seed >>> 0, nHeroes: N,
        ...(opts.layout ? { layout: opts.layout } : {}) });
    rw.restore(snapStr);
    for (let t = T0; t < C; t++) {
      cqAutoStart(rw);
      applyStage(rw, t);
      const f = new Array(N).fill(0);
      for (let s = 0; s < N; s++) {
        if (zeroAt(s, t)) continue;   // правило 0
        const v = tail[s][t - T0];
        if (v === undefined)
          return { ok: false,
                   why: "дупка в опашката (референден реплей): седалка " +
                        s + ", тик " + t };
        f[s] = v;
      }
      applyCmds(rw, t);
      rw.stepTick(f);
      if ((t - T0) % HS_EVERY === HS_EVERY - 1) {
        const lc = rw.layerChecksums();
        hs.push([t, rw.wireHash(), lc.dots, lc.live]);
      }
    }
  } catch (e) {
    return { ok: false,
             why: "референден реплей на опашката се счупи: " + e.message };
  }
  const msg = { t: "C", seed: room.seed >>> 0, N: N, T0: T0, C: C,
                mapId: w.mazeId(),
                worldOpts: room.worldOpts, plugins: room.plugins,
                snap: snapStr, tail: tail, out: out, tl: tl, hs: hs };
  // B0 T11: командите от T0 нататък ([тик, seat, c] по тик, после по
  // мястото, после по пристигане) — и тези над C: изпратени са преди
  // поемането и закъснелият иначе не би ги видял. Само в стая с r.cmds.
  if (room.cmds) {
    const cl = [];
    for (const t of Array.from(room.cmds.keys()).sort((x, y) => x - y)) {
      if (t < T0) continue;
      for (const e of cmdsAt(t) || [])
        cl.push(e.length > 2 ? [t, e[0], e[1], e[2]] : [t, e[0], e[1]]);   // e[2]: the carrier (net §6.2)
    }
    msg.cmds = cl;
  }
  return { ok: true, T0: T0, C: C, msg: msg };
}
