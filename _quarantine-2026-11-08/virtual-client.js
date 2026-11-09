// virtual-client.js — виртуални играчи за проверка на синхронността.
// Всеки виртуален клиент = own WS сокет към релето + own свят (ядрото) + own
// lockstep слой, с реален часовник. Тоест минава през СЪЩИТЕ пътища като
// браузъра, а не през емулация на мрежа.
//
// Управление с виртуални координати:
//   --steer=idx:x,y[,x,y...]:ТИКОВЕ   автопилот към клетки. Превръща целта в
//                                      кодове 1/2/3 и ги комитва ЗА 3 тика
//                                      напред (както истинският играч: натиснеш
//                                      сега, влиза в сила след D тика). Никога
//                                      не пипа frame-а директно — входът минава
//                                      по протокола, та другите да го видят.
//   --goto=idx:x,y                     телепорт през setPos. это ПРОВЕРКА дали
//                                      разминането се хваща, не начин за игра.
//   --idle=idx                         този виртуален играч не мърда изобщо.
//
// Стартиране (релето трябва да е пуснато):
//   node net-server.js           (или е пуснато вече на 8766)
//   node virtual-client.js --room=VC1 --n=3 --seed=777 --secs=12 --steer=0:9,200:600
//   node virtual-client.js --room=VC2 --n=3 --vc=1      (останалите места са за браузъри)
"use strict";
const fs = require("fs");
const WebSocket = require("ws");
const Core = require("./pacman-core.js");
const LS = require("./net-lockstep.js");
const S = Core.SCALE;

const argv = process.argv.slice(2);
const opt = (k, d) => {
  const a = argv.find(s => s.startsWith("--" + k + "="));
  return a === undefined ? d : a.slice(k.length + 3);
};
const ROOM = opt("room", "VC" + (Date.now() % 100000));
const N = Number(opt("n", 2));
const VC = Number(opt("vc", N));            // колко места са виртуални
const SEED = Number(opt("seed", 0)) >>> 0;
// --map=файл (или env PAC_MAP): фиксирана layout-карта — СЪЩИЯТ файл, който
// браузърите fetch-ват. Липсващ файл = отказ, не тих fallback към генератора
// (различен свят = фалшив десинхрон).
const MAPFILE = opt("map", "") || (process.env.PAC_MAP || "");
let MAP_TXT = null;
if (MAPFILE){
  try { MAP_TXT = fs.readFileSync(MAPFILE, "utf8"); }
  catch (e){ console.error("няма карта: " + MAPFILE + " (" + e.message + ")");
             process.exit(1); }
}
const SECS = Number(opt("secs", 10));
const WAIT = Number(opt("wait", 20));
const URL = opt("url", "ws://127.0.0.1:8766/room");
const DUMP = opt("dump", "");               // dump=файл: запис на состоянието
const writeDump = (live, финал) => {
  if (!DUMP) return;
  try {
    fs.writeFileSync(DUMP, JSON.stringify({
      край: !!финал, стаи: ROOM, N: N,
      клиенти: live.map(c => ({ idx: c.idx, роля: c.me, тик: c.ls.execTick,
        мъртъв: c.ls.dead, редове: c.rows.slice(-400),
        разминание: c.desync || null })),
    }));
  } catch (e) { console.log("dump не стана: " + e.message); }
};

function parse(cmd) {                        // "idx:x,y,x,y:ТИКОВЕ" -> [{idx,pts,ticks}]
  const out = [];
  for (const part of String(cmd || "").split(";")) {
    if (!part.trim()) continue;
    const [i, ...rest] = part.split(":");
    const ticks = Number(rest[1]) || 40;
    const nums = rest[0].split(",").map(Number).filter(x => !isNaN(x));
    const pts = [];
    for (let k = 0; k + 1 < nums.length; k += 2) pts.push([nums[k], nums[k + 1]]);
    out.push({ idx: Number(i), ticks: ticks, pts: pts });
  }
  return out;
}
const GOTO = parse(opt("goto", ""));
const STEER = parse(opt("steer", ""));
const IDLE = (opt("idle", "") || "").split(",").filter(x => x !== "").map(Number);

