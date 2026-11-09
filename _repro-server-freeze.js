// net-server.js — host релей: servira страницата + прехвърля входове по WS.
// НЯМА игра логика тук — само стая (2-4 играча), seed и relay. Light lobby.
// Стартиране на хоста: node net-server.js  (след това: http://<IP-на-хоста>:8766)
//
// Наблюдение (заменi игрока/агентa, който диагностикува):
//   GET /rooms            — списък за лобито: [{code,name,host,players,N,
//                           state: „чака“|„тече“, age}] — само !started за join
//   GET /debug            — всички стаи: бройки + последни кадри
//   GET /debug?room=CODE  — само една стая
//   GET /drop?room=CODE&to=IDX&n=8  — ЕДНОСТРАННА дупка: следващите 8 кадъра
//       към играч IDX се изхвърлят от релето. n=0 spira. Така се тества
//       едностранен загубен канал, без да се пипа браузерът.
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");
const PacCore = require("./pacman-core.js");
const Catchup = require("./net-catchup.js");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",   // layout-картите (mazes/*.txt)
};
const LOG_MAX = Number(process.env.PAC_LOG || 400);   // кадри на стая
const ARCH_MAX = 3;                                    // архивирани стаи
// MAXN = макс. клиенти в една карта. Не е протоколно ограничение: при N клиента
// всеки праща до всеки (N*(N-1) кадъра на тик), затова таванът е транспортен.
// Вдига се с PAC_N=0 (без лимит) или PAC_N=24.
const MAXN = Number(process.env.PAC_N || 6);   // макс. места на карта
// LOBBY_MS: колко време стаята изчаква изостаналите, след като някой е
// поискал старт. 3-секундният авто-старт на страницата убиваше масите:
// вторият играч не успяваше да напише адреса и попадаше в «рунд тече».
const LOBBY_MS = Number(process.env.PAC_LOBBY || 25000);

function pushLog(r, e) {
  r.log.push(e);
  if (r.log.length > LOG_MAX) r.log.splice(0, 100);
}

function doStart(r) {
  if (r.lobbyTimer) { clearTimeout(r.lobbyTimer); r.lobbyTimer = null; }
  if (r.started) return;
  const live = r.players.filter((p) => p.readyState === 1);
  if (live.length < 1) return;
  r.started = true;
  r.N = live.length;
  r.players = live;
  live.forEach((pl, i) => pl.__idx = i);
  r.players.forEach((pl, i) =>
    pl.send(JSON.stringify({ t: "welcome", role: i, seed: r.seed, N: r.N,
                             nick: pl.nick || "" })));
  console.log("[staya " + r.code + "] starta s " + r.N + " na kartata");
}

