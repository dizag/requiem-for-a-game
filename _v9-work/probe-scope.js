/* _v9-work/probe-scope.js — гейт за ЦЯЛОТО напускане, не само за последното.
   От probe-reseat остана висящо: един и същ приложен кадър + различен hash
   още от тик 0. Хипотезата е, че бандълът на поемателя на стол обявява само
   ПОСЛЕДНОТО напускане (255), а столът е бил вакантен и от 0 до 152. Ако е
   вярно, поемателят репликира свят, в който героят на мястото ходи от тик 0,
   докато стаята го е държала мъртъв — и никоя от досегашните проверки не
   го вижда: кадрите съвпадат (дупката дава 0), a hs-кръстоската е срещу
   ЕТАЛОН, построен от същото объявление.
   Затова тук се сравнява ТОЧНОТО sesuatu по тикове: моделът жив/мъртъв на
   всеки герой, записан стъпка по стъпка (и в реплея, и на живо).
   Харнесът си вдига релето на :8793. */
"use strict";
process.env.PAC_LOBBY = "1200";
const { WebSocket } = require("ws");
const LS = require("../net-lockstep.js");
const { createWorld } = require("../pacman-core.js");
const { startServer } = require("../net-server.js");

const PORT = 8793, TICK_CAP = 420, ROUND_CAP = 3000, D = 3;
const TAKE_AT = 150, LEAVE_AT = 250, RESEAT_AT = 300;
/* PAC_HOLD=N (с PAC_HOLD_FROM, по подразбиране 153): входните съобщения на П1
   се задържат, докато П1 е в прозорец [FROM, FROM+N), и се пускат чак след
   него. Това е ИСТИНСКИЯт начин да се възпроизведе разминаването: при стриктен
   lockstep никой не може да избяга напред с повече от D тика (опитах стъпкова
   cap — целият свят умира на тик 3 и на двете дървета, т.е. фалшив червен), а
   задръстено доставяне на код е точно това, което се случва на бавен клиент.
   Стойност на прозореца под 25 тика пада изцяло в гратис-прозореца на
   backAt = maxT + 25, където героят е мъртъв и кодът е инертен; над 25 —
   ако световете се различат, гратисът е препълнен и дупката е истинска. */
const HOLDK = +(process.env.PAC_HOLD || 0);
const HOLD_FROM = +(process.env.PAC_HOLD_FROM || 153);
/* Пусни съобщението сега или го задържи (задържането = закъсняла мрежа).
   Държа САМО V/BACK, не всичко: при стриктен lockstep задържането на входните
   кодове просто замразява стаята на тик 156 (проверено) — това е правилно
   поведение, не дупка. V/BACK може: те казват „чакай/не чакай този стол",
   т.е. дали клиентът изобщо иска кода, преди да го има. */
function holdOrFeed(p, m) {
  if (!HOLDK || p.tag !== "P1") return false;
  /* PAC_HOLDI=1: държи и входните кодове (I), не само обявленията. Целта е
     естественото трептене: то падна при 3-тиков разрез, а не при късен V. */
  const wantV = (m.t === "V" || m.t === "BACK");
  const wantI = (process.env.PAC_HOLDI && m.t === "I");
  if (!wantV && !wantI) return false;
  const T = p.w ? p.w.tick : 0;
  if (T < HOLD_FROM || T >= HOLD_FROM + HOLDK) return false;
  if (p.holdOff == null) p.holdOff = rounds + 80;  // изход по рундове: без него
  p.holdq.push(m);                                 // замръзналият свят не
  return true;                                     // отваря прозореца никога
}
function flushHold(p) {
  if (!p.holdq || !p.holdq.length) return;
  const T = p.w ? p.w.tick : 0;
  const outOfWindow = HOLDK <= 0 || T >= HOLD_FROM + HOLDK;
  if (outOfWindow || rounds > p.holdOff) {
    while (p.holdq.length) p.inbox.push(p.holdq.shift());
    p.holdOff = null;
  }
}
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
const ROOM = "V9-SCOPE", SEED = 4242;
const clients = [], failures = [];
let rounds = 0;

/* моделът жив/мъртъв по тикове — това е количеството, което протоколът
   обявява чрез out/V; ако двете страни го разминават, светът е различен. */
function pat(w) { return w.heroes.map((h) => (h.alive ? "1" : "0")).join(""); }
function rec(p, T, w) { p.pats.set(T, pat(w)); }