// absolute посока (0=горе,1=дясно,2=долу,3=ляво) към целта
function dirTo(x, y, tx, ty) {
  const dx = tx - x, dy = ty - y;
  if (Math.abs(dx) < 0.35 && Math.abs(dy) < 0.35) return -1;      // достигнато
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 1 : 3;
  return dy > 0 ? 2 : 0;
}
// absolute → относителен код: 1 = наляво, 2 = надясно, 3 = 180
function codeFor(have, want) {
  const d = (want - have + 4) % 4;
  return d === 1 ? 2 : d === 3 ? 1 : d === 2 ? 3 : 0;
}

  // Тест за дроп: --kill=3:200 затваря сокета на клиент 3 при тик 200.
  // Дропът ВЕЧЕ не спира света — проверката е дали останалите продължават
  // с ЕДНАКВИ хашове, а не дали всичко е застинало.
  const KILL = new Map();
  for (const kv of (process.argv.find(a => a.startsWith("--kill=")) || "")
        .slice(7).split(",").filter(Boolean)) {
    const [i, t] = kv.split(":");
    KILL.set(+i, +t);
  }

function makeClient(idx, log) {
  const c = { idx, ws: new WebSocket(URL), world: null, ls: null, ready: false,
              rows: [], desync: null, notes: [], plan: null, planUntil: 0 };
  const send = (m) => { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(m)); };
  c.send = send;
  c.ws.on("open", () => {
    // Сензор за карта: декларираме СИСТЕМНИЯ източник (file или dims) —
    // релето строи референтния bundle ВЪРХУ него, а не върху default
    // генератор. Няма декларация = генератор (старото поведение).
    const decl = MAPFILE ? MAPFILE.replace(/^.*[\/\\]/, "").toLowerCase() : "";
    c.ws.send(JSON.stringify({ t: "join", room: ROOM, seed: SEED, N: N,
                               ...(decl ? { map: decl } : {}) }));
    log("клиент " + idx + ": свързан, влязох в стая " + ROOM +
        (SEED ? " със seed " + SEED : "") + " (N=" + N + ")");
  });
  c.ws.on("message", (buf) => {
    let m; try { m = JSON.parse(buf.toString()); } catch (e) { return; }
    if (m.t === "welcome") {
      c.world = Core.createWorld(Object.assign(
        { seed: m.seed >>> 0, nHeroes: m.N },
        MAP_TXT ? { layout: MAP_TXT } : {}));   // фиксирана карта или генератор
      c.me = m.role;
      c.ls = LS.createLock({ me: m.role, N: m.N, send: send });
      c.ls.preload();
      c.world.start();
      c.mazeHash = Core.fnv1a(Array.from(c.world.maze).join(""));
      c.dots0 = c.world.dots.size;
      c.ownH = new Map();
      c.ready = true;
      log("клиент " + idx + ": старт · роля " + m.role + " · seed " + (m.seed >>> 0) +
          " · лабиринт " + c.mazeHash + " · точки " + c.dots0);
      return;
    }
    if (m.t === "full") { log("клиент " + idx + ": стаята е пълна"); return; }
    if (c.ls) {
      c.ls.onMsg(m);
      // Х-сигналите са вторият канал за проверка: сравнявам чуждия хаш със
      // СВОЯ за СЪЩИЯ тик (не за същия час). Смятам и съвпаденията, та да се
      // вижда колко реално е проверено, а не само колко е счупено.
      if (m.t === "H" && c.ownH.has(m.tick)) {
        c.cmp = (c.cmp || 0) + 1;
        if (c.ownH.get(m.tick) !== m.h && !c.desync)
          c.desync = { тик: m.tick, мое: c.ownH.get(m.tick), чуждо: m.h,
                       от: "клиент " + m.src, по: "H-сигнал" };
      }
    }
  });
  c.ws.on("error", (e) => log("клиент " + idx + ": връзката е отказана " + e.message));
  return c;
}

