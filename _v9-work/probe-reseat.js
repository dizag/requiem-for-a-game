/* _v9-work/probe-reseat.js — втората половина на изискването.
   Първият probe доказа „трети влиза насред рунда". Тук се доказва, че
   СТОЛЪТ, от който някой е излязъл, пак може да се поеме: C заема 2 на 150,
   слиза на 250, D кацва на ОСВОБОДЕНОТО място на 300. Това е клона
   hadStream=true (BACK с resumeAt), който промяната с V+FORJOIN умишлено НЕ
   пипа — тук проверяваме дали наистина не е докоснат.
   Критериите са същите: общ кадър на общ тик между ВСИЧКИ реплики, които са
   живи в даден тик, без ls.desync и без заклещване. Харнесът си вдига релето
   на :8794. */
"use strict";
process.env.PAC_LOBBY = "1200";
const { WebSocket } = require("ws");
const LS = require("../net-lockstep.js");
const { createWorld } = require("../pacman-core.js");
const { startServer } = require("../net-server.js");

const PORT = 8794, TICK_CAP = 420, D = 3;
// Таваните на обхождането се вдигат само от бавните варианти
// (probe-reseat-lan.js); по подразбиране са старите числа.
const ROUND_CAP = +(process.env.PAC_ROUND_CAP || 3000);
const WALL_MS = +(process.env.PAC_WALL_MS || 70000);
const TAKE_AT = 150, LEAVE_AT = 250, RESEAT_AT = 300;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ROOM = "V9-RESEAT", SEED = 4242;
const clients = [], failures = [];
let rounds = 0;

function mkLS(p, me, N, startTick) {
  return LS.createLock({ me, N, startTick: startTick || 0,
    send: (msg) => { if (p.ws && p.ws.readyState === 1)
      p.ws.send(JSON.stringify(msg)); } });
}
function mkClient(me, tag) {
  const p = { me, tag, inbox: [], frames: new Map(), hashes: new Map(),
              snaps: new Map(), trace: [],
              paused: false, joined: false, note: "", left: false };
  clients.push(p);
  return p;
}
/* Запис на смените на състоянието жив/мъртъв по тикове. „Дупка" ли е един
   стол в даден прозорец не се вижда нито от кадрите (дупката дава 0), нито
   от крайния hash — затова се записва отделно. */
function snapTrace(p, T, w) {
  const pat = w.heroes.map((h) => (h.alive ? "1" : "0")).join("");
  const last = p.trace[p.trace.length - 1];
  if (!last || last[1] !== pat) p.trace.push([T, pat]);
}

/* СЪЩИят път като страницата (:255-290): реплей до C с кръстоска срещу hs,
   после LS с startTick=C, после resumeAt(C) изтласква первия batch. */