function mkLS(p, me, N, startTick) {
  return LS.createLock({ me, N, startTick: startTick || 0,
    send: (msg) => { if (p.ws && p.ws.readyState === 1)
      p.ws.send(JSON.stringify(msg)); } });
}
function mkClient(me, tag) {
  const p = { me, tag, inbox: [], holdq: [], pats: new Map(), fr: new Map(),
              hsh: new Map(), paused: false,
              joined: false, note: "", left: false };
  clients.push(p);
  return p;
}

/* СЪЩИят път като страницата, но с запис на модела и на двете места. */
function buildFromBundle(p, m) {
  if (m.refused) { p.note = "ОТКАЗ: " + m.refused; return false; }
  const w = createWorld({ seed: m.seed >>> 0, nHeroes: m.N });
  if (w.state !== "play") w.start();
  w.restore(m.snap);
  p.bundle = { C: m.C, T0: m.T0, out: (m.out || []).slice(),
               tl: (m.tl || []).slice(),
               resumeAt: m.resumeAt, seat: m.seat };
  const refR = new Map((m.hs || []).map((r) => [r[0], r]));
  // СЪЩИят път като страницата: времева линия на сцената ПЪРВО, после опашка.
  // PAC_NOTL=1 е диагностика, не продукт: игнорира времеата линия и връща
  // СТАРОТО поведение (убийство само от последното напускане). Без такъв
  // превключвател един зелен изход може да значи просто „нищо не се прилага".
  const tlR = new Map();
  for (const e of (process.env.PAC_NOTL ? [] : (m.tl || []))) {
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
    const evs = tlR.size ? tlR.get(t) : null;
    if (evs) for (const e of evs) { const hh = w.heroes[e[0]];
      if (hh) { hh.alive = (e[2] === 1 || e[2] === "in" || e[2] === "back"); hh.moving = false; } }
    else for (const pr of (m.out || []))
      if (pr[1] === t) { const hh = w.heroes[pr[0]];
        if (hh) { hh.alive = false; hh.moving = false; } }
    w.stepTick(f);
    rec(p, t, w);
    p.fr.set(t, f.join(","));
    p.hsh.set(t, w.tickHash());
    if (refR.has(t) && refR.get(t)[1] !== w.tickHash()) {
      p.note = "РЕПЛЕЙ-Т: разлика срещу ЕТАЛОНА @" + t;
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
      } else if (!holdOrFeed(p, m)) p.inbox.push(m);
    });
    await new Promise((r) => p.ws.on("open", r));
    p.ws.send(JSON.stringify({ t: "create", room: ROOM, seed: SEED, N: 4 }));
    await sleep(150);
  }
  await sleep(300);
  clients[0].ws.send(JSON.stringify({ t: "start" }));
  await sleep(1900);
  for (const p of clients) while (p.inbox.length) p.ls.onMsg(p.inbox.shift());
  // какво са ЧУЛИ ветераните за вакантните места (от тик 0):
  console.log("ветерани: " + clients.map((p) => p.tag + " дупки=" +
    JSON.stringify([...p.ls.out.entries()])).join(" · "));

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

  let wall = Date.now(), stagn = 0;
  while (rounds++ < ROUND_CAP) {
    if (Date.now() - wall > 70000) { failures.push("wallcap 70 s"); break; }
    if (!c1.done && clients[0].w.tick >= TAKE_AT) {
      c1.ws.send(JSON.stringify({ t: "join", room: ROOM, nick: "C" }));
      await sleep(800);
      if (!c1.joined) { failures.push("C не получи седалка: " + (c1.note || "мълчание")); break; }
      console.log("C: " + JSON.stringify(c1.bundle));
    }
    if (c1.joined && !c1.left && c1.w.tick >= LEAVE_AT) {
      c1.left = true; c1.paused = true;
      c1.ws.send(JSON.stringify({ t: "leave" }));
      await sleep(700);
    }
    if (c1.left && !c2.done && clients[0].w.tick >= RESEAT_AT) {
      c2.ws.send(JSON.stringify({ t: "join", room: ROOM, nick: "D" }));
      await sleep(900);
      if (!c2.joined) {
        failures.push("D не можа да поеме ОСВОБОДЕНАТА седалка: " +
          (c2.note || ("мълчание; видях " + JSON.stringify((c2.inbox || [])
            .map((m) => m.t)))));
        break;
      }
      console.log("D: " + JSON.stringify(c2.bundle));
    }

    const live = clients.filter((p) => p.joined && !p.paused && p.ls &&
      p.w.state === "play" && p.w.tick < TICK_CAP);
    if (!live.length) break;

    let progressed = false;
    for (let k = 0; k < clients.length; k++) {
      const p = clients[(rounds + k) % clients.length];
      if (!p.joined || p.paused || !p.ls || p.w.state !== "play") continue;
      flushHold(p);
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
        rec(p, T, p.w);
        p.fr.set(T, f.join(","));
        p.hsh.set(T, p.w.tickHash());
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
  }

  // ---------------- превода: моделът по тикове, ред до ред ----------------
  const withP = clients.filter((p) => p.pats.size);
  const auth = clients[0];
  console.log("\nмодел P0 (P0 е авторитетът): ");
  const runsOf = (p) => {
    const out = []; let cur = null, from = 0;
    const keys = [...p.pats.keys()].sort((a, b) => a - b);
    for (const t of keys) {
      if (cur === null) { cur = p.pats.get(t); from = t; }
      else if (p.pats.get(t) !== cur) { out.push(cur + "@" + from + ".." + t);
                                        cur = p.pats.get(t); from = t; }
    }
    if (cur) out.push(cur + "@" + from + ".." + keys[keys.length - 1]);
    return out.join(" → ");
  };
  for (const p of withP) console.log("  " + p.tag + ": " + runsOf(p));
  let bad = 0, firstBad = "";
  for (const p of withP) {
    if (p === auth) continue;
    for (const t of [...auth.pats.keys()].filter((t) => p.pats.has(t))
                    .sort((a, b) => a - b)) {
      if (auth.pats.get(t) !== p.pats.get(t)) {
        bad++;
        if (!firstBad) firstBad = p.tag + " @тик " + t + ": стаята " +
          auth.pats.get(t) + " срещу " + p.pats.get(t);
      }
    }
  }
  console.log("\nразминавания в модела жив/мъртъв: " + bad +
    (firstBad ? " (първо: " + firstBad + ")" : ""));

  // Втори превода, независим: приложен ВХОДЕН КАДЪР по тикове. Моделът казва
  // дали героят е на сцената, кадрът — с какво са го карали. Разлика само в
  // модела = загубено объявление; разлика и в кадрите = грешен опашков поток.
  let fbad = 0, firstF = "";
  for (const p of withP) {
    if (p === auth) continue;
    for (const t of [...auth.fr.keys()].filter((t) => p.fr.has(t))
                    .sort((a, b) => a - b)) {
      if (auth.fr.get(t) !== p.fr.get(t)) {
        fbad++;
        if (!firstF) firstF = p.tag + " @тик " + t + ": стаята [" +
          auth.fr.get(t) + "] срещу [" + p.fr.get(t) + "]";
      }
    }
  }
  console.log("разминавания в приложения входен кадър: " + fbad +
    (firstF ? " (първо: " + firstF + ")" : ""));
  // Трети превода, решаващ: разминаването в ПРИЛОЖЕНИЯ кадър инертно ли е,
  // или реално. Входният код на МЪРТЪВ герой не мърда нищо по него — ако
  // хешовете съвпадат, светът е бил ЕДИН и същ и vacant-replay е строг
  // alarm, а не вярно сигнало. Ако се различават — светове наистина са два
  // и това е протоколен дефект, който трябва да се кърпи по главата.
  let hbad = 0, firstH = "";
  for (const p of withP) {
    if (p === auth) continue;
    for (const t of [...auth.hsh.keys()].filter((t) => p.hsh.has(t))
                    .sort((a, b) => a - b)) {
      if (auth.hsh.get(t) !== p.hsh.get(t)) {
        hbad++;
        if (!firstH) firstH = p.tag + " @тик " + t + ": " + auth.hsh.get(t) +
          " срещу " + p.hsh.get(t) + " [кадри " + auth.fr.get(t) + " срещу " +
          p.fr.get(t) + "]";
      }
    }
  }
  console.log("разминавания в tickHash (само тук светът Е различен): " + hbad +
    (firstH ? " (първо: " + firstH + ")" : ""));
  if (hbad) failures.push(hbad + " разминавания в СЪСТОЯНИЕТО (tickHash)");
  if (bad) failures.push(bad + " разминавания в обявената вакантност");
  const dbg = await (await fetch("http://127.0.0.1:" + PORT + "/debug")).text();
  console.log("оглед: " + dbg.slice(0, 260));
  console.log("\n" + (failures.length ? "PROBE FAIL — " + failures.join(" · ")
    : "PROBE PASS — вакантността е обявена цяла и репликите съвпадат"));
  srv && srv.close();
  process.exit(failures.length ? 1 : 0);
}

main().catch((e) => { console.log("PROBE FAIL (изключение): " + (e && e.stack || e));
  process.exit(2); });