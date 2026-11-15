// src/adapters/net-relay/lockstep.js — ESM port of net-lockstep.js (B0 T12).
// Same logic and constants as the UMD original, which stays the reference
// for the old page and the relay. Only the module wrapper changed.
// Lockstep-клиент v2.
// Модел (ГАТЕЛ 3/4): асинхронни sender-driven сесии, input-delay D=3 тика,
// строг lockstep — тик се-exec-ва САМО с всички входове.
// v2 (Фаза 2.4): сталът вече НЕ убива играта.
//   'wait:p'   < pauseMs (300 ms)  = нормален лаг, стъпката просто чака
//   'stall:p'  > pauseMs           = ОБЩА ПАУЗА, възстановима: поисканият
//                                    код идва по NACK и играта продължава
//   'dead:p'   > deadMs (10 s)     = прекъсване, повече няма как да се поднови
// Нищо НЕ се измисля: отговор на NACK идва само от собствения запис на
// източника (own или hist). Няма запис = кодът е 0 (няма натискане), също
// от hist/own, не от предположение.
export const D = 3;                       // input delay в тикове (= 150 ms буфер)
export const HOLD_MS = 60000;             // макс. време, през което противникът
                                   // може да държи общата пауза (keepalive)

// createLock({ me, N, send(msg), now?, pauseMs?, deadMs?, W? })
// send() е единственият изходен път; тестът забавя/къса там, браузърът не.
export function createLock(opts) {
  const now = opts.now || (() => Date.now());
  const send = opts.send;
  // B = redundancy опашка (в тикове). Всеки batch носи [T-B+1 .. T+D]:
  // освен D-те бъдещи тика той ПОВТАРЕ и B вече финални тика. Причина: с
  // само-бъдещ прозорец един загубен batch оставя празнина, която никой
  // следващ batch не покрива (прозорецът плъзва напред заедно с execTick).
  // Доказано в браузъра: 4-секундна дупка = доживотен пълзещ режим по 1
  // тик на 1.5 s. С опашка от 8 дупката се заздравява от следващия batch.
  // Назад са само ВЕЧЕ ФИНАЛНИ кодове, затова няма опасност от по-късна
  // корекция (напред би било нагаждане = мълчалив разсинхрон).
  const B = opts.B == null ? 8 : opts.B;
  const ls = {
    me: opts.me, N: opts.N, D: D, B: B,
    pauseMs: opts.pauseMs == null ? 300 : opts.pauseMs,
    deadMs: opts.deadMs == null ? 10000 : opts.deadMs,
    boxes: new Map(),                  // "tick,src" -> получен код
    upTo: new Array(opts.N).fill(-1),  // макс. тик, покрит от batch на противника
    own: new Map(),                    // tick -> MY commitнат код
    hist: new Map(),                   // tick -> frame (за отговор на NACK)
    sentThrough: -1,
    execTick: opts.startTick || 0,
    waitTick: -1, waitSince: 0, nackAt: 0,
    paused: false, dead: false, reason: "", held: false,
    peerPause: new Array(opts.N).fill(0),  // p -> краен срок на неговата пауза
    answered: new Map(),              // NACK key -> кога отговорих (анти-спам, НЕ отказ)
    hIn: new Map(),                    // tick -> вражески tickHash (5-та)
    desync: false,
  };

  // commit на MY вход за бъдещ tick; по-късен от прозореца = отхвърлен
  ls.commitOwn = function (tick, code) {
    if (tick < ls.execTick) return false;
    if (tick >= ls.cutAt) return false;    // net §6.7: cut — my seat is a hole
    const rv = ls.reviveAt.get(ls.me);   // дупка до възкресението = 0
    if (rv !== undefined && tick < rv) code = 0;
    ls.own.set(tick, code);
    if (tick <= ls.sentThrough)    // batch-ът, който го покриваше, е минал
      send({ t: "F", tick: tick, code: code, src: ls.me });
    return true;
  };
  // човешки натискане сега → влиза в сила след D тика (input delay)
  ls.press = function (code) { return ls.commitOwn(ls.execTick + D, code); };

  // Фаза 2.5b: свободни места. MAPATА НЕ спира, когато някой изчезне.
  // Правилото е обявено ОТ РЕЛЕТО с ТИК, не с час. Стара грешка №1:
  // самото правило без данни create мълчаливо разминавание, ако тикът
  // е под изоставането на някой клиент. Стара грешка №2: тик PRE-
  // изпратен напред (maxT+25) = дупка, в която всички чакат мъртвия
  // и умират при таймаута. Лечится с ПОТОК: заедно с правилото идват
  // ЗАПИСАНИТЕ входове на мъртвия до края на покритието C; от C+1
  // нататък входове никогда не е имало, там нулата е обявеното правило,
  // а не нагодена стойност. Обявеният тик е винаги >= execTick на
  // всеки (без данни никой не е можел да изпълни тик) — отминаване не
  // трябва; ако се случи, алармата мълчи, а вика.
  ls.out = new Map();                        // seat -> tick "от което"
  ls.retiring = new Map();                   // seat -> тик, на който
                                             // героят слиза от сцената
  ls.outTo = new Map();                    // seat -> краен тик на дупката
  ls.reviveAt = new Map();                 // seat -> тик на възкресение
  // net §6.7: the kinds of the seat events. retKind/revKind: the kind of
  // the retiring/reviveAt event (out|away, in|back); extra: an out inside
  // a hole that is already open (away -> out at AWAY_MS), tick ->
  // [[seat, kind]]; cutAt: the relay cut my seat from this tick.
  ls.retKind = new Map();
  ls.revKind = new Map();
  ls.extra = new Map();
  ls.cutAt = Infinity;
  ls.outAt = function (p, T) {
    const from = ls.out.get(p);
    if (from === undefined) return false;
    const to = ls.outTo.get(p);
    if (to !== undefined && T >= to) return false;
    return T >= from;
  };
  ls.vacant = function (p, from, codes, kind) {
    if (p === ls.me) return;
    if (kind === "out" && ls.out.has(p) && !ls.outTo.has(p)) {
      // the hole is open: the seat only changes its kind (away -> out)
      if (from < ls.execTick) {
        ls.desync = "vacant-out:" + p + "@tick" + from + " (вече-извършен " + ls.execTick + ")";
        return;
      }
      let a = ls.extra.get(from);
      if (!a) ls.extra.set(from, (a = []));
      a.push([p, "out"]);
      return;
    }
    if (from < ls.execTick) {               // долу от execTick = вече-
      ls.desync = "vacant:" + p + "@tick" + from + " (вече-извършен " + ls.execTick + ")";
      return;                                // изпълнен тик — протоколен
    }                                        // проблем, не се кърпи
    if (codes && codes.length) {
      const start = from - codes.length;     // кодовете са [start..from-1]
      for (let i = 0; i < codes.length; i++) {
        const t = start + i;
        if (t < ls.execTick) {
          // изпълнен тик: сравняваме с hist (128 тика назад). Разлика =
          // източникът е лънал за вече-изигран тик = истински desync.
          // ИЗКЛЮЧЕНИЕ — инертният прозорец (доказано 2026-11-07 с
          // PAC_HOLDI: 0 разлики в tickHash, алармата спира стаята). В
          // обявения И ВЕЧЕ ЗАТВОРЕН вакантен прозорец [vacFrom..vacTo)
          // героят не е на сцената и кодът му не мърда нищо: стаята е
          // изпълнила тика с нулата по правило. Разлика само там значи
          // закъсняла доставка в мъртъв слот при ЕДИН И СЪЩ свят, а не
          // разцепен свят — такава аларма само убива стаята. Без обявен
          // прозорец или извън него сравнението си стои: там живият герой
          // УСЕЩА кода и различието е истински desync.
          const vacTo = ls.outTo.get(p);
          const vacFrom = ls.out.get(p);
          if (vacTo !== undefined && vacFrom !== undefined &&
              t >= vacFrom && t < vacTo) continue;
          const had = ls.hist.get(t);
          if (had && had[p] !== codes[i])
            ls.desync = "vacant-replay:" + p + "@tick" + t;
          continue;
        }
        ls.boxes.set(t + "," + p, codes[i]);
      }
    }
    ls.out.set(p, from);
    ls.outTo.delete(p);        // BACK-краят отпада: дупката се подновява
    ls.reviveAt.delete(p);     // героят си отива заедно с revive-а
    ls.retiring.set(p, from);
    ls.retKind.set(p, kind || "out");
  };

  // 'ok' | 'wait:p' | 'stall:p' | 'dead:p'
  ls.status = function (T) {
    if (ls.dead) return "dead:" + ls.reason;
    const miss = [];
    for (let p = 0; p < ls.N; p++) {
      if (p === ls.me) continue;
      if (ls.outAt(p, T)) continue;          // мястото е свободно = 0
      if (!ls.boxes.has(T + "," + p)) miss.push(p);
    }
    if (miss.length === 0) {                    // input-ите дойдоха => НАТАТЪК
      ls.waitTick = -1; ls.paused = false; ls.held = false;
      return "ok";
    }
    // НОВ тик на изчакване = НОВА дупка → нулираме таймера, за да може
    // първият NACK да тръгне веднага (иначе плащаме и изчакването от
    // предишната пауза, която няма общо с тази).
    if (ls.waitTick !== T) { ls.waitTick = T; ls.waitSince = now(); ls.nackAt = 0; }
    const waited = now() - ls.waitSince;
    // противникът обяви пауза и я поддържа с keepalive → чакаме, не умираме
    let held = false;
    for (const p of miss) if (ls.peerPause[p] > now()) held = true;
    ls.held = held; ls.paused = true;
    if (!held) {
      if (waited > ls.deadMs) {
        ls.dead = true;
        ls.reason = "няма вход " + Math.round(waited / 100) / 10 + "s";
        return "dead:" + ls.reason;
      }
    } else if (waited > HOLD_MS) {
      ls.dead = true; ls.reason = "паузата отиде на 60s";
      return "dead:" + ls.reason;
    }
    // дупка = batch-ите, които покриваха T, са минали и няма да дойдат.
    // Тогава (или след паузата) поискаме кода — при жив канал се заздравява.
    let hole = false;
    for (const p of miss) if (ls.upTo[p] >= T + D) hole = true;
    if (!held && (hole || waited > ls.pauseMs) &&
        now() - ls.nackAt > 250) {
      ls.nackAt = now();
      send({ t: "N", tick: T, need: miss.map(p => [p, T]), src: ls.me });
    }
    return (waited > ls.pauseMs || hole ? "stall:" : "wait:") + miss.join(",");
  };

  ls.frame = function (T) {
    const f = new Array(ls.N).fill(0);
    // Поемател преди общото възкресение: мястото му още е дупка за
    // всички останали, а там кодът е 0 по правило (релето нулира и
    // препратеното, net-server.js zeroInHole). Собственият кадър следва
    // същото правило, иначе само поемателят прилага кода си.
    const rv = ls.reviveAt.get(ls.me);
    f[ls.me] = ((rv !== undefined && T < rv) || T >= ls.cutAt) ? 0 : (ls.own.get(T) || 0);
    ls.own.delete(T);
    for (let p = 0; p < ls.N; p++) {
      if (p === ls.me) continue;
      const k = T + "," + p;
      // За свободното място кодът Е 0 по правило, не по догадка.
      f[p] = ls.boxes.get(k) || 0;
      ls.boxes.delete(k);
    }
    ls.hist.set(T, f);                        // закъснелите NACK-и отговарят
    if (ls.hist.size > 128) ls.hist.delete(T - 128);
    return f;
  };

  // "броене" преди старт: первите D входа + batch [0..D-1]
  ls.preload = function (from) {
    const s = from || 0;
    const codes = [];
    for (let t = s; t < s + D; t++) codes.push(ls.own.get(t) || 0);
    send({ t: "I", tick: s, codes: codes, src: ls.me });
    ls.sentThrough = s + D - 1;
  };
  /* P2 resume: влизане ОТ СРЕДАТА на потока (страницата вика след
     restore+replay до C). Нулите в own са ЗАПИСАНИ „нищо не е натиснато",
     не са fabrication: при resume играчът наистина още не натиска, а
     записаната нула се отговаря по NACK (finalCode) — другите не умират,
     чакайки го. Първият batch тръга веднага, за да не чака edge-а. */
  ls.resumeAt = function (J) {
    ls.execTick = J;
    for (let t = J; t < J + D; t++) ls.own.set(t, 0);
    ls.preload(J);
  };
  // Моят ФИНАЛЕН код за tick. Натискането се комитва на execTick+D, значи
  // веднаж след стъпка X кодовете за X+1..X+D са РЕШЕНИ (по-късно
  // натискане засяга само X+1+D). Записваме ги изрично, включително нулите:
  // незаписаният код „няма натискане" не може да се върне по NACK, а това
  // е масовият случай — двамата играча, които нищо не натискат, стояха
  // заключени до 10 s (доказано в два истински браузъра).
  const fin = new Map();
  function finalCode(t) {
    if (fin.has(t)) return { ok: true, code: fin.get(t) };
    if (ls.own.has(t)) return { ok: true, code: ls.own.get(t) };
    const f = ls.hist.get(t);
    if (f) return { ok: true, code: f[ls.me] };
    return { ok: false };
  }
  // стъпих T → batch [T-B+1 .. T+D]: опашка от финални + D бъдещи.
  // умишлено режем непознатото начало, за да е codes[i] == tick start+i.
  ls.batchAfterStep = function (T) {
    // Този миг е точният: кодовете за T+1..T+D току-що станаха окончателни.
    for (let t = T + 1; t <= T + D; t++) fin.set(t, ls.own.get(t) || 0);
    if (fin.size > 2000) {
      for (const k of fin.keys()) { if (k < T - 64) fin.delete(k); else break; }
    }
    let start = T - B + 1;
    while (start <= T && !finalCode(start).ok) start++;
    const codes = [];
    for (let t = start; t <= T + D; t++) {
      codes.push(t <= T ? finalCode(t).code : (ls.own.get(t) || 0));
    }
    send({ t: "I", tick: start, codes: codes, src: ls.me });
    ls.sentThrough = T + D;
  };

  // моят код за tick, само от СОТВЕТНИЯ източник (без нагаждане)
  function myCode(tick) {
    if (ls.own.has(tick)) return { ok: true, code: ls.own.get(tick) };
    const f = ls.hist.get(tick);
    if (f) return { ok: true, code: f[ls.me] };
    return { ok: false };
  }

  ls.onMsg = function (m) {
    if (m.src === ls.me) return;
    if (m.t === "I") {
      // batch-ът носи и ОПАШКА от минали тикове — те вече са exec-нати,
      // затова се пропускат (това е преизпълнение, не липса).
      let end = m.tick - 1;
      for (let i = 0; i < m.codes.length; i++) {
        const t = m.tick + i;
        if (t < ls.execTick) continue;
        ls.boxes.set(t + "," + m.src, m.codes[i]);
        end = t;
      }
      if (end > ls.upTo[m.src]) ls.upTo[m.src] = end;
    } else if (m.t === "F") {
      if (m.tick >= ls.execTick) ls.boxes.set(m.tick + "," + m.src, m.code);
    } else if (m.t === "N") {
      // противникът иска мои кодове → отговор с РАНЖ [tick..tick+D], не по
      // един тик, и само от финални code-ове (няма измисляне на 0).
      for (const [p, tick] of (m.need || [])) {
        if (p !== ls.me) continue;
        const key = tick + "," + m.src;
        // Анти-спам, НЕ доживотен отказ: ако отговорът е загубен в същата
        // дупка, следващият NACK трябва отново да получи отговор. Иначе
        // двамата се заключват и умират на 10 s (доказано в браузъра).
        // 200 ms е под интервала на запитване (250 ms), та при жив канал
        // нито един NACK да не бъде отбит.
        const lastAns = ls.answered.get(key);
        if (lastAns !== undefined && now() - lastAns < 200) continue;
        const codes = [];
        for (let t = tick; t <= tick + D; t++) {
          const c = finalCode(t);
          if (!c.ok) break;
          codes.push(c.code);
        }
        if (codes.length === 0) continue;     // нямам ги → не измислям
        ls.answered.set(key, now());
        if (ls.answered.size > 2000) ls.answered.clear();
        send({ t: "I", tick: tick, codes: codes, src: ls.me });
      }
    } else if (m.t === "p") {
      // пауза-сигнал: държи общата пауза жива, докато се подновява
      ls.peerPause[m.src] = m.on ? now() + 4000 : 0;
    } else if (m.t === "H") {
      ls.hIn.set(m.tick + "," + m.src, m.h);   // проверката е отстрани
    }
  };

  // обявяване на свободно място от релето (или от собствения клиент)
  // m = {t:"V", seat, from, codes?} — codes е потокът на мъртвия;
  // без него правилото е сляпо (старото V без поток замразяваше света)
  if (true) {
    const on0 = ls.onMsg;
    ls.onMsg = function (m) {
      if (m && m.t === "V") { ls.vacant(m.seat, m.from | 0, m.codes, m.kind); return; }
      // net §6.7: the relay cut my seat (LAG_CUT): from `from` my codes
      // are 0 for everyone; the adapter runs BACK on the same socket
      if (m && m.t === "cut") {
        const f = m.from | 0;
        if (f < ls.cutAt) ls.cutAt = f;
        return;
      }
      if (m && m.t === "BACK" && m.seat != null) {
        // дупката е с краен тик: от `from` нататък седалката ПAKI е
        // жив вход (изчакване по edge-a, не нула). Няма кърпа на
        // финализирани тикове — миналото си остава нули по правило.
        const back = m.from | 0;
        if (m.seat === ls.me) {
          // НОВ поемател: неговата сидалка никога не е била дупка ЗА
          // НЕГО (тя е в replay-а), затова ls.out я няма. BACK-ът е
          // единственият ѝ сигнал за възкресение — на СЕЩНИЯ общ тик
          // като при другите. Часовник на влизането нямаме открай време.
          if (back > ls.execTick) {
            ls.reviveAt.set(m.seat, back);
            ls.revKind.set(m.seat, m.kind || "in");
          } else ls.desync = "BACK@me@тик" + ls.execTick;
          return;
        }
        if (ls.out.has(m.seat)) {
          if (back > ls.execTick) {
            ls.outTo.set(m.seat, back);
            ls.reviveAt.set(m.seat, back);
            ls.revKind.set(m.seat, m.kind || "in");
          } else {
            ls.desync = "BACK@тик" + ls.execTick +
                        " — дупката вече се играе като нули";
          }
        }
        return;
      }
      on0(m);
    };
  }

  ls.advance = function () { ls.execTick++; };
  return ls;
}