function buildFromBundle(p, m) {
  if (m.refused) { p.note = "ОТКАЗ: " + m.refused; return false; }
  const w = createWorld({ seed: m.seed >>> 0, nHeroes: m.N });
  if (w.state !== "play") w.start();
  w.restore(m.snap);
  // Кръстосана проверка с ЕТАЛОНА от бандъла (страницата я прави :270-275):
  // превръща „мълчалив различен свят" в конкретен тик. Без нея реплей-ът може
  // да е сгрешил на 3-тия тик, а ние да го разберем чак от крайния hash.
  const refR = new Map((m.hs || []).map((r) => [r[0], r]));
  // СЪЩИят път като страницата: времева линия на сцената (m.tl) ПЪРВО, a
  // тя е вярна само ако я приложим — старият out убива, но не възкресява.
  const tlR = new Map();
  for (const e of (m.tl || [])) {
    let a = tlR.get(e[1]);
    if (!a) tlR.set(e[1], (a = []));
    a.push(e);
  }
  for (let t = m.T0; t < m.C; t++) {
    const f = new Array(m.N).fill(0);
    for (let s = 0; s < m.N; s++) {
      const row = (m.tail || [])[s] || [];
      const v = row[t - m.T0];
      if (v) f[s] = v | 0;
    }
    // ПЪРВИЯТ цикъл е реплеят: там НЯМА изключение за собствената седалка —
    // нито го прави страницата (:266-268), нито еталонът в net-catchup
    // (:172-177, той убива и при from=0). Изключението е само по-долу, при
    // ls.out/retiring (:280-284). Прехвърлено на грешното място = фалшив
    // разсинхрон в реплея (хвана го hs-кръстоската).
    // PAC_NOKILL=1 е диагностика, не продукт: тя отделя „архивът носеше
    // грешни входове" от „еднакви входове, но различно третиране на out".
    if (!process.env.PAC_NOKILL) {
      const evs = tlR.size ? tlR.get(t) : null;
      if (evs) for (const e of evs) { const hh = w.heroes[e[0]];
        if (hh) { hh.alive = (e[2] === 1 || e[2] === "in" || e[2] === "back"); hh.moving = false; } }
      else for (const pr of (m.out || []))
        if (pr[1] === t) { const hh = w.heroes[pr[0]];
          if (hh) { hh.alive = false; hh.moving = false; } }
    }
    w.stepTick(f);
    // Кадърът се записва и тук: само така сравнението долу хваща и реплея.
    // Без него „0 разминавания" значи само, че ЖИВИТЕ тикове съвпадат, а
    // реплей-ът минава неоткрит (точно тук се криеше разликата).
    p.frames.set(t, f.join(","));
    const hh = w.tickHash();
    p.snaps.set(t, w.snapshot());
    // Хешът се записва и по време на РЕПЛЕЯ, не само на живо: после се
    // сравнява с живия запис на ветераните на СЪЩИТЕ тикове. Досегашната
    // кръстоска беше само срещу еталона от бандъла — тоест тя доказваше,
    // че реплеят си е вярен сам на себе си, НЕ че светът на късия е светът
    // на стаята.
    p.hashes.set(t, hh);
    if (refR.has(t) && refR.get(t)[1] !== hh) {
      p.note = "РЕПЛЕЙ-Т: разлика в потока @" + t + " (наш " +
        hh + " срещу " + refR.get(t)[1] + ")";
      return false;
    }
  }
  p.w = w;
  p.ls = mkLS(p, m.seat, m.N, m.C);
  p.me = m.seat;
  for (const pr of (m.out || [])) {
    if (pr[0] === m.seat) continue;
    p.ls.out.set(pr[0], pr[1]);
    p.ls.retiring.set(pr[0], pr[1]);
  }
  const R = (m.resumeAt != null) ? m.resumeAt : m.C;
  if (R > m.C) p.ls.reviveAt.set(m.seat, R);
  else if (m.backPending) p.ls.reviveAt.set(m.seat, Infinity); // като страницата
  p.ls.resumeAt(m.C);
  for (let t = m.C; t < m.C + D; t++) p.ls.commitOwn(t, 0);
  p.joined = true;
  p.bunt = { C: m.C, T0: m.T0, out: m.out || [], tl: m.tl || [],
             resumeAt: m.resumeAt,
             tailLen: ((m.tail || [])[m.seat] || []).length };
  return true;
}

