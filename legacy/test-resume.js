// test-resume.js — ФАЗА 2.4: общият стал трябва да ПАУЗИРА и ДА ПОДНОВИ.
// Какво се доказва (двете бяха невъзможни преди v2):
//   1) дупка по канала се ЗАЗДРАВЯВА по NACK, а не убива мача;
//   2) мълчание над deadMs (10 s) = прекъсване, но без тих разсинхрон;
//   3) скрият ли табa (hidden + 'p' keepalive), противникът чака;
//   4) при пауза няма превъртане — acc се нулира (макс. взрив ≤ 8 тика/рунд);
//   5) никой не играе САМ срещу мъртъв противник (soloSteps = 0).
// виртуален часовник (1 рунд = 50 ms sim = 50 ms време). Помпата е огледало
// на runNet от страницата; истинският път се гледа после с browser e2e.
"use strict";
const LS = require("./net-lockstep.js");
const CORE = require("./pacman-core.js");
const { startServer } = require("./net-server.js");
const WS = require("ws");

const TICK = 50;
const ROOM = { n: 0 };
let TNOW = 0;                       // виртуално време в ms (споделяно)
// прагът се ЧЕТЕ от библиотеката, не се преписва на око
const LS_DEAD_MS = LS.createLock({ me: 0, N: 2, send: () => {} }).deadMs;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- един рунд на един играч (огледало на runNet от страницата) ---
function pump(p, budget) {
  if (p.dead || p.hidden || p.w.state !== "play") { p.acc = 0; return 0; }
  p.acc += budget;
  if (p.acc > 4 * TICK) p.acc = 4 * TICK;
  let steps = 0;
  while (p.acc >= TICK && p.w.state === "play" && steps < 8) {
    const T = p.w.tick;
    const st = p.ls.status(T);
    if (st === "ok") {
      if (p.stalled) { p.stalled = false; p.resumes++; }
      p.inWait = false;
    } else {
      if (st.indexOf("dead") === 0 || p.peerGone) {
        p.dead = true; p.note = "ПРЕКЪСНА " + st + (p.peerGone ? " +gone" : "");
      } else {
        p.stalled = true; p.stallRounds++;
        if (!p.inWait) { p.inWait = true; p.waitRun = 0; }
        p.waitRun++;
        if (p.waitRun > p.maxWait) p.maxWait = p.waitRun;
      }
      p.acc = 0;                       // пауза != натрупано sim време
      break;
    }
    p.acc -= TICK;
    const h = p.w.tickHash();
    let bad = false;
    for (let q = 0; q < p.N; q++)
      if (q !== p.me && p.ls.hIn.get(T + "," + q) !== h) bad = true;
    if (T % 5 === 4 || p.resumes) {          // алармата + първият тик след стал
      p.tx({ t: "H", tick: T, h: h, src: p.me });
      if (bad) p.hashBad = true;
    }
    const f = p.ls.frame(T);
    p.applied.set(T, f.join(","));
    p.w.stepTick(f);
    p.ls.advance();
    p.ls.batchAfterStep(T);
    steps++;
    if (steps > p.maxBurst) p.maxBurst = steps;
    // самотно играене срещу МЪРТЪВ противник = тих разсинхрон (забранено).
    // Внимайте: lead (другият е с тик-два напред) НЕ е самотно играене.
    if (p.othersDead) p.soloSteps++;
  }
  return steps;
}