(async () => {
  const log = (s) => console.log(s);
  const clients = [];
  for (let i = 0; i < VC; i++) clients.push(makeClient(i, log));
  const clock = (ms) => new Promise(r => setTimeout(r, ms));

  // изчакваме всички места да са готови (при --vc=1 това значи: докато не
  // дойдат браузърите). Без пълен frame играта просто чака — не е грешка.
  const tWall = Date.now() + WAIT * 1000;
  while (clients.some(c => !c.ready) && Date.now() < tWall) await clock(100);
  const live = clients.filter(c => c.ready);
  if (!live.length) {
    console.log("НИЩО НЕ ТРЪГНА: нито един клиент не получи welcome (" + WAIT +
      " s изчакване). Провери: пуснато ли е релето на " + URL + "; при --vc< " + N +
      " чаканите места трябва да ги заемат браузъри.");
    process.exit(2);
  }
  if (live.length) {
    // welcome идва САМО когато стаята е пълна, т.е. ready = стаята се е
    // напълнила. При --vc<N липсващите места са заети от браузъри — не е грешка.
    if (VC < N) log("стаята се напълни: " + VC + " виртуални + " + (N - VC) +
      " чужди места (браузъри/хора).");
    else if (live.length < N) log("ИЗЧАКВАНО: само " + live.length + "/" + N +
      " места са заети — играта ще стагува.");
  }

  let cmp = 0, bad = 0, steps = 0, stalled = 0, firstBad = null;
  const seen = new Set();
  const tStop = Date.now() + SECS * 1000;

  // автопилот: на всяка стъпка решавам входа за Т+D (предвид забавянето)
  function steer(c, T) {
    const s = STEER.find(s => s.idx === c.idx);
    if (!s || T > s.ticks) return;
    const h = c.world.heroes[c.me];
    if (!h) return;
    if (c.plan === null || T > c.planUntil) {
      const k = Math.min(s.pts.length - 1,
        Math.floor((T / Math.max(1, s.ticks)) * s.pts.length));
      c.plan = s.pts[k];
      c.planUntil = T + 25;                  // сменяме целата на всеки 25 тика
    }
    const want = dirTo(h.x / S, h.y / S, c.plan[0], c.plan[1]);
    if (want < 0) { c.plan = null; return; }
    const code = codeFor(h.h, want);
    if (code) c.ls.commitOwn(T + c.ls.D, code);   // през протокола, не през frame
  }

  function oneRound() {
    let any = false;
    for (const c of live) {
      if (!c.ls || c.ls.dead) continue;
      const T = c.ls.execTick;
      if (KILL.has(c.idx) && T === KILL.get(c.idx) && !c.killed) {
        c.killed = true;                          // веднъж, не всеки тик
        c.notes.push("затворих сокета при тик " + T + " (тест за дроп)");
        c.ws.close();
      }
      if (c.killed) continue;
      const st = c.ls.status(T);
      if (!st.startsWith("ok")) { stalled++; continue; }
      if (!IDLE.includes(c.idx)) steer(c, T);
      const f = c.ls.frame(T);
      for (const g of GOTO) {                 // директна намесата (тест за алармата)
        if (c.idx === g.idx && T === 60) {
          c.world.setPos(c.me, g.pts[0][0], g.pts[0][1], 0);
          c.notes.push("телепорт на " + g.pts[0].join(",") + " @тиk 60");
        }
      }
      // Мъртва седалка: героят слиза от сцената на общия тик, обявен от
      // релето — не когато новината е дошла. Инак духовете гонят различен
      // набор герои по различните клиенти = тих де_sync.
      if (c.ls.retiring)
        for (const [seat, tk] of c.ls.retiring)
          if (tk === T) { const hh = c.world.heroes[seat];
                          if (hh) { hh.alive = false; hh.moving = false; } }
      c.world.stepTick(f);
      c.ls.advance();
      c.ls.batchAfterStep(T);
      // Хашът се вдига СЛЕД stepTick(T) и на тикове ≡4 (mod 5) — съвпада с
      // страницата (html: T % 5 === 4). Инак двата края никога не сравняват
      // хаш на ЕДНАКЪВ тик и проверката е сляпа.
      if (T % 5 === 4) {
        const h = c.world.tickHash();
        c.ownH.set(T, h);
        c.send({ t: "H", tick: T, h: h, src: c.me });
        const pos = [];
        for (const h of c.world.heroes) pos.push(h.id + ":" + (h.x / S).toFixed(2) +
          "," + (h.y / S).toFixed(2));
        c.rows.push([T, pos.join(" "), c.world.tickHash()]);
      }
      any = true; steps++;
    }
    if (any && live.length > 1) {             // сравнение на ЕДНАКВИ тикове
      const tmin = Math.min(...live.map(c => c.ls.execTick));
      if (!seen.has(tmin)) {
        const rows = live.map(c => c.rows.filter(r => r[0] === tmin - 1)[0]);
        if (rows.every(r => r)) {
          seen.add(tmin); cmp++;
          const same = rows.every(r => r[1] === rows[0][1] && r[2] === rows[0][2]);
          if (!same) { bad++; if (!firstBad) firstBad = { тик: tmin, редове: rows }; }
        }
      }
    }
    return any;
  }

  // реален часовник: 20 Hz, при стал не трупаме време (строго lockstep)
  let lastDump = 0;
  while (Date.now() < tStop) {
    const t = Date.now();
    if (!oneRound()) await clock(10);
    else await clock(Math.max(1, 50 - (Date.now() - t)));
    if (DUMP && Date.now() - lastDump > 2000) { lastDump = Date.now(); writeDump(live, false); }
  }
  writeDump(live, true);

  const mh = new Set(live.map(c => c.mazeHash));
  const d0 = new Set(live.map(c => c.dots0));
  console.log("\n=== край (" + SECS + " s · " + steps + " стъпки · " +
              stalled + " стала) ===");
  console.log("лабиринт: " + (mh.size === 1 ? "ЕДНАКЪВ у всички (" + [...mh][0] + ")"
              : "РАЗЛИЧЕН → " + [...mh]) + " · точки: " +
              (d0.size === 1 ? [...d0][0] : "РАЗЛИЧНИ → " + [...d0]));
  const hcmp = live.reduce((s, c) => s + (c.cmp || 0), 0);
  console.log("сравнения на равни тикове: " + cmp + " по записи, " + hcmp +
              " по H-сигнали (всяка двойка се брои отдвете страни); разминавания: " + bad);
  if (firstBad) console.log("първо разминаване @тиk " + firstBad.тик + ": " +
    firstBad.редове.map(r => "[поз " + r[1] + " х=" + r[2] + "]").join(" vs "));
  for (const c of live) {
    const last = c.rows[c.rows.length - 1];
    console.log("клиент " + c.idx + " (роля " + c.me + "): тик " + c.ls.execTick +
      " · позиции " + (last ? last[1] : "-") + " · хаш " + (last ? last[2] : "-") +
      (c.ls.dead ? " · ПРЕКЪСНА (" + c.ls.reason + ")" : "") +
      (c.desync ? " · ХВАНАТО: " + JSON.stringify(c.desync) : "") +
      (c.notes.length ? " · " + c.notes.join("; ") : ""));
  }
  console.log(bad === 0 && !firstBad && !live.some(c => c.desync)
    ? "ЗАКЛЮЧЕНИЕ: синхронно — лабиринт, позиции и хашове съвпадат."
    : "ЗАКЛЮЧЕНИЕ: разминанието СЕ ХВАЩА (виж кодовете) — или има реален проблем, " +
      "ако не е было нарочно предизвикано.");
  if (KILL.size) {
    const surv = live.filter((c) => !c.killed);
    const kT = Math.max(...KILL.values());
    const minT = Math.min(...surv.map((c) => c.ls.execTick));
    const deadNow = surv.filter((c) => c.ls.dead).length;
    const healed = !deadNow && minT >= kT + 60;
    console.log("\nDROP-CHECK: дроп при тик " + kT + " → мин. тик на оцелелите " +
                minT + " (трябва > " + (kT + 60) + "); заключени: " + deadNow +
                " → " + (healed ? "ВЪЗСТАНОВЕНО, движат се" : "ЗАМРЪЗНАЛО — дропът не е оправен"));
    if (!healed) process.exitCode = 3;
  }
  process.exit(process.exitCode || 0);
})();