async function main() {
  const srv = await startServer(PORT);
  await sleep(300);
  const tl = [];
  const irnd = prng(SEED * 31 + 3);
  for (let t = 0; t < TICK_CAP + 8; t++) {
    const row = [];
    for (let p = 0; p < 4; p++) { const r = irnd();
      row.push(r < 0.1 ? 1 : r < 0.2 ? 2 : r < 0.21 ? 3 : 0); }
    tl.push(row);
  }

  for (const me of [0, 1]) {
    const p = mkClient(me, "P" + me);
    p.ws = new WebSocket("ws://127.0.0.1:" + PORT + "/room");
    p.ws.on("error", (e) => console.error("sock: " + e.message));
    p.ws.on("message", (b) => {
      const m = JSON.parse(b.toString());
      if (m.t === "welcome" && !p.joined) {
        p.w = createWorld({ seed: m.seed, nHeroes: m.N });
        if (p.w.state !== "play") p.w.start();
        p.ls = mkLS(p, m.role, m.N);
        for (let t = 0; t < D; t++) p.ls.commitOwn(t, tl[t] ? tl[t][me] : 0);
        p.ls.preload();
        p.joined = true;
      } else p.inbox.push(m);
    });
    await new Promise((r) => p.ws.on("open", r));
    p.ws.send(JSON.stringify({ t: "create", room: ROOM, seed: SEED, N: 4 }));
    await sleep(150);
  }
  await sleep(300);
  clients[0].ws.send(JSON.stringify({ t: "start" }));
  await sleep(1900);
  for (const p of clients) while (p.inbox.length) p.ls.onMsg(p.inbox.shift());

  // ------------ двама късни: на 150 и на 300 (вторият — след изход) ------------
  function lateJoiner(tag) {
    const q = mkClient(-1, tag);
    q.ws = new WebSocket("ws://127.0.0.1:" + PORT + "/room");
    q.ws.on("error", (e) => console.error("sock: " + e.message));
    q.ws.on("message", (b) => {
      const m = JSON.parse(b.toString());
      if (m.t === "C" && !q.joined) { q.ok = buildFromBundle(q, m); q.done = true; }
      else q.inbox.push(m);
    });
    return q;
  }
  const c1 = lateJoiner("Pкъс1");
  const c2 = lateJoiner("Pкъс2");
  await new Promise((r) => c1.ws.on("open", r));
  await new Promise((r) => c2.ws.on("open", r));

  // Подразбиране: фиксирана пауза след join (старото поведение). При
  // PAC_JOIN_POLL=1 поемателят стъпва ВЕДНАГА щом бандълът кацне, както
  // страницата — тогава BACK-ът още пътува и прозорецът „възкресение
  // предстои" наистина се играе (probe-reseat-lan.js).
  const waitJoin = async (q, ms) => {
    if (!process.env.PAC_JOIN_POLL) return sleep(ms);
    const t0 = Date.now();
    while (!q.done && Date.now() - t0 < ms * 4) await sleep(2);
  };
  let wall = Date.now(), stagn = 0;
  while (rounds++ < ROUND_CAP) {
    if (Date.now() - wall > WALL_MS) { failures.push("wallcap " + WALL_MS / 1000 + " s"); break; }
    if (!c1.done && clients[0].w.tick >= TAKE_AT) {
      c1.ws.send(JSON.stringify({ t: "join", room: ROOM, nick: "C" }));
      await waitJoin(c1, 800);
      if (!c1.joined) { failures.push("C не получи седалка: " + (c1.note || "мълчание")); break; }
      console.log("C кацна на седалка " + c1.me + " (реплей до тик " +
        c1.bunt.C + ", общ тик на възкресение: " + (c1.bunt.resumeAt ?? "няма") + ")");
    }
    if (c1.joined && !c1.left && c1.w.tick >= LEAVE_AT) {
      c1.left = true; c1.paused = true;
      c1.ws.send(JSON.stringify({ t: "leave" }));
      await sleep(700);
      console.log("C слезе на тик " + LEAVE_AT + " — гледаме дали D може да поеме мястото");
    }
    if (c1.left && !c2.done && clients[0].w.tick >= RESEAT_AT) {
      c2.ws.send(JSON.stringify({ t: "join", room: ROOM, nick: "D" }));
      await waitJoin(c2, 900);
      if (!c2.joined) {
        failures.push("D не можа да поеме ОСВОБОДЕНАТА седалка: " +
          (c2.note || ("мълчание; видях " + JSON.stringify((c2.inbox || [])
            .map((m) => m.t)))));
        break;
      }
      console.log("D поема седалка " + c2.me + " от тик " + c2.bunt.C +
        " (потокът на мястото: " + c2.bunt.tailLen + " кода, " +
        "изгледи: " + JSON.stringify(c2.bunt.out) +
        ", възкресение на " + (c2.bunt.resumeAt ?? "?") + ")");
    }

    // Край на сценария ≠ заклещване: ако никой светъл няма що да стъпва
    // (стигнал е тавана или е спрян), обхождането приключва ЧИСТО.
    const live = clients.filter((p) => p.joined && !p.paused && p.ls &&
      p.w.state === "play" && p.w.tick < TICK_CAP);
    if (!live.length) break;

    let progressed = false;
    for (let k = 0; k < clients.length; k++) {
      const p = clients[(rounds + k) % clients.length];
      if (!p.joined || p.paused || !p.ls || p.w.state !== "play") continue;
      let steps = 0;
      while (!p.paused && p.w.state === "play" && steps < 8) {
        while (p.inbox.length) p.ls.onMsg(p.inbox.shift());
        const T = p.w.tick;
        if (T >= TICK_CAP) { p.paused = true; break; }
        if (p.ls.desync) { failures.push(p.tag + " DESYNC @" + T + ": " +
          p.ls.desync); p.paused = true; break; }
        if (p.ls.status(T) !== "ok") break;
        const f = p.ls.frame(T);
        p.ls.commitOwn(T + D, tl[T + D] ? tl[T + D][p.me] : 0);
        if (p.ls.retiring)
          for (const [seat, tk] of p.ls.retiring)
            if (tk === T) { const hh = p.w.heroes[seat];
                            if (hh) { hh.alive = false; hh.moving = false; } }
        if (p.ls.reviveAt)
          for (const [seat, tk] of p.ls.reviveAt)
            if (tk === T) { const hh = p.w.heroes[seat];
                            if (hh) { hh.alive = true; hh.moving = false; } }
        p.w.stepTick(f);
        p.frames.set(T, f.join(","));
        p.hashes.set(T, p.w.tickHash());
        p.snaps.set(T, p.w.snapshot());
        p.ls.advance();
        p.ls.batchAfterStep(T);
        steps++; progressed = true;
      }
    }
    if (progressed) { stagn = 0; await sleep(0); }
    else { stagn++; await sleep(2); }
    if (stagn > 500) {
      failures.push("заклещи (тик=" + clients.map((p) => (p.w ? p.w.tick : "-"))
        .join("/") + " · " + clients.filter((p) => p.ls)
        .map((p) => p.tag + " " + p.ls.status(p.w.tick)).join(" | ") + ")");
      break;
    }
    if (rounds % 600 === 0)
      console.error("r" + rounds + " t=" + clients.map((p) =>
        (p.w ? p.w.tick : "-") + (p.paused ? "·стоп" : "")).join("/"));
  }

  const withF = clients.filter((p) => p.frames.size);
  let mism = 0, checked = 0, firstBad = "";
  const ticks = new Set();
  for (const p of withF) for (const t of p.frames.keys()) ticks.add(t);
  for (const t of [...ticks].sort((a, b) => a - b)) {
    const have = withF.filter((p) => p.frames.has(t));
    if (have.length < 2) continue;
    checked++;
    const ref = have[0].frames.get(t);
    if (have.slice(1).some((p) => p.frames.get(t) !== ref)) {
      mism++;
      if (!firstBad) firstBad = "тик " + t + ": " + have.map((q) =>
        q.tag + "=" + q.frames.get(t)).join(" ≠ ");
    }
  }
  console.log("\nприложени кадри: " + checked + " общи тика, разминавания: " +
    mism + (firstBad ? " (първо: " + firstBad + ")" : ""));
  // -------- ПЪРВАТА разлика в СЪСТОЯНИЕТО, не само във входовете --------
  // Еднаквите кадри доказват само, че входите съвпадат. Тук всеки свят се
  // сравнява с P0 на общите им тикове: P0 е авторитетът, защото е играл от
  // тик 0, а късните носят реплей от архива и после continuation-а му.
  const auth = clients.find((c) => c.tag === "P0") || withF[0];
  let hBad = 0, hChecked = 0, firstH = "";
  for (const p of withF) {
    if (p === auth) continue;
    for (const t of [...auth.hashes.keys()].filter((t) => p.hashes.has(t))
                    .sort((a, b) => a - b)) {
      hChecked++;
      if (auth.hashes.get(t) !== p.hashes.get(t)) {
        hBad++;
        if (!firstH) {
          // КЪДЕ точно: snapshot-ите от същия тик са записани, значи думата
          // по дума се вижда коя entity се различава.
          const A = (auth.snaps.get(t) || "").split("|");
          const B = (p.snaps.get(t) || "").split("|");
          const dd = [];
          for (let i = 0; i < Math.max(A.length, B.length) && dd.length < 6; i++)
            if (A[i] !== B[i]) dd.push("#" + i + " " + (A[i] || "няма") +
                                        " != " + (B[i] || "няма"));
          firstH = p.tag + " @тик " + t + ": " +
            (dd.length ? dd.join(" . ") : "само dots") +
            " [кадри " + (auth.frames.get(t) || "?") + " vs " +
            (p.frames.get(t) || "?") + "]";
        }
      }
    }
  }
  console.log("хеш по тикове спрямо P0: " + hChecked + " сравени, " + hBad +
    " различни" + (firstH ? " (първа: " + firstH + ")" : ""));
  // Реплики, които НЕ довършиха реплея (кръстоската с еталона прекъсва преди
  // p.w), не участват в крайните редове: иначе гарелът умира с TypeError
  // точно когато е открил дефекта, вместо да обяви имената им.
  const fin = withF.filter((p) => p.w);
  const unfin = withF.filter((p) => !p.w);
  if (unfin.length) console.log("не довършиха реплея: " + unfin.map((p) =>
    p.tag + " (" + (p.note || "без бележка") + ")").join(", "));
  console.log("крайни hash-ове: " + fin.map((p) => p.tag + "=" +
    p.w.tickHash() + "@" + p.w.tick).join(" "));
  console.log("герои: " + fin.map((p) => p.tag + "=" + p.w.heroes.map((h) =>
    (h.alive ? "ЖИВ" : "мъртв") + (h.moving ? "+движи" : "")).join(" ")).join("\n"));
  // -------- АТРИБУЦИЯ на разлика при ЕДНАКВИ входове -----------------
  // Един и същ приложен кадър + различен hash означава разлика в СЪСТОЯНИЕТО,
  // не във входовете. И не е наредба на хеша: serialize/restore носят реда на
  // вмъкване на dots и RNG-позицията (pacman-core.js:803-841), значи един
  // наистина еднакв свят дава И един и същ hash. snapshot() е четим — diff-ът
  // token по token сочи КОЯ entity се разминава.
  const maxT = Math.max(...fin.map((p) => p.w.tick));
  const atEnd = fin.filter((p) => p.w.tick === maxT);
  if (atEnd.length >= 2 && new Set(atEnd.map((p) => p.w.tickHash())).size > 1) {
    console.log("\nхеш-разлика на тик " + maxT + ":");
    for (const p of atEnd.slice(1)) {
      const A = atEnd[0].w.snapshot().split("|"), B = p.w.snapshot().split("|");
      const d = [];
      for (let i = 0; i < Math.max(A.length, B.length); i++)
        if (A[i] !== B[i]) d.push((A[i] || "няма") + " != " + (B[i] || "няма"));
      const da = [...atEnd[0].w.dots], db = [...p.w.dots];
      const setEq = da.length === db.length && da.every((k) => p.w.dots.has(k));
      console.log("  " + atEnd[0].tag + " <-> " + p.tag + ": " +
        (d.length ? "разлики: " + d.slice(0, 6).join(" . ")
                  : "snapshot-ът Е ЕДНАКЪВ (разликата е само в dots)"));
      console.log("    dots " + da.length + " <-> " + db.length + " . " +
        (setEq ? (da.join() === db.join() ? "един и същ ред"
                                          : "един комплект, различен ред")
               : "РАЗЛИЧЕН комплект точки"));
    }
  }
  if (mism) failures.push(mism + " разминавания в приложените кадри");
  // „0 разминавания" е доказателство само ако сценарият СЕ Е СЛУЧИЛ: двамата
  // късни са кацнали и авторитетът е стигнал тавана. Иначе (свършени
  // обиколки при бавен линк) probe-ът би казал PASS за 70 тика без поемане.
  if (!c1.joined || !c2.joined)
    failures.push("сценарият не се случи: C " + (c1.joined ? "кацна" : "НЕ кацна") +
                  ", D " + (c2.joined ? "кацна" : "НЕ кацна"));
  if (auth && auth.w && auth.w.tick < TICK_CAP)
    failures.push("P0 спря на тик " + auth.w.tick + " < " + TICK_CAP);
  const dbg = await (await fetch("http://127.0.0.1:" + PORT + "/debug")).text();
  console.log("оглед: " + dbg.slice(0, 300));
  console.log("\n" + (failures.length ? "PROBE FAIL — " + failures.join(" · ")
    : "PROBE PASS — освободената седалка се поема отново без разминаване"));
  srv && srv.close();
  process.exit(failures.length ? 1 : 0);
}

main().catch((e) => { console.log("PROBE FAIL (изключение): " + (e && e.stack || e));
  process.exit(2); });