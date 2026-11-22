// src/adapters/net-relay/catchup-archive.js — buildBundle's read of the
// room's archive: commands per tick, the empty windows (r.vac), the base
// tick, the live seats (a hole under a live seat = refusal) and the
// commit-front C.

// room -> the per-tick readers of the archive
export function archiveView(room) {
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
  return { cmdsAt, applyCmds, offAt, segsAt };
}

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
export function baseTickOf(room) {
  return room.base !== undefined && room.base !== null &&
    Number.isInteger(room.baseAt) && room.baseAt > 0 ? room.baseAt : 0;
}

// 1) -> {ok:true, live} or the refusal {ok:false, why}
export function liveSeats(room, N, arch, free, baseAt, segsAt) {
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
  return { ok: true, live: live };
}

// 2) -> C
export function commitFront(room, live, arch, baseAt) {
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
  return C;
}