function startServer(port) {
  const ROOT = __dirname;
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url || "/", "http://x");
    let p = decodeURIComponent(u.pathname);

    // ---- лоби: списък на стаите (read-only; план A.1) ----
    if (p === "/rooms") {
      const list = [];
      for (const r of rooms.values()) {
        const live = r.players.filter((q) => q.readyState === 1).length;
        if (!live) continue;
        list.push({ code: r.code, name: r.name || r.code, host: r.host || "",
                    players: live, N: r.N,
                    state: r.started ? "тече" : "чака",
                    age: Math.round((Date.now() - (r.born || 0)) / 100) / 10 });
      }
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8",
                           "Cache-Control": "no-store" });
      res.end(JSON.stringify(list));
      return;
    }

    // ---- наблюдение (преди статичните файлове) ----
    if (p === "/debug" || p === "/drop") {
      const out = {};
      if (p === "/drop") {
        const code = (u.searchParams.get("room") || "DEFAULT").toUpperCase();
        const r = rooms.get(code);
        if (!r) { res.writeHead(404); res.end('{"error":"няма такава стая"}'); return; }
        r.dropTo = Number(u.searchParams.get("to"));
        r.dropLeft = Math.max(0, Number(u.searchParams.get("n") || 0));
        out.ok = true; out.staya = code; out.dropTo = r.dropTo;
        out.dropLeft = r.dropLeft;
      } else {
        const only = u.searchParams.get("room");
        const dump = (r) => ({
          стая: r.code, seed: r.seed, N: r.N,
          дупка: { към: r.dropTo, остава: r.dropLeft },
          играчи: r.players.map((ws) => ({
            idx: ws.__idx, ник: ws.nick || "", готов: ws.readyState === 1,
            приети: ws.rx || 0, препратени: ws.tx || 0,
            изхвърлени_за_него: ws.dropFor || 0,
          })),
          последниКадри: r.log.slice(-(Number(u.searchParams.get("n") || 40))),
        });
        out.стаи = Array.from(rooms.values())
          .filter((r) => !only || r.code === only.toUpperCase()).map(dump);
        out.архив = ARCH.slice(-ARCH_MAX);      // затворени стаи — за оглед ПОСЛЕ
      }
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8",
                           "Cache-Control": "no-store" });
      res.end(JSON.stringify(out));
      return;
    }

    if (p === "/") p = "/pacman-scroll-maze.html";
    const f = path.normalize(path.join(ROOT, p.replace(/^\/+/, "")));
    if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) {
      res.writeHead(404); res.end("404"); return;
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(f)] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    fs.createReadStream(f).pipe(res);
  });
  const wss = new WebSocketServer({ server: srv, path: "/room" });
  const rooms = new Map();
  const ARCH = [];
  // Лоби v1: една стая на играч (Adit). Map: ник (малки букви) -> неговата
  // стая. Nova стая ОТ същия ник изтрива старата (ovъррайт, не отказ).
  const nickRooms = new Map();
  const killRoom = (r, why) => {
    rooms.delete(r.code);
    for (const [k, v] of nickRooms) if (v === r.code) nickRooms.delete(k);
    const doomed = r.players.slice();
    r.players = [];
    for (const wt of (r.watch || [])) { try { wt.close(); } catch (e) {} }
    r.watch = [];
    for (const p of doomed) {
      p.room = null;              // close handler-ът да не пипа затворена стая
      if (p.readyState === 1) {
        try { p.send(JSON.stringify({ t: "roomGone", room: r.code, why: why })); }
        catch (e) {}
        try { p.close(); } catch (e) {}
      }
    }
    ARCH.push({ стая: r.code, seed: r.seed, затворена: true, причина: why,
                кадри: r.log.slice(-120) });
    if (ARCH.length > ARCH_MAX) ARCH.shift();
    console.log("[staya " + r.code + "] закрита: " + why);
  };

  wss.on("connection", (ws) => {
    ws.room = null; ws.idx = -1;
    ws.on("message", (buf) => {
      let m; try { m = JSON.parse(buf.toString()); } catch (e) { return; }
      if (m.t === "join" || m.t === "create") {
        if (ws.room) return;
        // Лоби v1 (план A.2): 'create' е отделно съобщение — не се бърка с
        // join към съществуващ код. Никът идва от профила на клиента; без
        // ник стаята е анонимна КАКТО ПРЕДИ (test-net/test-resume го правят).
        const isCreate = m.t === "create";
        const nick0 = String(m.nick || "").trim().slice(0, 20);
        const code = String(m.room || (isCreate && nick0
                           ? nick0.toUpperCase() + "МАЗЕ" : "DEFAULT"))
                       .slice(0, 16).toUpperCase();
        const nk = nick0.toLowerCase();
        let r = rooms.get(code);
        if (!r) {
          // Една стая на играч (Adit): новата стая на НОСИТЕЛЯ замества
          // старата му — старата се закрива (ws-овете ѝ чуват "roomGone").
          // При join към ЧУЖДА стая той е гост — не пипаме неговата собствена.
          if (nk && nickRooms.get(nk) && nickRooms.get(nk) !== code) {
            const old = rooms.get(nickRooms.get(nk));
            if (old) killRoom(old, "собственикът направи нова стая");
          }
          if (nk) nickRooms.set(nk, code);
          r = {
            code: code,
            seed: (m.seed >>> 0) || crypto.randomBytes(4).readUInt32BE(0),
            // броя играчи го КАЗВА първият, който отваря картата (код "ЛАБ@4"
            // или --n=4). По-рано беше резба 2..4 — трима+ клиенти нямаха шанс.
            N: Math.max(2, Math.min(MAXN || 9999, Math.round(Number(m.N) || 2))),
            players: [],
            log: [], seq: 0, dropTo: -1, dropLeft: 0,
            maxT: 0, started: false, born: Date.now(), lobbyTimer: null,
            arch: new Map(),   // седалка -> Map(тик -> код): архивът на
                               // мъртвия се излъчва при напускане
            name: nick0 ? nick0 + " лабиринт" : code,   // план A.4
            host: nick0,
          };
          rooms.set(code, r);
          console.log("[staya " + code + "] nova, seed=" + r.seed + ", N=" + r.N +
                      (nick0 ? " · стопанин " + nick0 : ""));
        }
        if (r.started) {
          // late-join v1 (MECH §2, P3-lite): закъснелият НЕ става четвърти
          // играч — той е наблюдател без седалка. Bundle-ът се сглобява ОТ
          // АРХИВА: snapshot на T0 + опашка до последно пълно покритие.
          // Дупка или твърде къс архив = ОТКАЗ, никога кърпа с нули.
          const b = Catchup.buildBundle(r, PacCore, {});
          if (!b.ok) {
            pushLog(r, { q: ++r.seq, t: "C", refused: b.why });
            console.log("[staya " + code + "] late join: отказ — " + b.why);
            ws.send(JSON.stringify({ t: "C", refused: b.why }));
            return;
          }
          ws.watch = true; ws.room = r;
          (r.watch = r.watch || []).push(ws);
          const kb = (JSON.stringify(b.msg).length / 1024).toFixed(1);
          pushLog(r, { q: ++r.seq, t: "C", надб: kb + "KB T0=" + b.T0 +
                        " tail=" + (b.C - b.T0) });
          console.log("[stая " + code + "] late join: bundle " + kb +
                      "KB (T0=" + b.T0 + ", опашка " + (b.C - b.T0) +
                      " кода) — наблюдател без седалка");
          ws.send(JSON.stringify(b.msg));
          return;
        }
        if (r.players.length >= r.N) {
          ws.send(JSON.stringify({ t: "full", runд: false }));
          return;
        }
        // Уникалност на ника в стаята (план A.2): сблъсък -> авто-суфикс
        // "#k" + сигнал {t:"nick"} към клиента (уникалността е задължителна,
        // суфиксът е уговореният избор).
        let nick = nick0;
        if (nick) {
          const taken = new Set();
          for (const p of r.players) if (p.nick) taken.add(p.nick.toLowerCase());
          if (taken.has(nick.toLowerCase())) {
            let k = 2;
            while (taken.has(nick0.toLowerCase() + "#" + k)) k++;
            nick = nick0 + "#" + k;
            ws.send(JSON.stringify({ t: "nick", taken: nick0, use: nick }));
          }
        }
        ws.nick = nick;
        ws.room = r; ws.idx = r.players.length; ws.__idx = ws.idx;
        ws.rx = 0; ws.tx = 0; ws.dropFor = 0;
        r.players.push(ws);
        console.log("[staya " + code + "] +1 (" + r.players.length + "/" + r.N + ")");
        if (r.players.length === r.N) doStart(r);
        return;
      }
      // 'start' = "пусни с каквито има". Без него стаята с 6 места чака
      // шестима и solos-ът никога не тръгва. Броят на картата става колкото
      // са на масата ВЕЧЕ; закъснелите влизат в следващия рунд.
      if (m.t === "start" && ws.room) {
        const r = ws.room;
        if (r.started) return;
        const live = r.players.filter((p) => p.readyState === 1);
        if (live.length < 1) return;
        // НЕПЪЛНА маса: не пустай играта веднага. Изчакай до LOBBY_MS от
        // раждането на стаята — за да има шанс вторият/третият, който си
        // пише адреса, да влезе в СЕГАЩНИЯ рунд с един и същи seed.
        if (live.length < r.N && Date.now() - (r.born || 0) < LOBBY_MS) {
          if (!r.lobbyTimer) {
            r.lobbyTimer = setTimeout(() => {
              r.lobbyTimer = null; doStart(r);
            }, LOBBY_MS - (Date.now() - (r.born || 0)));
          }
          return;
        }
        doStart(r);
        return;
      }
      // PROBE:resume — връща се СИ седалката, не наблюдател. Стаята е
      // замръзнала на data-edge; bundle-ът носи snapshot + опашка до C,
      // играта тръгва, когато возобновеният пратени първия си batch.
      if (m.t === "resume") {
        const r = rooms.get(String(m.room || "").toUpperCase());
        const seat = m.seat | 0;
        if (!r) {
          ws.send(JSON.stringify({ t: "C", refused: "няма стая " + m.room }));
          return;
        }
        const pend = r.pending && r.pending.get(seat);
        if (!pend) {
          ws.send(JSON.stringify({ t: "C", refused: "ляв стол " + seat }));
          return;
        }
        clearTimeout(pend.to);
        if (pend.iv) clearInterval(pend.iv);
        r.pending.delete(seat);
        const b = Catchup.buildBundle(r, PacCore, {});
        if (!b.ok) {
          console.log("[resume] седалка " + seat + " отказ: " + b.why);
          ws.send(JSON.stringify({ t: "C", refused: b.why }));
          pend.publishV();   // няма валиден поток → старото V, не висяне
          return;
        }
        r.players[seat] = ws;
        ws.idx = seat; ws.__idx = seat; ws.room = r;
        ws.watch = false;
        ws.rx = 0; ws.tx = 0; ws.dropFor = 0;
        b.msg.seat = seat;   // маркер: PLAYER, не watcher
        ws.send(JSON.stringify(b.msg));
        const off = JSON.stringify({ t: "p", on: 0, src: seat });
        for (const p of r.players)
          if (p !== ws && p.readyState === 1) p.send(off);
        pushLog(r, { q: ++r.seq, t: "RESUME", седалка: seat, C: b.C });
        console.log("[stая " + r.code + "] resume седалка " + seat +
                    " @C=" + b.C + " — bind + p-off");
        return;
      }
      // 'N' = NACK (искат се закъснели входове) — без него дупката е фатална.
      if ((m.t === "I" || m.t === "F" || m.t === "H" || m.t === "p" ||
           m.t === "N") && ws.room) {
        const r = ws.room;
        if (ws.watch) return;   // наблюдателят само слуша; вход от него няма
        ws.rx = (ws.rx || 0) + 1; ws.lastRx = Date.now();
        if (typeof m.tick === "number" && m.tick > r.maxT) r.maxT = m.tick;
        // Архив на входовете: всичко, което мина през релето, е и това,
        // което останалите са МОГЛИ да получат (входовете пътуват само
        // през релето). При напускане този архив става потокът на мъртвия.
        if ((m.t === "I" || m.t === "F") && r.arch) {
          let a = r.arch.get(ws.idx);
          if (!a) { a = new Map(); r.arch.set(ws.idx, a); }
          if (m.t === "I" && Array.isArray(m.codes))
            for (let i = 0; i < m.codes.length; i++) a.set(m.tick + i, m.codes[i] | 0);
          else if (m.t === "F") a.set(m.tick, m.code | 0);
        }
        const to = [];
        for (const p of r.players) {
          if (p === ws || p.readyState !== 1) continue;
          if (r.free && r.free.has(p.__idx)) continue;   // мъртвият не слуша
          if (r.dropLeft > 0 && p.__idx === r.dropTo) {
            r.dropLeft--; p.dropFor = (p.dropFor || 0) + 1;
            pushLog(r, { q: ++r.seq, t: "DROP", от: ws.idx, към: p.__idx,
                         tk: m.tick, м: m.t });
            continue;
          }
          p.send(JSON.stringify(m));
          p.tx = (p.tx || 0) + 1;
          to.push(p.__idx);
        }
        // Наблюдателите слушат ПЪЛНИЯ поток без drop-игри: те са
        // дублиращата проверка на играта, не състезатели.
        for (const wt of (r.watch || [])) {
          if (wt === ws || wt.readyState !== 1) continue;
          wt.send(JSON.stringify(m));
          wt.tx = (wt.tx || 0) + 1;
        }
        pushLog(r, { q: ++r.seq, t: m.t, от: ws.idx, към: to, tk: m.tick });
      }
    });
    ws.on("close", () => {
      const r = ws.room; if (!r) return;
      if (ws.watch) {
        // наблюдател: няма седалка, няма V-правило — просто си отива
        const wi = (r.watch || []).indexOf(ws);
        if (wi >= 0) r.watch.splice(wi, 1);
        return;
      }
      // МЯСТОТО СТАВА СВОБОДНО, а играта НЕ спира. Релето обявява
      // ПРАВИЛОТО ЗАЕДНО С ДАННИТЕ: потока на мъртвия + от кой тик.
      // Стара грешка (тест DROP3, 4P, дроп @200): "from = maxT + 25"
      // БЕЗ поток = дупка. Играта застина точно където входовете свършиха
      // (останалите чакаха седалката от тик C+1) и след 10 s умря с
      // "няма вход 10s". Маржът 25 лекуваше другата грешна версия
      // (закъсняло обявяване), но създаде тази дупка.
      // Сега:
      // - потокът е ЗАПИСАНИТЕ входове до края на покритието C — истински
      //   данни, не нули; изостаналият ги възпроизвежда, догонилият няма
      //   откъде да ги е видял различни (минават само през релето);
      // - from = C + 1: под него няма изпълнен тик без тези данни, затова
      //   отминаване/rollback не трябва; нулите над C са обявеното правило.
      const publishV = () => {
        const a = r.arch && r.arch.get(ws.idx);
        let cov = -1;
        if (a) for (const t of a.keys()) if (t > cov) cov = t;
        const from = cov + 1;
        const codes = [];
        const start = Math.max(0, cov - 255);
        for (let t = start; t <= cov; t++) codes.push((a && a.get(t)) || 0);
        r.free = r.free || new Set();
        r.free.add(ws.idx);
        for (const p of r.players)
          if (p !== ws && p.readyState === 1 && !r.free.has(p.__idx))
            p.send(JSON.stringify({ t: "V", seat: ws.idx, from: from,
                                    codes: codes }));
        for (const wt of (r.watch || []))
          if (wt.readyState === 1)
            wt.send(JSON.stringify({ t: "V", seat: ws.idx, from: from,
                                     codes: codes }));
        pushLog(r, { q: ++r.seq, t: "V+STREAM", от: "релето", седалка: ws.idx,
                     отТик: from, поток: codes.length });
        console.log("[stая " + r.code + "] място " + ws.idx +
                    " е свободно от тик " + from);
      };
      // PROBE:freeze — столът е PENDING, не free. Паузата се държи жива
      // с 'p' keepalive; след прозореца пада старото V. Без keepalive
      // (PAC_NOHOLD) играта умира на 10 s — това трябва да се види.
      const FZ = Number(process.env.PAC_FREEZE || 0);
      if (FZ > 0 && r.started) {
        r.pending = r.pending || new Map();
        const pend = { publishV: publishV };
        r.pending.set(ws.idx, pend);
        if (!process.env.PAC_NOHOLD) {
          const beat = () => {
            for (const p of r.players)
              if (p !== ws && p.readyState === 1)
                p.send(JSON.stringify({ t: "p", on: 1, src: ws.idx }));
          };
          beat();
          pend.iv = setInterval(beat, 2000);
        }
        pend.to = setTimeout(() => {
          if (pend.iv) clearInterval(pend.iv);
          r.pending.delete(ws.idx);
          publishV();
        }, FZ * 1000);
        console.log("[FZ] стая " + r.code + ": седалка " + ws.idx +
                    " FREEZE hold " + FZ + "s, keepalive " +
                    (process.env.PAC_NOHOLD ? "OFF" : "ON"));
        return;
      }
      publishV();
      if (r.players.every((p) => p.readyState !== 1)) {
        rooms.delete(r.code);
        for (const wt of (r.watch || [])) { try { wt.close(); } catch (e) {} }
        r.watch = [];
        for (const [k, v] of nickRooms) if (v === r.code) nickRooms.delete(k);
        // Запаметяваме огледа: иначе след като затворя браузерите, няма какво
        // да чета, а точно тогава ми трябва (кое отиде и кое не).
        ARCH.push({ стая: r.code, seed: r.seed, затворена: true,
                    кадри: r.log.slice(-120) });
        if (ARCH.length > ARCH_MAX) ARCH.shift();
        console.log("[staya " + r.code + "] prazna → zabravena");
      }
    });
  });
  return new Promise((resolve) => srv.listen(port, "0.0.0.0", () => resolve(srv)));
}

if (require.main === module) {
  const PORT = Number(process.env.PAC_PORT || 8766);
  startServer(PORT).then(() => {
    console.log("HOST SERVER : http://0.0.0.0:" + PORT +
      " — другата машина отваря http://<IP-na-hosta>:" + PORT);
    console.log("оглед: curl http://127.0.0.1:" + PORT + "/debug  ·  дупка: /drop?room=X&to=1&n=8");
  });
}
module.exports = { startServer };
