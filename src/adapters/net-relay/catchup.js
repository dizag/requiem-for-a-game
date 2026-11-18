// src/adapters/net-relay/catchup.js — ESM port of net-catchup.js (B0 T12).
// The UMD factory body is moved verbatim into makeCatchup(PacCore): the core
// is injected, never imported (the adapter does not import src/core).
// B0 T12 additions (marked) follow the moved body: createRowFeed (the
// watcher/joiner input rows without a world), splitBundle and replayBundle.
// net-catchup.js — late-join v1 (P3-lite): пренос на състояние от архива.
// ДВЕТЕ страни на transfer-а, общ UMD (node + browser):
//  buildBundle(room, PacCore, opts) — страната на релето. От r.arch строи
//    снапшот на T0 + опашка-кодове до последно напълно покрития тик.
//    Непълен архив (дупка под покритието на ЖИВА седалка) = отказ. Никакви
//    измислени нули: записаният код минава такъв, какъвто е. Нулата се
//    допуска само където НИМА запис — като реплика на V-потока, който
//    останалите реално са получили (обявено правило, не нагаждане).
//    Празният прозорец (r.vac) отговаря САМО на «героят на сцената ли е» и
//    слива отделно чрез tl; той не преразказва входовете. Еталонът (hs) се
//    строи по същите истински кодове, затова кръстоската на закъснелия е
//    око, а не самопотвърждаване.
//  createWatcher(opts) — страната на закъснелия. Свят от seed, restore на
//    снапа, cascade-преиграване на опашката, после live-догонване по
//    пълни редове. На ЕДНАКВИ тикове сравнява tickHash с H-записите;
//    хванат разминаване = flagged, не се кърпи (страницата излиза).
// Правило за тъмно тестово измерване: всяка проверка брои cmp; сляп
// наблюдател (cmp=0) е ЧЕРВЕН резултат, не зелен.
export function makeCatchup(PacCore) {

  // ---------- страната на релето ----------
  // room = стаята на net-server: {seed, N, arch: Map(seat->Map(тик->код)),
  // free: Set(освободени седалки), started}. window = големина на опашката.
  /* Conquest (phase A): after a failed attempt the core resets itself to
     "ready" and does not spend ticks there; the player's page starts the
     next attempt at that same tick (pac-net.js netStartAttempt). Every
     replay of the stream therefore starts a conquest world it finds in
     "ready" before the next frame — the length of the wait never enters
     the stream. Classic: w.cq is null, nothing changes. */
  function cqAutoStart(w) { if (w && w.cq && w.state === "ready") w.start(); }

  function buildBundle(room, Core, opts) {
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
    // B0 T11: команди на новото ядро (r.cmds: тик -> [[seat, c], ...] по
    // ред на пристигане). Прилагат се преди stepTick на своя тик — по ред
    // на мястото, после по ред на пристигане (sort-ът е стабилен). Стая без
    // r.cmds (старата страница) минава по стария път байт по байт.
    const cmdsAt = (t) => {
      const list = room.cmds && room.cmds.get(t);
      if (!list || !list.length) return null;
      return list.slice().sort((x, y) => x[0] - y[0]);
    };
    const applyCmds = (ww, t) => {
      const list = cmdsAt(t);
      if (list) for (const e of list) ww.applyCmd(e[0], e[1]);
    };

    // Чете времевата линия. r.vac казва КОГА седалката е била без героят;
    // спрямо ТОВА се проверява стриймът, не спрямо „начни от тик 0".
    // offAt = прозорецът действа (героят го няма); той VAЛИ нула само
    // където ЗАПИС няма. Записаният код не се презаписва — виж стъпки 4/5.
    // segsAt = отсечките, в които входът СЕ чака (обратното на прозорците).
    // Без r.vac (стаи, строени на ръка) offAt винаги лъже „на сцената" —
    // старият път работи по старому.
    const offAt = (s, t) => {
      const list = room.vac && room.vac.get(s);
      if (!list || !list.length) return false;
      for (const sp of list)
        if (t >= sp[0] && (sp[1] === null || t < sp[1])) return true;
      return false;
    };
    const segsAt = (s, end) => {
      const list = room.vac && room.vac.get(s);
      if (!list || !list.length) return [[0, end]];
      const segs = []; let p = 0;
      for (const sp of list) {
        if (sp[0] > p) segs.push([p, sp[0]]);
        if (sp[1] === null) { p = Infinity; break; }
        if (sp[1] > p) p = sp[1];
      }
      if (p !== Infinity && p < end) segs.push([p, end]);
      return segs;
    };

    // 1) Пълнота на архива. Жива седалка = свързан socket, не в free.
    //    Дупка в стрийма ѝ = играта е на сталинг/мъртва → отказ (тяхното
    //    преиграване не може да е вярно). Освободените не спират C — там
    //    вали правилото, не липсата.
    //    От v2 над думата „дупка" надделява времевата линия r.vac:
    //    изискването за плътност важи САМО докато героят на седалката е на
    //    сцената. Поеман насред рунда стол е имал ПРАВО на закъснял поток
    //    (стаята си е записала прозорците при поемането), а кодове, паднали
    //    в празния прозорец, се игнорират. Истинската дупка (героят е на
    //    сцената, кодът липсва) си остава отказ: нищо не се измисля.
    // Siege Task 9 (net §6.6): a base the steward's snap gave in THIS room
    // session (room.baseAt = the net tick after the snap, set by the relay
    // when it accepts {t:"snap"}) is the world at baseAt: the replay starts
    // there, without rebase, and nothing below it is needed. No baseAt = the
    // creation base (restore + rebase, tick 0) or no base at all.
    const baseAt = room.base !== undefined && room.base !== null &&
      Number.isInteger(room.baseAt) && room.baseAt > 0 ? room.baseAt : 0;
    const live = [];
    for (let s = 0; s < N; s++) {
      if (free.has(s)) continue;
      const list = room.vac && room.vac.get(s);
      const hasV = !!(list && list.length);
      const a = arch.get(s);
      if (!a || a.size === 0) {
        // Няма записан вход. Честно е, ако мястото е било без героят сега
        // (обявен прозорец = правилото дава нула и ничия игра не спира).
        if (hasV && list[list.length - 1][1] === null) continue;
        // Task 9: the entrant of a woken empty maze (its hole closes at
        // baseAt) has sent nothing yet: live, covered up to baseAt
        if (hasV && baseAt > 0 && list[list.length - 1][1] === baseAt) { live.push(s); continue; }
        // Без времева линия (стаи, строени на ръка): старият път байт по
        // байт — празен, но ЗАПИСАН архив е валиден стрийм от нула неща
        // (договор 6 ное: краткото не е невалидно); липсващ архив е отказ.
        if (!hasV && a) { live.push(s); continue; }
        return { ok: false, why: "седалка " + s + " няма записан вход-стррийм" };
      }
      if (hasV) {
        if (list[list.length - 1][1] === null) continue; // сега е на нулата
        const keys = Array.from(a.keys()).sort((x, y) => x - y);
        for (const seg of segsAt(s, Infinity)) {
          let c = seg[0];
          for (const k of keys) {
            if (k < c) continue;
            if (k >= seg[1]) break;
            if (k === c) c++;
            else return { ok: false, why: "дупка в архива: седалка " + s +
                                           ", тик " + c + " (играта е на сталинг)" };
          }
        }
      } else {
        const keys = Array.from(a.keys()).sort((x, y) => x - y);
        let c = 0;
        for (const k of keys) {
          if (k < c) continue;
          if (k === c) c++;
          else return { ok: false, why: "дупка в архива: седалка " + s +
                                         ", тик " + c + " (играта е на сталинг)" };
        }
      }
      live.push(s);
    }
    if (!live.length)
      return { ok: false, why: "няма живи седалки — рундът приключи" };

    // 2) Commit-front C = min покритие на живите седалки (MECH §2.2).
    let C = Infinity;
    for (const s of live) {
      let mx = -1;
      const a = arch.get(s);
      if (a) for (const k of a.keys()) if (k > mx) mx = k;
      // Task 9: the woken entrant's hole closes at the base — below it its
      // code is the rule's 0, so it covers up to baseAt before its first I
      const vl = room.vac && room.vac.get(s);
      if (baseAt > 0 && vl && vl.length && vl[vl.length - 1][1] === baseAt && mx < baseAt - 1)
        mx = baseAt - 1;
      if (mx + 1 < C) C = mx + 1;
    }
    // (Нямаше такова правило: кратко != невалидно — целият архив до C
    //  е плътен, cascade-ът просто репликира ВСИЧКО от 0. Твърде
    //  краткият archive убиваше и връщащия се играч, и наблюдателя;
    //  реалният предпазител е проверката за ДУПКА по-горе.)
    const T0 = Math.max(baseAt, C - WINDOW);
    if (C < T0)
      return { ok: false, why: "архивът не стига до снимката (тик " + baseAt + ")" };

    // 3) ВРЕМЕВА ЛИНИЯ НА СЦЕНАТА + правилото „не чакай вход".
    //    двете са РАЗНЕ неща и преди бяха едно и също число:
    //      out   — от кой тик входът на мястото НЕ се чака (бъдещето след C);
    //      stage — кога героят слиза от сцената и кога се връща (Replay-а).
    //    Източникът е r.vac (интервалите, които стаята е прекарала в дупка),
    //    не архивът. Архивът помни какви кодове са минали, но не и дали
    //    героят е стъпвал на сцената между тях. Единичното „от-тик"
    //    описва само ПОСЛЕДНАТА вакантност: при повторно поет стол то
    //    твърди, че мястото е било ЖИВО през целия записан поток, и
    //    закъснелият репликира фалшив свят от тик 0 (доказано от
    //    _v9-work/probe-scope.js — 178 от 420 тика с различен модел).
    //    Едното число остав като fallback за стаи, построени на ръка
    //    (тестове), за да не се разпадне старият път.
    // Изходен формат: [seat, from] = ОТВОРЕН прозорец (край не се знае);
    // [seat, from, to] = ЗАТВОРЕН — героят се връща на `to`.
    const out = [];
    // net protocol §6.1: in memory an event is a kind, "in"/"out"; the
    // core's w.applySys decides what it does to the world. Net §6.7: the
    // wire line (tl, below) carries the kind itself (in/out/away/back).
    const stage = new Map();                        // tick -> [[seat, kind]]
    const putEv = (t, s, k) => {
      if (t < 0) return;
      // Събитие над C също пътува — в tl. BACK-ът за него се изпраща ЕДНЪЖ
      // при поемането и НЕ се повтаря към кацналия по-късно; без тик-а на
      // връщане трите табла се различават от него нататък.
      let a = stage.get(t);
      if (!a) stage.set(t, (a = []));
      a.push([s, k]);
    };
    if (room.vac && room.vac.size) {
      for (let s = 0; s < N; s++) {
        const list = room.vac.get(s);
        if (!list || !list.length) continue;
        for (const sp of list) {
          // net §6.7: a span is [from, to, kindOut, kindIn, mid]; the
          // kinds default to out/in, mid = [[tick, kind]] inside the hole
          // (an away that became out at AWAY_MS)
          putEv(sp[0], s, sp[2] || "out");          // героят слиза
          if (sp[4]) for (const e of sp[4]) putEv(e[0], s, e[1]);
          if (sp[1] === null) { out.push([s, sp[0]]); continue; }
          putEv(sp[1], s, sp[3] || "in");           // и се връща на общ тик
          out.push([s, sp[0], sp[1]]);              // затворен прозорец с край
        }
      }
    } else {
      for (let s = 0; s < N; s++) {
        if (!free.has(s)) continue;
        const a = arch.get(s);
        if (!a || a.size === 0 || (room.takers && room.takers.has(s))) {
          out.push([s, 0]); continue;
        }
        let mx = -1;
        for (const k of a.keys()) if (k > mx) mx = k;
        out.push([s, mx + 1]);
      }
      for (const pr of out.slice()) putEv(pr[1], pr[0], "out");
    }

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
    // openAt = нулата-правило („не чакай вход") само за ОТВОРЕНИ прозорци.
    // Затворените нямат какво да забраняват: краят им се знае, а стриймът
    // вътре е или записан, или пуст. Тук m.out е само двойки [s, from].
    const openAt = new Map();
    for (const e of out) if (e.length === 2) openAt.set(e[0], e[1]);
    const zeroAt = (s, t) => {
      const from = openAt.get(s);
      return from !== undefined && t >= from;
    };
    const applyStage = (ww, t) => {
      const es = stage.get(t);
      if (!es) return;
      for (const e of es) ww.applySys(e[0], { k: e[1] });
    };
    // tl = същите събития в предадения вид [T0..C). Каскадата и репликата
    // вървят по ЕДНА линия, не по две близки — иначе hs-кръстоската се
    // проверява срещу еталон, построен от същото загубено объявление.
    const tl = [];
    for (const t of Array.from(stage.keys()).sort((x, y) => x - y))
      if (t >= T0) for (const e of stage.get(t)) tl.push([e[0], t, e[1]]);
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

  // ---------- страната на закъснелия наблюдател ----------
  // opts = {seed, N, T0, C, snap, tail, out, cap?, world?, now?}
  // unpackRules = двете форми на изходния „out". Двойката [seat, from] е
  // ОТВОРЕН прозорец (край не се знае); тройката [seat, from, to] е
  // ЗАТВОРЕН — героят се връща на `to`. Повторно отвореният прозорец
  // (жив V) изтрива предишния край — като vacant() по страницата.
  // net §6.7: a tl kind is the kind itself; an old line's 1/0 is in/out
  function kindOf(v) { return typeof v === "string" ? v : (v ? "in" : "out"); }
  function unpackRules(list) {
    const out = new Map(), outTo = new Map();
    for (const e of (list || [])) {
      if (!e || e.length < 2) continue;
      out.set(e[0], e[1]);
      if (e.length > 2 && e[2] != null) outTo.set(e[0], e[2]);
      else outTo.delete(e[0]);
    }
    return { out: out, outTo: outTo };
  }
  function createWatcher(opts) {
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
  function createChainLoader(opts) {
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

  // ---------- B0 T12 additions (not in net-catchup.js) ----------
  // createRowFeed(opts) — the joiner's live input rows WITHOUT a world: the
  // I/F/V/BACK bookkeeping that createWatcher above is built on (rows, out,
  // outTo, reviveAt, retiring, the bundle's tl), but stepping is the
  // caller's. The net adapter never touches the world (it only delivers
  // ticks), so the watcher path delivers frame + stage events per tick and
  // the app steps. opts = {N, start, out, tl}; start = the first tick to
  // deliver (the bundle's C: [T0..C) is replayed by the app, see
  // replayBundle). X is not here: commands are the adapter's (relay-net.js).
  function createRowFeed(opts) {
    const N = opts.N;
    const rows = new Map();                 // тик -> масив(N) с дупки
    const ru = unpackRules(opts.out);
    const out = ru.out, outTo = ru.outTo;
    const reviveAt = new Map(), retiring = new Map();
    // net §6.7: the kinds of the live V/BACK (retKind, revKind) and an
    // out inside an already open hole (mid: tick -> [[seat, kind]])
    const retKind = new Map(), revKind = new Map(), mid = new Map();
    const start = opts.start | 0;
    // opts.tail (createWatcher): per-seat code rows starting at `start`
    for (let s = 0; s < N; s++) {
      const row = (opts.tail || [])[s] || [];
      for (let i = 0; i < row.length; i++) {
        const t = start + i;
        let r = rows.get(t);
        if (!r) rows.set(t, (r = new Array(N)));
        r[s] = row[i] | 0;
      }
    }
    for (const [s, from] of out) if (from >= start) retiring.set(s, from);
    const stageAt = new Map();
    for (const e of (opts.tl || [])) {
      if (!e || e.length < 3) continue;
      let a = stageAt.get(e[1]);
      if (!a) stageAt.set(e[1], (a = []));
      a.push([e[0], kindOf(e[2])]);
    }
    const outAt = (s, T) => {
      const f = out.get(s);
      if (f === undefined) return false;
      const to = outTo.get(s);
      if (to !== undefined && T >= to) return false;
      return T >= f;
    };
    const st = { N: N, cursor: start, desync: null, rows: rows, out: out,
                 outTo: outTo, reviveAt: reviveAt, retiring: retiring };
    st.rowReady = function (T) {
      for (let s = 0; s < N; s++) {
        if (outAt(s, T)) continue;          // свободна седалка = правило 0
        const r = rows.get(T);
        if (!r || r[s] === undefined) return false;
      }
      return true;
    };
    st.frameAt = function (T) {
      const f = new Array(N).fill(0);
      const r = rows.get(T);
      if (r) for (let s = 0; s < N; s++) if (r[s] !== undefined) f[s] = r[s];
      return f;
    };
    // the scene events of tick T as [[seat, kind]] (net protocol §6.1), in
    // createWatcher's order: the bundle's line first (net §6.7: the kind
    // as it is; an old 1/0 line still reads in/out), then live V/BACK with
    // their kinds where it is silent
    st.stageFor = function (T) {
      const ev = [];
      const es = stageAt.size ? stageAt.get(T) : null;
      if (es) for (const e of es) ev.push([e[0], e[1]]);
      const told = (s) => !!(es && es.some(e => e[0] === s));
      for (const [s, tk] of retiring) if (tk === T && !told(s)) ev.push([s, retKind.get(s) || "out"]);
      for (const e of (mid.get(T) || [])) if (!told(e[0])) ev.push([e[0], e[1]]);
      for (const [s, tk] of reviveAt) if (tk === T && !told(s)) ev.push([s, revKind.get(s) || "in"]);
      return ev;
    };
    st.consume = function (T) { rows.delete(T); stageAt.delete(T); mid.delete(T); st.cursor = T + 1; };
    st.feed = function (m) {
      if (st.desync || !m) return;
      if (m.t === "I" || m.t === "F") {
        const src = m.src;
        if (src === undefined || src >= N) return;
        const seq = m.t === "I" ? (m.codes || []) : [m.code];
        for (let i = 0; i < seq.length; i++) {
          const t = (m.tick | 0) + i;
          if (t < st.cursor) continue;
          let r = rows.get(t);
          if (!r) rows.set(t, (r = new Array(N)));
          r[src] = seq[i] | 0;
        }
      } else if (m.t === "V") {
        const s = m.seat, from = m.from | 0;
        if (s === undefined || s >= N) return;
        const existing = out.get(s);
        // net §6.7: an out inside the open hole (away -> out at AWAY_MS)
        // is a scene event only; the hole and its zeros stay
        if (m.kind === "out" && existing !== undefined && !outTo.has(s)) {
          if (from < st.cursor) {
            st.desync = "vacant:late out седалка " + s + " @тик " + from +
                        " (cursor " + st.cursor + ")";
            return;
          }
          let a = mid.get(from);
          if (!a) mid.set(from, (a = []));
          a.push([s, "out"]);
          return;
        }
        if (from < st.cursor && !(existing !== undefined && existing <= from)) {
          st.desync = "vacant:late седалка " + s + " @тик " + from +
                      " (cursor " + st.cursor + ")";
          return;
        }
        if (m.codes && m.codes.length) {
          const s0 = from - m.codes.length;
          for (let i = 0; i < m.codes.length; i++) {
            const t = s0 + i;
            if (t < st.cursor) continue;
            let r = rows.get(t);
            if (!r) rows.set(t, (r = new Array(N)));
            r[s] = m.codes[i] | 0;
          }
        }
        if (existing === undefined) {
          out.set(s, from);
          retiring.set(s, from);
          retKind.set(s, m.kind || "out");
        } else if (outTo.has(s)) {
          outTo.delete(s);
          reviveAt.delete(s);
          out.set(s, from);
          retiring.set(s, from);
          retKind.set(s, m.kind || "out");
        }
      } else if (m.t === "BACK") {
        const b = m.from | 0;
        if (out.has(m.seat)) {
          if (b > st.cursor) {
            outTo.set(m.seat, b);
            reviveAt.set(m.seat, b);
            revKind.set(m.seat, m.kind || "in");
          } else {
            st.desync = "закъснял BACK @тик" + st.cursor;
          }
        }
      }
    };
    return st;
  }

  // splitBundle(msg) -> {bundle, later}: the relay's bundle (a {t:"C"} with
  // T0/C/snap/tail/out/tl/hs and, in a rules room, cmds [[tick, seat, c]])
  // cut at C. bundle.cmds keeps the commands BELOW C (the app replays them
  // with the tail); later = the commands at ticks >= C as [tick, seat, c],
  // which the adapter delivers through onTick when it reaches those ticks.
  function splitBundle(msg) {
    const all = Array.isArray(msg.cmds) ? msg.cmds : [];
    const bundle = Object.assign({}, msg);
    bundle.cmds = all.filter(e => e[0] < msg.C);
    return { bundle: bundle, later: all.filter(e => e[0] >= msg.C) };
  }

  // replayBundle(w, b) -> {ok, steps} | {ok:false, why}: the app's side of
  // the catch-up, moved from pac-net.js's resume branch. w is a world the
  // caller made (createWorld({...worldOpts, plugins, seed, nHeroes:N}) of
  // the room) — the core is never imported here. Map check BEFORE restore,
  // restore(snap), then for t in [T0, C): conquest auto-start, the scene
  // line tl (or the out pairs), the commands of t (seat order, then
  // arrival — as buildBundle), stepTick(tail frame); the hs reference
  // hashes are compared on equal ticks and a difference stops the replay.
  function replayBundle(w, b) {
    if (b.mapId && w.mazeId && w.mazeId() !== b.mapId)
      return { ok: false, why: "different map (room " + b.mapId + " ≠ yours " +
                               w.mazeId() + ")" };
    try {
      w.restore(b.snap);
      const refR = new Map((b.hs || []).map(r => [r[0], r]));
      const tlR = new Map();
      for (const e of (b.tl || [])) {
        let a = tlR.get(e[1]);
        if (!a) tlR.set(e[1], (a = []));
        a.push(e);
      }
      const cmdR = new Map();
      for (const e of (b.cmds || [])) {
        let a = cmdR.get(e[0]);
        if (!a) cmdR.set(e[0], (a = []));
        a.push(e);
      }
      let steps = 0;
      for (let t = b.T0; t < b.C; t++) {
        const f = new Array(b.N).fill(0);
        for (let s = 0; s < b.N; s++) {
          const row = (b.tail || [])[s] || [];
          const v = row[t - b.T0];
          if (v) f[s] = v | 0;
        }
        const evs = tlR.size ? tlR.get(t) : null;
        cqAutoStart(w);
        if (evs) for (const e of evs) w.applySys(e[0], { k: kindOf(e[2]) });
        else for (const pr of (b.out || []))
          if (pr[1] === t) w.applySys(pr[0], { k: "out" });
        const cl = cmdR.get(t);
        if (cl) for (const e of cl.slice().sort((x, y) => x[1] - y[1]))
          w.applyCmd(e[1], e[2]);
        w.stepTick(f);
        steps++;
        if (refR.has(t) && refR.get(t)[1] !== w.wireHash())
          return { ok: false, why: "stream difference @" + t };
      }
      return { ok: true, steps: steps };
    } catch (err) {
      return { ok: false, why: err.message };
    }
  }

  return { buildBundle, createWatcher, createChainLoader, cqAutoStart,
           unpackRules, createRowFeed, splitBundle, replayBundle };
}

// The parts that need no injected core (buildBundle takes its Core as a
// parameter; replayBundle takes the caller's world). createWatcher needs
// makeCatchup(Core) or opts.world/opts.PacCore.
const PURE = makeCatchup(null);
export const { buildBundle, createChainLoader, cqAutoStart, unpackRules,
               createRowFeed, splitBundle, replayBundle } = PURE;