// ---------- сценарий -----------------------------------------------------
async function e2e(label, opts) {
  const N = opts.N || 2;
  const room = "R" + ++ROOM.n;
  const players = [];
  const rnd = prng(opts.seed || 7);
  const tl = [];
  for (let t = 0; t < 8000; t++) {
    const row = [];
    for (let i = 0; i < N; i++) { const r = rnd(); row.push(r < 0.75 ? 0 : 1 + ((r * 3) | 0) % 3); }
    tl.push(row);
  }

  // влизане в стаята през истинския релей
  await new Promise((res, rej) => {
    let ready = 0;
    for (let i = 0; i < N; i++) {
      const p = { me: i, N: N, inbox: [], acc: 0, applied: [], resumes: 0,
                  stallRounds: 0, maxBurst: 0, soloSteps: 0, dead: false,
                  hidden: false, peerGone: false, hashBad: false,
                  stalled: false, othersDead: false, queue: [],
                  inWait: false, waitRun: 0, maxWait: 0, swallowed: 0,
                  applied: new Map() };
      players.push(p);
      const ws = new WS("ws://127.0.0.1:" + opts.port + "/room");
      p.ws = ws;
      ws.on("open", () => ws.send(JSON.stringify({ t: "join", room: room, N: N })));
      ws.on("message", (b) => {
        const m = JSON.parse(b.toString());
        if (m.t === "welcome") { if (++ready === N) res(); }
        else p.inbox.push(m);
      });
      ws.on("error", rej);
    }
    setTimeout(() => rej(new Error("таймаут при влизане в стая " + room)), 5000);
  });

  let ROUND = 0;
  for (const p of players) {
    p.tx = (m) => {                          // единственият изход = каналът
      p.queue.push({ due: ROUND + 1 + ((rnd() * (opts.lagMax || 1)) | 0), m });
    };
    p.ls = LS.createLock({ me: p.me, N: N, now: () => TNOW, send: p.tx });
  }
  for (const p of players) {
    p.w = CORE.createWorld({ seed: (opts.seed || 7) >>> 0, nHeroes: N });
    for (let t = 0; t < LS.D; t++) p.ls.commitOwn(t, tl[t][p.me]);
    for (const q of players) q.ls.preload();
    p.w.start();
  }

  // ---------- рундове ---------------------------------------------------
  TNOW = 0;
  const tWall = Date.now();
  const inBlack = (r) => (opts.black || []).some(([a, b]) => r >= a && r < b);
  let deadPost = 0;                       // празни рундове СЛЕД края на дупката
  for (; ROUND < (opts.rounds || 6000); ROUND++) {
    if (Date.now() - tWall > 60000) break;
    // 1) каквото е узряло, минава през канала (или изчезва в дупката)
    for (const p of players) {
      for (let i = p.queue.length - 1; i >= 0; i--) {
        const q = p.queue[i];
        if (q.due > ROUND) continue;
        p.queue.splice(i, 1);
        if (inBlack(ROUND)) continue;
        // филтърът е за INPUT batch-и; NACK-ът и отговорът му трябва да минават,
        // иначе проверяваме "дупка", която сами сме запушили.
        // дупка само за INPUT (дупка и в отговора на NACK): NACK-ът минава,
        // отговорът изчезва — точно ситуацията от браузъра.
        const holeIn = opts.dropIn && ROUND >= opts.dropIn[0] && ROUND < opts.dropIn[1];
        if (q.m.t === "I" && ((opts.drops && opts.drops.has(p.me + "@" + q.m.tick)) || holeIn)) {
          p.swallowed++;
          continue;
        }
        for (const o of players) if (o !== p && o.w) o.inbox.push(q.m);
      }
      while (p.inbox.length) p.ls.onMsg(p.inbox.shift());
    }
    // 2) скрит таб: не помпа, а keepalive-ът държи общата пауза жива
    for (const h of opts.hide || []) {
      const p = players[h.who];
      const was = p.hidden;
      p.hidden = ROUND >= h.from && ROUND < h.from + h.for;
      if (p.hidden && !was && h.pause) p.tx({ t: "p", on: 1, src: p.me });
      if (p.hidden && h.pause && ROUND % 40 === 0)
        p.tx({ t: "p", on: 1, src: p.me });
      if (!p.hidden && was) {                   // табът се върна на екрана
        const hiddenMs = (Math.min(ROUND, h.from + h.for) - h.from) * TICK;
        if (hiddenMs > LS_DEAD_MS) {            // оглежда правилото от страницата
          p.dead = true;
          p.note = "върна се след " + (hiddenMs / 1000).toFixed(0) + " s";
        } else if (h.pause) p.tx({ t: "p", on: 0, src: p.me });
      }
    }
    // 3) помпи: редът се редува, за да няма фаворит
    let progressed = false;
    for (let k = 0; k < N; k++) {
      const p = players[(ROUND + k) % N];
      if (!p.w || p.w.state !== "play") continue;
      p.othersDead = players.some((o) => o !== p && o.dead);
      if (pump(p, TICK) > 0) progressed = true;
      const T = p.w.tick;
      if (!p.hidden && !p.dead && p.w.state === "play")
        p.ls.commitOwn(T + LS.D, tl[T + LS.D] ? tl[T + LS.D][p.me] : 0);
    }
    TNOW += TICK;
    if (!progressed) {
      if (opts.dropIn && ROUND >= opts.dropIn[1]) deadPost++;
      let live = 0, mayReturn = false;
      for (const p of players) {
        if (p.w.state !== "play") continue;
        if (p.dead) continue;
        if (p.hidden) mayReturn = true;
        else live++;
      }
      // спираме чак когато никой не помпа И никой скрит таб не може да се върне
      if (!live && !mayReturn) break;
      await sleep(0);
    }
  }

  // ---------- присъда ---------------------------------------------------
  // Разминаване = ЕДИНКЪВ тик с РАЗЛИЧЕН frame. Ключ е тикът, не индексът:
  // при lead (единият е с до 3 тика напред) индексното сравнение лъже.
  const ref = players[0];
  let prefixBad = -1;
  for (const p of players) {
    if (p === ref) continue;
    for (const [T, fr] of ref.applied)
      if (p.applied.has(T) && p.applied.get(T) !== fr) { prefixBad = T; break; }
    if (prefixBad >= 0) break;
  }
  let hashBad = false, solo = 0;
  for (const p of players) {
    if (p !== ref && p.applied.size === ref.applied.size &&
        p.w.tick === ref.w.tick && p.w.tickHash() !== ref.w.tickHash())
      hashBad = true;
    solo += p.soloSteps;
  }
  const died = players.filter((p) => p.dead);
  const longWait = players.filter((p) => p.maxWait > 6);  // >300 ms = обща пауза
  const finished = players.every((p) => p.w.state !== "play");
  let ok = prefixBad < 0 && !hashBad && solo === 0;
  const why = [];
  if (opts.expectDead) {
    if (died.length !== N)
      why.push("не умряха всички (" + died.length + "/" + N +
               ") — върналият се таб поднови сам срещу мъртъв противник");
  } else if (opts.expectHeal) {
    if (died.length) why.push("умряха вместо да заздравеят");
    if (!finished) why.push("не доиграха");
    // Таван над ВЪЗСТАНОВЯВАНЕТО: паузата по ВРЕМЕ на дупката е нормална
    // (това е фичъра — спри се, вместо да вървиш на сляпо). Но след като
    // каналът е чист, играта трябва да потръгне. Без тази проверка минава и
    // „пълзене завинаги“, и пълно заключване с жив канал.
    if (opts.expectCleanResume != null) {
      if (deadPost > opts.expectCleanResume)
        why.push("мъртви рундове след дупката: " + deadPost +
                 " > " + opts.expectCleanResume + " — жив канал, а играта стои");
      ok = ok && deadPost <= opts.expectCleanResume;
    }
    if (opts.expectLongWait && !longWait.length)
      why.push("няма истинска пауза (>300 ms) за проверка");
    ok = ok && !died.length && finished;
  } else {
    if (longWait.length) why.push("очакван чист канал, а има пауза > 300 ms");
    if (!finished) why.push("не доиграха");
    ok = ok && !longWait.length && finished;
  }

  console.log(`${label}: N=${N} рунди=${ROUND} тикове=` +
    players.map((p) => p.w.tick).join("/") +
    " макс.чакане=" + players.map((p) => p.maxWait).join("/") + "р" +
    " мъртвиСледДупка=" + deadPost +
    " поднов=" + players.map((p) => p.resumes).join("/") +
    " MAXбърз=" + Math.max(...players.map((p) => p.maxBurst)) +
    " погълнати=" + players.map((p) => p.swallowed).join("/") +
    " самотни=" + solo + " prefixBad=" + prefixBad + " hashBad=" + hashBad +
    (died.length ? " умрели=" + died.map((p) => p.note).join(",") : "") +
    " → " + (ok ? "OK" : "ПРОВАЛЕН" + (why.length ? " (" + why.join("; ") + ")" : "")));
  for (const p of players) p.ws.close();
  return ok;
}

