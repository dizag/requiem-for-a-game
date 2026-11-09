// _repro-p2.js — REPRO P2 (HANDOFF-latejoin §7, стъпка 1: repro + измерване).
// Цел: да СЕ ВИЖИ где се губи седалката при reload и дали "freeze + resume"
// е жизнеспособен на протоколно ниво. Три сценария, чист терминал, без браузър:
//   A — сегашно поведение (истински net-server): reload => наблюдател, входът се изхвърля.
//   B — контрафакт "забавено V БЕЗ pause-hold" (вариант, PAC_NOHOLD): играта умира на 10 s.
//   C — контрафакт "freeze + resume през {t:resume,seat}" (вариант с keepalive):
//       играта.freeze-ва на data-edge, възобновеният връща седалката и играе.
// Забранено в гейтовете: този файл не е тест — еднократен инструмент (underscore).
"use strict";
const Core = require("./pacman-core.js");
const LSmod = require("./net-lockstep.js");
const Real = require("./net-server.js");
const Freeze = require("./_repro-server-freeze.js");
const WebSocket = require("ws");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let SEQ = 0;

function mkRand(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
// вход-таймлайн: произволни, но РЕШЕНИ на всяка стъпка — за да има какво
// да сравняват hash-овете (еднакъв код и по wire, и в frame-а).
function timeline(seed, n) {
  const r = mkRand(seed); const a = new Array(n);
  for (let i = 0; i < n; i++) a[i] = r() < 0.08 ? 1 + ((r() * 4) | 0) : 0;
  return a;
}

function conn(url) {
  return new Promise((res, rej) => {
    const ws = new WebSocket(url);
    ws.on("open", () => res(ws));
    ws.on("error", rej);
  });
}

// играч = страница без DOM: welcome => world + LS (реален часовник!),
// после pump като runNet: status -> frame -> step -> advance -> batch.
async function mkPlayer(port, room, N) {
  const c = { inbox: [], tag: "p" + (++SEQ), desync: [], firstStall: null, deadAt: null };
  const ws = await conn("ws://127.0.0.1:" + port + "/room");
  c.ws = ws;
  ws.on("message", (d) => { c.inbox.push(JSON.parse(d.toString())); });
  ws.send(JSON.stringify({ t: "join", room: room, N: N, nick: "probe-" + c.tag }));
  return c;
}

function sendRaw(c, msg) { if (c.ws && c.ws.readyState === 1) c.ws.send(JSON.stringify(msg)); }

// един "ред" от pump-а на страницата за един клиент; връща брой стъпки
function pumpClient(c, hashes) {
  let guard = 0;
  while (c.inbox.length && guard++ < 300) {
    const m = c.inbox.shift();
    if (m.t === "welcome" && !c.w) {
      c.w = Core.createWorld({ seed: m.seed >>> 0, nHeroes: m.N });
      c.w.start();
      c.ls = LSmod.createLock({ me: m.role, N: m.N, send: (msg) => sendRaw(c, msg) });
      c.tl = timeline(9871 + SEQ * 31, 5000);
      c.ls.preload();
      continue;
    }
    if (c.ls && !c.built) c.ls.onMsg(m);
  }
  if (!c.w || !c.ls || c.ls.dead) {
    if (c.ls && c.ls.dead && !c.deadAt)
      c.deadAt = { tick: c.w ? c.w.tick : -1, why: c.ls.reason, t: Date.now() };
    return 0;
  }
  let steps = 0;
  while (steps++ < 8 && !c.ls.dead) {
    const T = c.w.tick;
    const st = c.ls.status(T);
    if (st !== "ok") {
      if (!c.firstStall) c.firstStall = { tick: T, at: Date.now() };
      if (c.ls.dead) c.deadAt = { tick: T, why: c.ls.reason, t: Date.now() };
      break;
    }
    const f = c.ls.frame(T);
    if (c.ls.retiring)                    // като в runNet: героят слиза на общия тик
      for (const [seat, tk] of c.ls.retiring)
        if (tk === T) { const hh = c.w.heroes[seat];
                        if (hh) { hh.alive = false; hh.moving = false; } }
    const code = c.tl[T + 3] | 0;
    if (code) c.ls.commitOwn(T + 3, code);
    c.w.stepTick(f);
    c.ls.advance();
    c.ls.batchAfterStep(T);
    if (T % 5 === 4) {                    // десинхрон-аларма като по страницата
      const h = c.w.tickHash();
      for (let p = 0; p < c.ls.N; p++) {
        if (p === c.ls.me) continue;
        const ph = c.ls.hIn.get(T + "," + p);
        if (ph !== undefined && ph !== h) c.desync.push({ tick: T, vs: p });
      }
      if (hashes) {
        if (!hashes.has(T)) hashes.set(T, []);
        hashes.get(T).push([c.ls.me, h]);
      }
      sendRaw(c, { t: "H", tick: T, h: h, src: c.ls.me });
    }
  }
  return steps - 1;
}

// общ пушач: завърта всички клиенти, докато minTick >= minT или wall изтече
async function runLoop(clients, opts) {
  const t0 = Date.now();
  const minAlive = () => {
    const ws = clients.filter((c) => c.w && !c.ls.dead);
    return ws.length ? Math.min.apply(null, ws.map((c) => c.w.tick)) : -1;
  };
  while (Date.now() - t0 < opts.wall) {
    let stepped = false;
    for (const c of clients) { if (pumpClient(c, opts.hashes) > 0) stepped = true; }
    if (opts.until && opts.until()) return "until";
    if (opts.minT != null && minAlive() >= opts.minT) return "reached";
    await sleep(stepped ? 0 : 2);
  }
  return "wall";
}

function hashReport(hashes) {
  let bad = 0, checked = 0;
  for (const [T, arr] of hashes) {
    if (arr.length < 2) continue;
    checked++;
    const hs = new Set(arr.map((a) => a[1]));
    if (hs.size > 1) { if (bad++ < 5) console.log("  РАЗЛИЧЕН HASH @тик " + T + ":", JSON.stringify(arr)); }
  }
  return { checked, bad };
}

/* ==================== A: сегашно поведение ==================== */
async function phaseA() {
  console.log("\n===== A: сегашно поведение (истински net-server) =====");
  const srv = await Real.startServer(8897);
  await sleep(50);
  const cs = [];
  for (let i = 0; i < 3; i++) cs.push(await mkPlayer(8897, "RPA", 3));
  await sleep(300);
  const hashes = new Map();
  const r1 = await runLoop(cs, { minT: 600, wall: 25000, hashes });
  console.log("фаза 1 (тече): " + r1 + " · тикове " + cs.map((c) => c.w && c.w.tick).join("/"));
  const edgeT = Math.min.apply(null, cs.map((c) => c.w.tick));
  console.log("ПУСКАМЕ RELOAD: socket на седалка 2 се затваря на тик ~" + edgeT);
  cs[2].ws.close();
  await sleep(400);   // V + stream-ът да минат през релето
  // reload на страницата: тя изпраща СЪЩИЯ join (няма понятие resume)
  const w = await conn("ws://127.0.0.1:8897/room");
  const probe = { inbox: [] };
  w.on("message", (d) => { probe.inbox.push(JSON.parse(d.toString())); });
  w.send(JSON.stringify({ t: "join", room: "RPA", N: 3, nick: "reload-p2" }));
  await sleep(900);
  const kinds = probe.inbox.map((m) => m.t + (m.refused ? "(отказ: " + m.refused + ")"
                        : m.t === "C" ? " [T0=" + m.T0 + ",C=" + m.C + "]" : ""));
  console.log("отговор към reload-join:", kinds.join(", ") || "(нищо)");
  const asPlayer = probe.inbox.some((m) => m.t === "welcome" || m.seat !== undefined);
  // опитен вход след "връщането" — дали релето го пуска? (tick извън
  // всеки реален batch на напусналия, за да се брои само той)
  sendRaw({ ws: w }, { t: "I", tick: edgeT + 100, codes: [1, 1, 1, 1], src: 2 });
  await sleep(300);
  const leaked = cs.slice(0, 2).map((c) => c.inbox.filter((m) => m.t === "I" && m.src === 2 && m.tick === edgeT + 100).length);
  const r2 = await runLoop(cs, { minT: edgeT + 40, wall: 6000, hashes });
  console.log("фаза 2 (след reload): " + r2 + " · тикове " + cs.map((c) => c.w.tick).join("/"));
  console.log("  seдалка2hero жив у останалите:", cs.slice(0, 2).map((c) => c.w.heroes[2].alive).join(","),
              "· подадени входове от \"възстановения\":", leaked.join("/"));
  console.log("  get: " + (asPlayer ? "ПОЛУЧИ СЕДАЛКА (!)" : "НЯМА СЕДАЛКА — само bundle/наблюдение") +
              "; вход = изхвърлен; играта продължава 2-ма срещу духа");
  srv.close();
}

/* ==================== B: забавено V без pause-hold ==================== */
async function phaseB() {
  console.log("\n===== B: контрафакт — V се бави, НЯМА pause-hold =====");
  process.env.PAC_FREEZE = "3600";
  process.env.PAC_NOHOLD = "1";
  const srv = await Freeze.startServer(8898);
  await sleep(50);
  const cs = [];
  for (let i = 0; i < 3; i++) cs.push(await mkPlayer(8898, "RPB", 3));
  await sleep(300);
  const hashes = new Map();
  const r1 = await runLoop(cs, { minT: 600, wall: 25000, hashes });
  const edgeT = Math.min.apply(null, cs.map((c) => c.w.tick));
  console.log("фаза 1: " + r1 + " · тикове " + cs.map((c) => c.w.tick).join("/") + " → close на седалка 2");
  const t0 = Date.now();
  cs[2].ws.close();
  const r2 = await runLoop(cs, { until: () => cs.slice(0, 2).every((c) => c.ls.dead), wall: 14000, hashes });
  const dt = Date.now() - t0;
  for (const c of cs.slice(0, 2))
    console.log("  " + c.tag + ": " + (c.ls.dead ? "УМРЯ" : "жива") +
      " · стана на стал @" + (c.firstStall && c.firstStall.tick) +
      " · умря на тик " + (c.deadAt && c.deadAt.tick) + " (" + (c.deadAt && c.deadAt.why) + ")" +
      " · време " + Math.round((c.deadAt ? c.deadAt.t - c.firstStall.at : 0) / 100) / 10 + " s");
  console.log("  get: без hold играта умира " + (r2 === "until" ? "за ~" + Math.round(dt / 1000) + " s" : "НЕ умря") +
              " — самото забавяне на V не стига, нужна е пауза, която се поддържа");
  srv.close();
}

/* ==================== C: freeze + resume ==================== */
async function phaseC() {
  console.log("\n===== C: контрафакт — freeze с keepalive + resume през седалка =====");
  delete process.env.PAC_NOHOLD;
  process.env.PAC_FREEZE = "3600";
  const srv = await Freeze.startServer(8899);
  await sleep(50);
  const cs = [];
  for (let i = 0; i < 3; i++) cs.push(await mkPlayer(8899, "RPC", 3));
  await sleep(300);
  const hashes = new Map();
  const r1 = await runLoop(cs, { minT: 600, wall: 25000, hashes });
  const edgeT = Math.min.apply(null, cs.map((c) => c.w.tick));
  console.log("фаза 1: " + r1 + " · тикове " + cs.map((c) => c.w.tick).join("/") + " → close на седалка 2");
  const t0 = Date.now();
  cs[2].ws.close();
  await sleep(700);   // freeze-ът да се устали: стал-точките да са ясни
  console.log("стал точки при freeze: " +
    cs.slice(0, 2).map((c) => c.tag + "@" + (c.firstStall ? c.firstStall.tick : "?")).join(" "));
  // === нов socket с RESUME (исканото поведение) ===
  const w = await conn("ws://127.0.0.1:8899/room");
  const R = { ws: w, inbox: [], tag: "resume", desync: [], firstStall: null, deadAt: null, built: false };
  w.on("message", (d) => { R.inbox.push(JSON.parse(d.toString())); });
  w.send(JSON.stringify({ t: "resume", room: "RPC", seat: 2 }));
  await sleep(400);
  const bundle = R.inbox.find((m) => m.t === "C");
  if (!bundle || bundle.refused) {
    console.log("  resume ОТКАЗАН:", bundle ? bundle.refused : "(нищо не дойде)");
    srv.close(); return;
  }
  console.log("  bundle: T0=" + bundle.T0 + " C=" + bundle.C + " seed=" + (bundle.seed >>> 0) +
              " seat=" + bundle.seat + " (" + Math.round(JSON.stringify(bundle).length / 1024) + " KB)");
  R.inbox = R.inbox.filter((m) => m !== bundle);
  // възстановяване на света (sync, както би го правила страницата)
  R.w = Core.createWorld({ seed: bundle.seed >>> 0, nHeroes: bundle.N });
  if (bundle.T0 > 0) R.w.restore(bundle.snap); else R.w.start();
  for (let t = bundle.T0; t < bundle.C; t++) {
    const f = new Array(bundle.N).fill(0);
    for (let s = 0; s < bundle.N; s++) {
      const row = bundle.tail[s] || [];
      const v = row[t - bundle.T0];
      if (v) f[s] = v | 0;
    }
    R.w.stepTick(f);
  }
  const replayMs = Date.now() - t0;
  console.log("  replay: " + (bundle.C - bundle.T0) + " тика за " + replayMs + " ms" +
              " · world.tick=" + R.w.tick + " (очаквано " + bundle.C + ")");
  // LS от средата на стрийма + първи batch (preloadAt) — без него никой не тръгва
  R.ls = LSmod.createLock({ me: 2, N: bundle.N, send: (msg) => sendRaw(R, msg) });
  const J = R.w.tick;
  R.ls.execTick = J;
  const st0 = R.ls.status(J);
  console.log("  статус на възобновения @тик " + J + " преди preload: " + st0);
  for (let t = J; t <= J + 3; t++) R.ls.own.set(t, 0);
  sendRaw(R, { t: "I", tick: J, codes: [0, 0, 0, 0], src: 2 });
  R.ls.sentThrough = J + 3;
  R.tl = timeline(55577, 5000);
  R.built = false;
  // рестартираме вход-таймлайна на възобновения от тик J
  const tlFull = timeline(55577, 5000);
  R.tl = new Array(5000).fill(0);
  for (let t = J; t < 5000; t++) R.tl[t] = tlFull[t - J];
  const all = [cs[0], cs[1], R];
  const r2 = await runLoop(all, { minT: 900, wall: 20000, hashes });
  const dt = Date.now() - t0;
  console.log("фаза 2 (resume): " + r2 + " за " + Math.round(dt / 100) / 10 + " s · тикове " +
    all.map((c) => c.tag + ":" + c.w.tick + (c.ls.dead ? "(УМРЯ:" + c.ls.reason + ")" : "")).join(" "));
  const hr = hashReport(hashes);
  console.log("  hash-ове: " + hr.checked + " общи тика, " + hr.bad + " различни");
  console.log("  firstStall на възобновения:", R.firstStall ? ("тик " + R.firstStall.tick) : "няма");
  console.log("  get: " + (r2 === "reached" && hr.bad === 0 && !all.some((c) => c.ls.dead)
    ? "СТРАНИЦАТА ЖИВЕЕ СЛЕЗ RESUME — фрийзът + връщането на седалката работят на протоколно ниво"
    : "НЕЩО СЕ ЧУПИ — виж редовете горе"));
  srv.close();
}

(async () => {
  try {
    await phaseA();
    await phaseB();
    await phaseC();
  } catch (e) {
    console.log("\nПРОУБИТЕ СТЕКНАХА: " + (e && e.stack || e));
    process.exitCode = 1;
  }
  console.log("\nREPRO ГОТОВ — изход по-горе е суровите данни за дизайна.");
  process.exit(0);
})();
