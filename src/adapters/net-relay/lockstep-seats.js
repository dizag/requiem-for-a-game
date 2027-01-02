// src/adapters/net-relay/lockstep-seats.js — the free seats of the lock
// (Фаза 2.5b, net §6.7): the hole maps (out / outTo / retiring / reviveAt,
// their kinds, extra, cutAt), outAt and vacant, plus the relay's seat
// messages (V / cut / BACK) wrapped around ls.onMsg. Installed on the lock
// object ls by createLock (lockstep.js).

/** the hole maps, outAt and vacant on ls (createLock calls it after press) */
export function installSeats(ls) {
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
  // the relay repeats the free seats of a seat bundle as V right after it;
  // the page may have played the bundle's first ticks by then. A V inside a
  // hole that is already open, without codes, tells nothing new (the row
  // feed of the watchers has the same rule: catchup-rowfeed.js).
  const toldAlready = (p, from, codes) =>
    ls.out.has(p) && !ls.outTo.has(p) && ls.out.get(p) <= from && !(codes && codes.length);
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
    if (toldAlready(p, from, codes)) return;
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
}

/** the V / cut / BACK messages in front of ls.onMsg (after installStream) */
export function installSeatMsgs(ls) {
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
}