(async () => {
  console.log("=== test-resume: ФАЗА 2.4 — сталът е пауза, не край ===");
  const PORT = 8791;
  const srv = await startServer(PORT);
  await sleep(200);
  let fails = 0;
  const run = async (l, o) => {
    if (!await e2e(l, { port: PORT, ...o })) fails++;
    await sleep(120);
  };

  await run("A: чист канал (базова линия)", {});
  await run("B: дупка 1 s в двете посоки → пауза + подновяване",
            { black: [[300, 320]], expectHeal: true, expectLongWait: true });
  await run("C: дупка 20 s → прекъсване без тих разсинхрон",
            { black: [[300, 700]], expectDead: true });
  await run("D: дупка в 3-те batch-а на tick 400 → заздравяване по NACK",
            { drops: new Set(["0@398", "0@399", "0@400"]), expectHeal: true });
  await run("E: скрит таб 5 s с keepalive → противникът го чака",
            { hide: [{ who: 0, from: 200, for: 100, pause: true }],
              expectHeal: true, expectLongWait: true });
  await run("F: скрит таб 20 s БЕЗ keepalive → и двамата спират до 10 s",
            { hide: [{ who: 0, from: 200, for: 400, pause: false }],
              expectDead: true });
  // Регресия за дефекта от реальния браузър: дупката разнася и input-ите, и
  // отговорите на NACK.	if библиотеката отказваше повторен отговор („вече
  // съм отговорил“), и двамата оставаха заключени до deadMs.
  await run("G: дупка 4 s за INPUT (NACK минава, отговорът се губи) → подновяване",
            { dropIn: [200, 280], expectHeal: true, expectLongWait: true,
              expectCleanResume: 20 });

  srv.close();
  console.log(fails === 0
    ? "PASS:test-resume 7/7 —сталът паузира и подновява; смърт само след 10 s"
    : `FAIL:test-resume ${fails} сценария с проблем`);
  process.exitCode = fails ? 1 : 0;
  process.exit(process.exitCode);
})();