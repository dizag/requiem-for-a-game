// src/adapters/net-relay/catchup-stage.js — buildBundle's scene timeline:
// the out windows and the in/out/away/back events per tick (step 3), and
// the readers built on them (the rule-0 zero, applyStage, the wire line tl).

// 3) -> {out, stage}
export function stageLine(room, N, free, arch) {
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
  //    старата проба probe-scope.js — 178 от 420 тика с различен модел).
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
  return { out: out, stage: stage };
}

// -> {openAt, zeroAt, applyStage, tl} for the replays from T0
export function stageTools(out, stage, T0) {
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
  return { openAt, zeroAt, applyStage, tl };
}
