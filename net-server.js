// net-server.js — host релей: servira страницата + прехвърля входове по WS.
// НЯМА игра логика тук — само стая (2-4 играча), seed и relay. Light lobby.
// Стартиране на хоста: node net-server.js  (след това: http://<IP-на-хоста>:8766)
//
// Наблюдение (заменi игрока/агентa, който диагностикува):
//   GET /rooms            — списък за лобито: [{code,name,host,players,N,
//                           state: „чака“|„тече“, age, map?}] (map: картата на стаята) — само !started за join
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
/* B0 T11: новото ESM ядро (src/core), require()-нато синхронно (Node 24,
   без top-level await). RULES_HEX = sessionHash на STD добавките като hex
   (8 знака, малки букви, с водещи нули) — идентичността на правилата.
   Стая с r.rules върви по новото ядро в buildBundle; стая без r.rules е
   старата страница и минава по PacCore, както досега. */
const NewCore = require("./src/core/index.js");
// maps-are-data: the new core needs a map; the node map loader (the default
// map's name is in src/config/maps.json)
const Maps = require("./tools/maps.cjs");
/* Net §6.0: the room names its plugin set by ids (create {plugins}); the
   relay takes them from the same registry the page loads
   (src/plugins/index.js) and checks the page's rules hex against the
   sessionHash of THAT set (rulesHexOf). A create with rules and no plugins
   is the standard set. Test config only: PAC_TEST_PLUGINS = comma-separated
   module paths (from the repo root) whose default export joins this relay's
   registry; never set in play. */
/* World-map Task 6: a player's home is a square of the world grid
   (relay-world.cjs, pure); the squares, the records of the conquered ones
   and each player's known squares go through the storage controller
   (relay-store.cjs) — only it touches the data file. PAC_DATA = that file;
   absent = memory only, no file anywhere. */
const { openStore } = require("./relay-store.cjs");
const Wallet = require("./relay-wallet.cjs");
const Xc = require("./relay-xc.cjs");
const RoomMap = require("./relay-roommap.cjs");
const RelayNumbers = require("./src/config/relay-numbers.cjs");
const { RelayEvents } = require("./server/events.cjs");
const { RoomRegistry } = require("./server/rooms/room-registry.cjs");
const { ArchiveRing } = require("./server/rooms/archive-ring.cjs");
const { createGrid } = require("./relay-world.cjs");
const WORLD = require("./src/config/world.json");
const PLUGIN_REG = Object.assign({}, NewCore.REGISTRY);
for (const f of String(process.env.PAC_TEST_PLUGINS || "").split(",").filter(Boolean)) {
  const mod = require(path.resolve(__dirname, f));
  const p = mod && mod.default ? mod.default : mod;
  PLUGIN_REG[p.id] = p;
}
const STD_IDS = NewCore.STD_PLUGINS.map((p) => p.id);
/* Siege Task 12: an owned maze (MY MAZE with the owner's snap, new core)
   has SIEGE_SEATS seats; the unseated ones are holes from tick 0. */
const { SIEGE_SEATS } = require("./src/plugins/siege/index.js");
/* Numbers: the relay's own numbers (ATTACK_COOL, LAG_CUT, RESUME_MS) come
   from the same file as the game's (src/config/numbers.js DEFAULTS); the
   PAC_* env vars below still win (the tests use them). Per-room relay
   numbers are not read from worldOpts.numbers (that comes with the admin
   page); a bad worldOpts.numbers is refused at create by createWorld. */
const { DEFAULTS } = require("./src/config/numbers.js");
/* Siege Task 18 (spec §2.2, net §6.5): a seat that left an owned maze (an
   attacker, or its owner under attack) is refused there for ATTACK_COOL ms,
   keyed by CID. PAC_ATTACK_COOL overrides it for the tests. */
const ATTACK_COOL_MS = Number(process.env.PAC_ATTACK_COOL == null ? DEFAULTS.ATTACK_COOL
                              : process.env.PAC_ATTACK_COOL);
/* Siege answers В4: a page that leaves after its hero died says how long
   ago ({t:"leave", dead: ms}); the cool counts from that death. dead is
   cut to DEAD_MAX_MS — the page's DEATH_EXIT_MS (8000, src/app/loop.js)
   plus 2000 slack — so a page cannot shorten the wait by more than that.
   A protocol limit, not a balance number: not in numbers.js. */
const DEAD_MAX_MS = 10000;
/* Siege answers В7: an owner command (XC) a live carrier holds XC_HOLD ms
   without stamping it is dropped (the commander hears ok:false).
   PAC_XC_HOLD overrides it for the tests. */
const XC_HOLD_MS = Number(process.env.PAC_XC_HOLD == null ? DEFAULTS.XC_HOLD
                          : process.env.PAC_XC_HOLD);
/* World-map Task 8 (R12): the fee a transit pays to cross a maze —
   feeOf(sq) = clamp(sq.fee ?? TRANSIT_FEE, TRANSIT_FEE_MIN, TRANSIT_FEE_MAX).
   PAC_TRANSIT_FEE overrides the default for the tests (the clamp still
   holds: a default under the floor is the floor). Payment is Task 9. */
const TRANSIT_FEE = Number(process.env.PAC_TRANSIT_FEE == null ? DEFAULTS.TRANSIT_FEE
                           : process.env.PAC_TRANSIT_FEE);
const FEE_NUMS = { ...DEFAULTS, TRANSIT_FEE: TRANSIT_FEE };
// world-map Task 9: the clamp lives in relay-wallet.cjs (sane for any numbers)
const feeOf = (sq) => Wallet.feeOf(sq ? sq.fee : null, FEE_NUMS);
// dead -> ms since the death, or null when it is not a usable number
// (a finite number >= 0; a list of checks, each must hold)
const DEAD_CHECKS = [(v) => typeof v === "number", Number.isFinite, (v) => v >= 0];
const deadOf = (v) => (DEAD_CHECKS.every((ok) => ok(v)) ? Math.min(v, DEAD_MAX_MS) : null);
/* State machine Task 17: the world's numbers are in the rules id; the relay
   and the page (src/app/main.js RULES_HEX) both hash config.json's DEFAULTS. */
const rulesHexOf = (set) => (NewCore.sessionHash(NewCore.loadPlugins(set), DEFAULTS) >>> 0)
  .toString(16).padStart(8, "0");
const coreOf = (r) => (r.rules ? NewCore : PacCore);
/* Net §6.9: the protocol version. A create/join of a room with rules (a
   plugin set) must carry proto === PROTO; a different proto is always
   refused (refused.proto). No proto at all is the classic wire of the old
   page — accepted only for a room without plugins and without worldOpts. */
const PROTO = 1;
/* Net §6.8: worldOpts is an opaque envelope of at most this many bytes of
   JSON. The relay stores it and returns it unchanged; createWorld alone
   reads and checks it (an invalid one = refused.worldOpts at create). */
const WORLD_OPTS_MAX = 1024;

/* Net §6.8 (Task 7 fix I1): worldOpts must be plain JSON data — a plain
   object at the top, then only plain objects, arrays, strings, finite
   numbers, booleans and null, and no own key "__proto__", "constructor" or
   "prototype" at any depth. Shape only: the relay stays blind to what the
   options mean. Such keys would make a merge depend on its style. */
const BAD_OPT_KEYS = new Set(["__proto__", "constructor", "prototype"]);
function isPlainOpts(v) {
  const plainObj = (o) => o !== null && typeof o === "object" && !Array.isArray(o) &&
    Object.getPrototypeOf(o) === Object.prototype;
  const walk = (x, depth) => {
    if (depth > 32) return false;
    if (x === null || typeof x === "string" || typeof x === "boolean") return true;
    if (typeof x === "number") return Number.isFinite(x);
    if (Array.isArray(x)) return x.every((e) => walk(e, depth + 1));
    if (!plainObj(x)) return false;
    for (const k of Object.keys(x)) {
      if (BAD_OPT_KEYS.has(k)) return false;
      if (!walk(x[k], depth + 1)) return false;
    }
    return Object.getOwnPropertyNames(x).every((k) => !BAD_OPT_KEYS.has(k));
  };
  return plainObj(v) && walk(v, 0);
}
const CMD_MAX = 1024;      // {t:"X"}: по-голямо съобщение се хвърля мълчком
/* X-прозорец (B0 T11 fix): фронтът F на седалката = най-високият тик, който
   тя вече е пратила като I/F (r.top; -1 преди първия). Приема се само
   F < tick <= F + X_HORIZON: на тик <= F живите табла може вече да са
   минали (архивът би лъгал), а далечното бъдеще само трупа r.cmds. */
const X_HORIZON = 40;      // тика (2 s) напред от фронта
const X_PER_TICK = 4;      // най-много X от една седалка за един тик
const TOP_JUMP = X_HORIZON; // най-голям скок на фронта от едно I/F
const SNAP_MAX = 65536;    // {t:"snap"}: JSON.stringify(data).length
/* B0 final fix 2 + cap fix: r.cmds (the archive of X) is copied into every
   catch-up bundle. An accepted steward snap (Task 9, net §6.6) is the
   room's base from the tick after it on (r.baseAt) — no bundle starts below it, so the cmds below it are
   pruned. There is no room-wide byte cap: a sender cannot mirror a room
   total, so it would apply an X its peers never see (cap fix, 2026-11-15).
   Siege Task 8 (net §6.2, named contract change): X comes from ANY seat of
   a rules room (the old owner-only rule, ownsRoom, is gone — the core's
   applyCmd check decides the rights, the same on every machine). */
/* net §6.2: the commander (the room's owner identity, r.owner, seated or
   watching) sends {t:"XC", c}; the relay hands it to a carrier — the
   lowest live seat — as {t:"XR", id, seat, c} (seat = r.ownerSeat, stored
   here); the carrier stamps it as {t:"X", tick, ref:id} in its own window
   and applies (seat, c) at that tick itself. A carrier that dies passes
   the request on to the next live seat. Not carried within XC_TTL = dropped,
   the commander gets {t:"XC", id, ok:false}. */
const XC_TTL = 2000;       // ms
/* net §6.5: results {t:"O", tick, r, h} from every live seat. The relay acts
   once all live seats reported the same r and h; a seat that has not
   reported and has committed no new codes for O_WAIT (stalled) is not
   counted (fix round 3). The stall clock starts at the round start (lobby
   seats) or at the seating (resume, takeover, a taker's BACK), and an O
   before the round started is dropped (fix round 4). Two different
   values = desync: the room closes (outcome.mismatch). */
const O_WAIT = 2000;       // ms
// Siege Task 18 fix round 1: how long the old lock's frames are dropped after
// siegeNow, waiting for the new lock's preload I (ws.swapFrom)
const SWAP_MS = 5000;
const SWAP_T = new Set(["I", "F", "H", "N", "p", "X", "XC", "O", "snap"]);
/* Fix round 2 (I2): a seat that committed codes past T + O_LAG ticks
   without an equal O(T) has run T and disagrees -> desync. An honest seat
   sends O(T) while it runs T, when its committed codes reach about T + D
   (D = 3), so O_LAG leaves room for that. */
const O_LAG = 10;          // ticks
/* Fix round 3 (I2): an O(T) with T beyond the LOWEST live seat's committed
   frontier + O_AHEAD (one I frame of the front jump) is dropped — a bound
   on what the relay holds. A forger's own frames do not move the lowest. */
const O_AHEAD = 40;        // ticks (= TOP_JUMP)
const O_POLL = 200;        // ms: an open report is re-checked for stalled seats
let xcSeq = 0;             // XC ids, unique per relay process
/* Siege Task 9 (net §6.6/§6.8): the steward is the lowest live seat (the
   carrier, carrierOf); the relay names it to the room as {t:"steward",
   seat, live} on every change. The steward sends {t:"snap", tick, h, data}
   (the world after net tick `tick`, h its wireHash). It is accepted when
   another live seat's H (or O.h) for that tick equals h, or the steward is
   alone; otherwise it waits up to O_WAIT for one, then is refused
   ("mismatch" / "unverified"). An accepted snap is the room's base from
   tick + 1 (r.baseAt); r.hrec keeps the seats' H/O hashes of the last
   HREC_MAX ticks. When the last seat leaves a rules room with a snap
   (not a private conquest maze: it lives on the owner's own.snap), the
   room sleeps on that snap: nothing runs, a queued XC's TTL stands
   still, and the next entry starts a fresh archive at the snap. */
const HREC_MAX = 256;      // ticks of H/O hashes kept per room
const SLEEP_MAX = 64;      // sleeping rooms at most (the oldest is closed)

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",   // layout-картите (mazes/*.txt)
};
const LOG_MAX = Number(process.env.PAC_LOG || 400);   // кадри на стая
// G5/B4 (11 ное 2026): пръстенът на огледа вече е 100 стаи (беше 3 — при
// 4-та стая огледът След края се самотосваше). Пазителят е общ таван в
// байтове: при надхвърляне най-старата стая пада първа, независимо от броя.
// PAC_ARCH / PAC_ARCH_BYTES ги променят.
const ARCH_MAX = Number(process.env.PAC_ARCH || 100);
const ARCH_BYTES = Number(process.env.PAC_ARCH_BYTES || 4000000);
// MAXN = макс. клиенти в една карта. Не е протоколно ограничение: при N клиента
// всеки праща до всеки (N*(N-1) кадъра на тик), затова таванът е транспортен.
// Вдига се с PAC_N=0 (без лимит) или PAC_N=24.
const MAXN = Number(process.env.PAC_N || 16);  // макс. места на карта
/* P2 resume (DESIGN-resume-p2 D1): прозорец за ВРЪЩАНЕ на изчезнал
   играч — седалката виси с поддържана обща пауза, после е дупка.
   PAC_RESUME_MS=0 връща старото поведение (мгновена дупка) — за
   регресията; 15 s стигат за F5 + replay (мерено 0.4–1.5 s). */
const RESUME_MS = Number(process.env.PAC_RESUME_MS == null ? DEFAULTS.RESUME_MS
                              : process.env.PAC_RESUME_MS);
// World-map Task 6: the data file (PAC_DATA; none = memory only) and how
// often the store writes it
const DATA_PATH = String(process.env.PAC_DATA || "");
const WORLD_FLUSH_MS = Number(process.env.PAC_WORLD_FLUSH_MS == null ? DEFAULTS.WORLD_FLUSH_MS
                                   : process.env.PAC_WORLD_FLUSH_MS);
/* World-map Task 6: the HOME_MAX cap of the records (code -> record, the
   oldest first). Only a record with no square goes: the record of a square
   (integer x and y) is never evicted. Returns the dropped records. */
const onSquare = (rec) => !!rec && Number.isInteger(rec.x) && Number.isInteger(rec.y);
function trimRecords(recs, max) {
  const gone = [];
  if (recs.size <= max) return gone;
  for (const [k, rec] of recs) {
    if (recs.size <= max) break;
    if (onSquare(rec)) continue;
    recs.delete(k);
    gone.push(rec);
  }
  return gone;
}
const PAUSE_KEEP_MS = 2000;   // keepalive-ът държи LS-pause жива (LS чака 60 s)
/* Net §6.7 (siege Task 10): the clock deadline. In a rules room a seat
   whose codes hold the others back LAG_CUT ms on the relay's clock is cut:
   the room hears V {kind:"away"} (its code is 0 from there), the seat
   hears {t:"cut", from} and comes back through BACK on the same socket. A
   socket that closed is cut the same way LAG_CUT after the close. An away
   seat that is not back within AWAY_MS becomes "out". A hidden tab's `p`
   (the page's peer pause, 4 s per keepalive) holds the clock up to
   HOLD_MS, as the lockstep does. PAC_LAG_CUT=0 turns the cut off (the old
   RESUME_MS pause on close). */
const LAG_CUT = Number(process.env.PAC_LAG_CUT == null ? DEFAULTS.LAG_CUT : process.env.PAC_LAG_CUT);
const AWAY_MS = Number(process.env.PAC_AWAY_MS == null ? RESUME_MS : process.env.PAC_AWAY_MS);
/* Admin page Task 1: the admin login ({t:"admin", pass}). The password is
   PAC_ADMIN_PASS, read once here; absent or empty = the admin login is off
   (every try hears why:"off"), there is no default. A wrong password makes
   the same socket wait ADMIN_WAIT_MS before its next try (why:"wait"); the
   ADMIN_TRIES-th wrong one closes it. Protocol limits, not game numbers. */
const Admin = require("./relay-admin.cjs");
const ADMIN_PASS = String(process.env.PAC_ADMIN_PASS || "");
const ADMIN_WAIT_MS = 2000;
const ADMIN_TRIES = 5;
/* Task 3: a logged-in admin socket outside a room hears {t:"adminRooms"}
   right after login and every ADMIN_LIST_MS. watchable needs the standard
   rules hex: the same hash a create's rules are checked against (STD set). */
const ADMIN_LIST_MS = 1000;
const STD_RULES_HEX = rulesHexOf(NewCore.pluginsFor(STD_IDS, PLUGIN_REG));
// {t:"admin", pass} -> the answer; an admin socket never has a CID. A list
// of refusals, the first that holds answers. A socket already in a room
// (a player or a watcher) is "busy": it stays as it was, CID and seat.
function onAdmin(ws, m) {
  const now = Date.now();
  const say = (o) => ws.send(JSON.stringify({ t: "admin", ...o }));
  const no = [
    [() => !ADMIN_PASS, "off"],
    [() => !!ws.room || ws.idx >= 0, "busy"],
    [() => now - (ws.adminAt || 0) < ADMIN_WAIT_MS, "wait"],
    [() => !Admin.passOk(m.pass, ADMIN_PASS), "bad"],
  ].find(([hit]) => hit());
  if (!no) {
    ws.admin = true; ws.cid = ""; ws.adminBad = 0;
    say({ ok: true, relay: Admin.relayNumbers({ ATTACK_COOL_MS, RESUME_MS, AWAY_MS,
                                                LAG_CUT, XC_HOLD_MS, ADMIN_LIST_MS }) });
    if (ws.adminList) ws.adminList(ws);
    return;
  }
  say({ ok: false, why: no[1] });
  if (no[1] !== "bad") return;
  ws.adminAt = now;
  ws.adminBad = (ws.adminBad || 0) + 1;
  if (ws.adminBad >= ADMIN_TRIES) ws.close();
}
const HOLD_MS = 60000;        // lockstep.js HOLD_MS: the longest common pause
const PEER_PAUSE_MS = 4000;   // lockstep.js: one `p` holds the peers this long
// LOBBY_MS: колко време стаята бави старта, за да събере още хора. От
// 9 ное 2026 по подразбиране е 0: самият създател влиза и играе веднага,
// никой не чака непознат. Закъснелият не се заключва — в горещата стая
// поема седалка насред рунда, затова прозорецът вече не пази нищо.
// PAC_LOBBY=N го връща: проверките, които си го изричат (7-те с браузър
// и 4 от бързите), си остават със собствения прозорец.
const LOBBY_MS = Number(process.env.PAC_LOBBY || 0);

/* ---------- КЪДЕ Е ВСЕКОЕ ТАБЛО: релето СМЯТА, вместо да гадае ----------
   И двете места, които затваряха дупка, смятаха от `r.maxT + 25`. При
   1250 ms път обявяването кацаше В МИНАЛОТО на таблото, а неговото правило
   тогава е да ОТКАЖЕ (net-lockstep.js:318), а не да кърпи — и трите табла
   се разцепваха. Първата сметка за числата тук („7 + 12.5 + 12.5 ≈ 32″)
   беше грешна и падна при меренето на 10 ное 2026 (сондаж 9,
   dump9-R9fix): бързото табло Т0 НЕ е заставало нито веднъж през рунда
   (20 тика/сек от началото до края); в мига на обявяването то е на тик
   75, а BACK-ът „от тик 84“ каца 625 ms по-късно на тик 87 и е отказен.
   Истинската нужда при 1250 ms път е 26 тика, съставени така:
     1) 12.5 — позицията от кадъра е от мига на ПУСКАНЕ, а релето я чее
        чак след един път натам; дотодетът таблицето е напреднало.
     2) 12.5 — вторият път (реле → табло), през който то продължава напред.
     3) +1 — правилното е „СТРИКТНО по-голям“ от изпълнявания тик.
   Значи резервът не е число на око, а два пътя по бюджета LINK + строгата
   единица. LINK = PAC_LINK_MS е бюджетът ЕДИН ПОСОК (по подразбиране
   700 ms = целият път до 1400 ms е покриT); при 50 ms/тик той дава
   2·14 + 1 = 29 тика. На бърз канал разликата спрямо старите 25 е
   няколко тика липсващ герой за поемане; в замяна скалата от ~1000 ms
   се мести над 1400 ms. Старото `maxT + 25` остава като долна граница
   (тя покрива и кацането при поемателя, чийто собствен кадър вдига maxT)
   — никъде световете не стават по-несъгласни отпреди. */
const TICK_MS = 50;   // един тик = 50 ms реално време (TICK в страницата)
const DLY = 3;        // D = закъснение на входа (net-lockstep.js)
const TAIL = 8;       // B = пълният прозорец от кодове в един кадър
const LINK_MS = Number(process.env.PAC_LINK_MS == null ? 700
                        : process.env.PAC_LINK_MS);
const MARGIN = Number(process.env.PAC_MARGIN == null
      ? Math.ceil(2 * LINK_MS / TICK_MS) + 1   // двата пътя + строгото +1
      : Number(process.env.PAC_MARGIN));        // PAC_MARGIN го отменя право
const STALE_MS = Number(process.env.PAC_STALE_MS == null ? 3000 : process.env.PAC_STALE_MS);

/* Един кадър нагоре може да каЖЕ КЪДЕ е таблицето. Пълният кадър с кодове
   носи [T−B+1 .. T+D], затова изпълнението в мига на пускането е
   tick + дължина − 1 − D + 1 (страницата вика advance() ПРЕДИ
   batchAfterStep — pac-net.js:361-362). Късите кадри с 4 кода са отговори
   на NACK = минали тикове, НИКАКВО доказателство за позиция. N-кадрът е
   обратното: таблицето чака липсващ вход и на изчакване НЕ мърда
   (pac-net.js:344 нулира натрупаното време), значи то е на тика, който
   пишет. */
function notePos(ws, m) {
  let ex;
  if (m.t === "I" && Array.isArray(m.codes) && m.codes.length >= TAIL)
    ex = m.tick + m.codes.length - 1 - DLY + 1;
  else if (m.t === "N" && typeof m.tick === "number") ex = m.tick;
  else return;
  if (ws.pos === undefined || ex > ws.pos) { ws.pos = ex; ws.posAt = Date.now(); }
  else if (ex === ws.pos) ws.posAt = Date.now();  // същият фронт = живо, но стои
}

/* Общият тик на възкресение, измерен. `skip` = таблицето, което поема
   седалката: то е ОТЗАД (току-що наваксва), не е мярка за светa.
   Долният ред дава ГОРНА граница на това къде може да е живото табло в
   МИГА, в който обявяването ще кацне у него: точната позиция от кадъра
   + времето, което кадърът е пътувал натам, + времето до таблото, + 1. */
function revivalTick(r, now, skip) {
  let est = r.maxT, unknown = 0;
  for (const p of r.players) {
    if (p === null || p === skip || p.readyState !== 1) continue;
    if (p.pos === undefined || now - p.posAt > STALE_MS) { unknown++; continue; }
    const e = p.pos + (now - p.posAt) / TICK_MS;   // максимална възможна скорост
    if (e > est) est = e;
  }
  const measured = Math.ceil(est) + MARGIN;  // резервът Е двата пътя + 1
  const guess = r.maxT + 25;     // старото число: остава като долна граница
  return { at: Math.max(measured, guess), measured: measured,
           guess: guess, unknown: unknown };
}

function pushLog(r, e) {
  r.log.push(e);
  if (r.log.length > LOG_MAX) r.log.splice(0, 100);
}

/* Поддържана обща пауза: LS на чакащите държи "held" до 60 s, стига
   keepalive-ът да идва. Без него изчакването се яде от 10-секундния
   drop-бюджет (репро B: двамата чакат и умират на 10.5 s). */
function pauseSend(r, seat, on) {
  const msg = JSON.stringify({ t: "p", on: on ? 1 : 0, src: seat });
  for (const p of r.players) if (p !== null && p.readyState === 1) p.send(msg);
  for (const wt of (r.watch || [])) if (wt.readyState === 1) wt.send(msg);
}

/* Стар V-път (MECH §2): дупка + правило. Потокът на мъртвия до края на
   покритието C, после "0 от C+1" — заедно, не на сляпо. Служи и на
   close (преди старт / изключен прозорец), и на изтичането на прозореца,
   и на отказал resume. */
function releaseSeat(r, seat, kind) {
  kind = kind || "out";               // net §6.7: out | away
  const a = r.arch && r.arch.get(seat);
  let cov = -1;
  if (a) for (const t of a.keys()) if (t > cov) cov = t;
  // Седалка БЕЗ реален поток (ново поемане, което е угаснало): дупката
  // е от сегашния ръб, не от тик 0 — V от 0 би бил "кърпа на миналото"
  // и всеки LS би я прочел като desync. Правилото и без това важи там.
  // Net §6.7: in a rules room the seat's committed frontier says it
  // exactly (a seat cut at round start before any code: from 0).
  let from = cov >= 0 ? cov + 1 : r.maxT + 1;
  if (cov < 0 && cutOn(r)) from = Math.max(0, topOf(r, seat) + 1);
  // a seat back from a hole is its own from its BACK tick (seedTop), not
  // from its last archived code: the hole opens at its frontier
  else if (cutOn(r)) from = Math.max(from, topOf(r, seat) + 1);
  const codes = [];
  const last = cov >= 0 ? from - 1 : cov;   // codes are [from - len .. from - 1]
  const start = Math.max(0, last - 255);
  // Дупки вътре в прозореца (нефинализирани entria) се пълнят със 0 —
  // от общия запис са, не нагодени на клиента.
  for (let t = start; t <= last; t++) codes.push((a && a.get(t)) || 0);
  r.free = r.free || new Set();
  r.free.add(seat);
  spanOpen(r, seat, from, kind);      // напускането отваря нов интервал
  const msg = JSON.stringify({ t: "V", seat: seat, from: from, codes: codes, kind: kind });
  const self = r.players[seat];       // a cut seat hears {t:"cut"} instead
  for (const p of r.players)
    if (p !== null && p.readyState === 1 && !(kind === "away" && p === self)) p.send(msg);
  for (const wt of (r.watch || []))
    if (wt.readyState === 1) wt.send(msg);
  pushLog(r, { q: ++r.seq, t: "V+STREAM", от: "релето", седалка: seat,
               отТик: from, поток: codes.length });
  console.log("[stая " + r.code + "] място " + seat +
              " е свободно от тик " + from + " (поток " + codes.length +
              " кода) — играта продължава");
  return from;
}

/* ВРЕМЕВА ЛИНИЯ НА СЦЕНАТА. r.vac: седалка -> списък [от, до] интервали,
   в които мястото е било дупка (героят не стъпва на сцената); до = null
   значи дупката е все още отворена.
   Защо не се вади от архива: архивът помни КАКВИ кодове са минали, но не и
   ДАЛИ героят е бил на сцената, когато са минали. Единичното „from =
   последен запис + 1“ описва само ПОСЛЕДНАТА вакантност, а при повторно
   поет стол мястото е било дупка и ОТ нулата. Доказано от
   _v9-work/probe-scope.js: 178 от 420 общи тика с различен модел
   жив/мъртъв, първият от тик 0, при едни и същи входове. Затова списъкът
   се трума там, където вакантността реално се променя, и се предава
   целия (net-catchup.js го чете). */
// net §6.7: a span is [from, to, kindOut, kindIn, mid]: the kinds of its
// two ends (default out/in) and mid = [[tick, kind]] inside the hole
function spanOpen(r, seat, at, kind) {
  r.vac = r.vac || new Map();
  let list = r.vac.get(seat);
  if (!list) r.vac.set(seat, (list = []));
  if (list.length && list[list.length - 1][1] === null)
    return false;                     // дупката вече е отворена — не се удвоява
  list.push(kind && kind !== "out" ? [at, null, kind] : [at, null]);
  return true;
}
/* B0 T11: X-фронтът на седалка (r.top). -1 преди всичко. seedTop само го
   вдига — при предаване на седалка новият държач не може да праща X за
   тикове, които живите табла вече са стъпили. */
/* Net §6.7 (ruling): the LAG_CUT clock, cut and AWAY belong to a room made
   with proto >= 1 (rules or not). A legacy room (no proto) keeps the
   RESUME_MS pause: its clients do not know {t:"cut"}. */
const cutOn = (r) => (r.proto | 0) >= 1;
function topOf(r, seat) {
  r.top = r.top || new Map();
  return r.top.has(seat) ? r.top.get(seat) : -1;
}
function seedTop(r, seat, t) {
  if (!(r.cmds || cutOn(r)) || !Number.isInteger(t)) return;
  if (t > topOf(r, seat)) r.top.set(seat, t);
}

function spanClose(r, seat, at, kind) {
  const list = r.vac && r.vac.get(seat);
  if (!list || !list.length) return false;
  const last = list[list.length - 1];
  if (last[1] !== null) return false; // няма открита дупка за затваряне
  last[1] = at;
  if (kind && kind !== "in") { last[2] = last[2] || "out"; last[3] = kind; }
  return true;
}
// net §6.7: BACK after away is "back"; after out (or an away that became
// out at AWAY_MS) it is "in"
function backKind(r, seat) {
  const list = r.vac && r.vac.get(seat);
  const sp = list && list.length ? list[list.length - 1] : null;
  return sp && sp[1] === null && sp[2] === "away" && !(sp[4] && sp[4].length) ? "back" : "in";
}
/* Net §6.7: the code in ANY hole — closed [от, до) or still open [от, ...)
   — is 0 for everyone (a cut seat's socket may still send late codes).
   Правило 0 в ЗАТВОРЕНА дупка [от, до): там кодът на мястото Е 0 за ВСИЧКИ.
   Поемателят (нов или върнат) започва от C < до и праща свои кодове за
   тиковете преди общото възкресение. Таблата не чакат дупката (outAt) и
   прилагат кода само ако е кацнал ПРЕДИ тяхната стъпка — едно табло вижда
   кода, друго вижда 0 (_v9-work/probe-reseat.js, ~1 от 4: тик 326
   P0=0,0,2,0 ≠ P1=0,0,0,0). Героят е мъртъв, светът не се разцепва, но
   кадърът е различен. Релето е единственият път на входа и на архива, затова
   нулира тук: живите и опашката на бандъла получават една и съща нула. */
function zeroInHole(r, seat, m) {
  const list = r.vac && r.vac.get(seat);
  if (!list || !list.length) return;
  const inHole = (t) => {
    for (const sp of list)
      if (t >= sp[0] && (sp[1] === null || t < sp[1])) return true;
    return false;
  };
  if (m.t === "I" && Array.isArray(m.codes)) {
    for (let i = 0; i < m.codes.length; i++)
      if (m.codes[i] && inHole(m.tick + i)) m.codes[i] = 0;
  } else if (m.t === "F" && m.code && inHole(m.tick)) m.code = 0;
}

/* World-map Task 8 (R3): the relay's own command for a seat — the
   entrant's portalIn (ws.portal, set at its join from the via the relay
   checked), archived at `tick` and taken off the socket: it goes in once.
   A client never sends one (RELAY_ONLY below). */
const RELAY_ONLY = new Set(["portalIn"]);
const relayOnly = (c) => !!c && typeof c === "object" && RELAY_ONLY.has(c.k);
function relayCmd(r, tick, seat, ws) {
  const c = ws.portal;
  delete ws.portal;
  if (!c || !r.cmds) return null;
  let list = r.cmds.get(tick);
  if (!list) r.cmds.set(tick, (list = []));
  list.push([seat, c]);
  pushLog(r, { q: ++r.seq, t: "PORTAL", seat: seat, tk: tick, how: c.how });
  return c;
}

/* World-map Task 8: the entry modes that are no attack — no alert, not
   counted, no ATTACK_COOL (in or out). A seat with no mode is an attack,
   as before the modes. */
const NOT_ATTACK = new Set(["transit", "enter", "own"]);

function doStart(r) {
  if (r.lobbyTimer) { clearTimeout(r.lobbyTimer); r.lobbyTimer = null; }
  if (r.started) return;
  const live = r.players.filter((p) => p && p.readyState === 1);
  if (live.length < 1) return;
  r.started = true;
  // Task 8 fix round 4 (I2): a lobby seat's stall clock starts with the
  // round — a wait in the lobby is not a stall
  const t0 = Date.now();
  for (const p of live) { p.topAt = t0; p.seatAt = t0; }   // net §6.7: LAG_CUT too
  if (!r.hot) {
    r.N = live.length;
    r.players = live;
    live.forEach((pl, i) => pl.__idx = i);
  }
  /* HOT (Model E): броят на картата НЕ се свива до дошлите. Непоеманите
     места са обявени дупки от тик 0 (V без поток = правило, не кърпа).
     welcome ПЪРВИ, после V-тата: без създаден LS към V-а правилото би се
     изгубило, а то е единният източник на истина за празните седалки. */
  r.free = r.free || new Set();
  const holes = [];
  for (let s = 0; s < r.N; s++) {
    const p = r.players[s];
    if (p && p.readyState === 1) continue;
    r.players[s] = null;
    r.free.add(s);
    spanOpen(r, s, 0);                // горещо объявена дупка: от самото начало
    holes.push(s);
  }
  const outs = r.players.filter(Boolean);
  /* World-map Task 8 (R3): an entrant that came by a portal is placed
     inside it by the relay's portalIn on its in tick — here tick 0 of a
     fresh room; the welcome carries the tick-0 cmds to every seat. */
  for (const pl of outs) if (pl.portal) relayCmd(r, 0, pl.__idx, pl);
  const cmds0 = (r.cmds && r.cmds.get(0)) ? r.cmds.get(0).map((e) => [0, e[0], e[1]]) : undefined;
  outs.forEach((pl) =>
    pl.send(JSON.stringify({ t: "welcome", role: pl.__idx, seed: r.seed,
                             N: r.N, map: r.map || undefined,
                             mode: r.mode || undefined,          // спец §3.7
                             coolTicks: r.coolTicks || undefined, // old page only
                             worldOpts: r.worldOpts,              // net §6.8
                             plugins: r.plugins,
                             owned: r.owner ? true : undefined,  // I1: CID-owned maze
                             nick: pl.nick || "",
                             cmds: cmds0 })));
  for (const s of holes) {
    const msg = JSON.stringify({ t: "V", seat: s, from: 0, codes: [] });
    for (const q of outs) q.send(msg);
    for (const wt of (r.watch || []))
      if (wt.readyState === 1) wt.send(msg);
    pushLog(r, { q: ++r.seq, t: "V+DECL", seat: s });
  }
  console.log("[staya " + r.code + "] starta s " + outs.length + "/" + r.N +
              (r.hot ? " na kartata (hot, dupki ot 0)" : " na kartata"));
  // Task 9: the first steward (a closure the server sets on the room)
  if (typeof r.afterStart === "function") r.afterStart();
}

/* ЧЕСТЕН СПИСЪК (8 Nov 2026): сталинг стая рекламираше столове и
   наблюдение, а всяко влизане получаваше отказ — дупка в архива
   (играта е на сталинг). Долното е евтино ОГЛЕДАЛО на
   buildBundle-отказите върху архивите на живите седалки: свободните
   места не спират влизането (там важи нулата по правило, не потокът).
   Живот на решението = презареждането на списъка (2 s): стая, излязла
   от сталинг, се завръща в менюто сама. */
function joinFeasible(r) {
  const free = r.free || new Set();
  const arch = r.arch || new Map();
  for (let s = 0; s < r.N; s++) {
    if (free.has(s)) continue;
    const a = arch.get(s);
    if (!a || a.size === 0) return false;   // жив и мълчи = нищо за догонване
    const keys = Array.from(a.keys()).sort((x, y) => x - y);
    let c = 0;
    for (const k of keys) {
      if (k < c) continue;
      if (k === c) c++;
      else return false;                    // дупка = стал, не догонване
    }
  }
  return true;
}

// Необратим кратък етикет на CID за огледа (/debug): различава собствениците,
// без да издава самия CID, който е удостоверението за частната стая.
function cidTag(cid) {
  return crypto.createHash("sha256").update(String(cid)).digest("hex").slice(0, 8);
}

function startServer(port) {
  const ROOT = __dirname;
  // Admin Task 2: /debug and /drop need the admin password (Basic auth)
  // unless PAC_DEBUG_OPEN=1; read here so in-process tests can set it first
  const DEBUG_OPEN = Admin.debugOpen(process.env);
  const debugAllowed = (req) =>
    DEBUG_OPEN || Admin.passOk(Admin.basicPass(req.headers.authorization), ADMIN_PASS);
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url || "/", "http://x");
    let p = decodeURIComponent(u.pathname);

    // ---- лоби: списък на стаите (read-only; план A.1) ----
    if (p === "/rooms") {
      const list = [];
      for (const r of registry.values()) {
        /* Siege Task 18 (spec §7.2): a conquered maze of SIEGE_SEATS seats is
           public — listed awake or asleep, with its owner's label and the
           live seats that are not the owner's (the attackers) */
        /* world-map Task 12: every row names the room's map (a square's room
           is built on the square's form), so a page that enters or watches
           by code loads that map, not its URL's; none = the default */
        const mapOf = r.map ? { map: r.map } : {};
        if (r.sieged && ownedRec(r)) {
          list.push({ code: r.code, kind: "owned", owner: ownedRec(r).label,
                      attackers: r.sleeping ? 0 : attackersIn(r), ...mapOf });
          continue;
        }
        if (r.kind === "conquest") continue;   // частна: само за създателя (спец §3.5)
        const live = r.players.filter((q) => q && q.readyState === 1).length;
        if (!live) continue;
        const e = { code: r.code, name: r.name || r.code, host: r.host || "",
                    hid: r.hid || "",
                    players: live, N: r.N, ...mapOf,
                    state: r.started ? "тече" : "чака",
                    age: Math.round((Date.now() - (r.born || 0)) / 100) / 10 };
        if (r.started) {
          if (!joinFeasible(r)) { e.join = false; list.push(e); continue; }
          e.join = true;
          if (r.hot) {
            /* G2: в горещата стая лобито трябва да вижда КОИ места са свободни
               (обявените дупки от r.free), не само че липсват играчи — иначе
               изборът на стол насред рунда е сляп пад върху първата дупка.
               Седалка с пауза-прозорец (pending) не се предлага: тя още
               „принадлежи" на загиналия; заета от жив socket също не. */
            const holes = [];
            for (let s = 0; s < r.N; s++) {
              if (!r.free || !r.free.has(s)) continue;
              if (r.pending && r.pending.has(s)) continue;
              const q = r.players[s];
              if (q && q.readyState === 1) continue;
              holes.push(s);
            }
            if (holes.length) e.holes = holes;
          }
        }
        list.push(e);
      }
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8",
                           "Cache-Control": "no-store" });
      res.end(JSON.stringify(list));
      return;
    }

    // final fix 3: one code's map (an unlisted starter / grey square too)
    if (p === "/room-map") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8",
                           "Cache-Control": "no-store" });
      res.end(JSON.stringify(RoomMap.roomMapOf(u.searchParams.get("code"), { rooms: registry.rooms, grid })));
      return;
    }

    // ---- наблюдение (преди статичните файлове) ----
    if (p === "/debug" || p === "/drop") {
      if (!debugAllowed(req)) {
        res.writeHead(401, { "WWW-Authenticate": 'Basic realm="pac-admin"',
                             "Content-Type": "application/json; charset=utf-8",
                             "Cache-Control": "no-store" });
        res.end('{"error":"unauthorized"}');
        return;
      }
      const out = {};
      if (p === "/drop") {
        const code = (u.searchParams.get("room") || "DEFAULT").toUpperCase();
        const r = registry.get(code);
        if (!r) { res.writeHead(404); res.end('{"error":"няма такава стая"}'); return; }
        r.dropTo = Number(u.searchParams.get("to"));
        r.dropLeft = Math.max(0, Number(u.searchParams.get("n") || 0));
        out.ok = true; out.staya = code; out.dropTo = r.dropTo;
        out.dropLeft = r.dropLeft;
      } else {
        const only = u.searchParams.get("room");
        const dump = (r) => ({
          // the private maze's seed is not shown (spec §1.1: others do not see it)
          стая: r.code, seed: r.kind === "conquest" ? undefined : r.seed, N: r.N,
          // CID-ът е единственото удостоверение (foreign()), затова огледът
          // НЕ го показва: само етикет — 8 hex от sha256, необратим.
          kind: r.kind, mode: r.mode, rules: r.rules,
          owner: r.owner ? cidTag(r.owner) : undefined, ownedAt: r.ownedAt,
          ownerSeat: r.ownerSeat,
          дупка: { към: r.dropTo, остава: r.dropLeft },
          играчи: r.players.filter(Boolean).map((ws) => ({
            idx: ws.__idx, ник: ws.nick || "", готов: ws.readyState === 1,
            приети: ws.rx || 0, препратени: ws.tx || 0,
            изхвърлени_за_него: ws.dropFor || 0,
          })),
          // fix 2: the X archive (new-core rooms only)
          cmds: r.cmds ? { ticks: r.cmds.size, baseAt: r.baseAt } : undefined,
          // Task 9: the steward, the last accepted snap, the empty maze
          steward: r.rules ? r.stewardSeat : undefined,
          snap: r.snap ? { tick: r.snap.tick, at: r.snap.at, h: r.snap.h } : undefined,
          sleeping: r.rules ? !!r.sleeping : undefined,
          последниКадри: r.log.slice(-(Number(u.searchParams.get("n") || 40))),
        });
        out.стаи = Array.from(registry.values())
          .filter((r) => !only || r.code === only.toUpperCase()).map(dump);
        out.архив = archive.list();      // затворени стаи — за оглед ПОСЛЕ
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
  // SOLID split Task 1: the real clock and the event bus of this relay
  const clock = {
    now: () => Date.now(),
    setTimeout: (...a) => setTimeout(...a), clearTimeout: (t) => clearTimeout(t),
    setInterval: (...a) => setInterval(...a), clearInterval: (t) => clearInterval(t),
  };
  const events = new RelayEvents();
  // G4 (v9): регистри на ЗАКРИТИТЕ стаи (wipe/killRoom). Стар линк не трябва
  // мълчаливо да вдига НОВ свят върху освободения код: играчът по линка очаква
  // чуждия (завършил) лабиринт и без регистра би играл на нов seed, мислейки
  // че е заедно с други. `join` в прозореца ENDED_MS след закриване получава
  // отказ с причина; `create` със същия код прави нова стая както преди
  // (собственикът Я иска — това не е погрешен линк). PAC_ENDED_MS=0 връща
  // старото поведение за регресионните пускания.
  const ENDED_MS = Number(process.env.PAC_ENDED_MS == null ? 60000
                             : process.env.PAC_ENDED_MS);
  // the rooms by code, the closed ones (ENDED_MS) and Lobby v1's one room
  // per nick (a nick's new room closes its old one — overwrite, not refusal)
  const registry = new RoomRegistry({ endedMs: ENDED_MS, clock });
  // World-map Task 6: the storage controller (PAC_DATA; none = memory only)
  const store = openStore({ path: DATA_PATH || undefined, flushMs: WORLD_FLUSH_MS });
  /* World-map Task 9 (R12): the balances live here, in memory, and move
     synchronously; the store gets each move without waiting (the ledger) */
  const wallets = Wallet.createWallets(store, (pid) => (e) =>
    console.log("[свят] портфейл " + cidTag(pid) + ": записът не мина — " + e.message));
  // Б4: пръстен с ДВА капачета — брой стаи и общ размер в байове (PAC_ARCH,
  // PAC_ARCH_BYTES, четени горе във файла)
  const archive = new ArchiveRing({ maxRooms: ARCH_MAX, maxBytes: ARCH_BYTES });
  /* Task 8: the XC requests and the open O reports of a room hold timers;
     they die with the room (killRoom, wipe). */
  function clearRoomTimers(r) {
    endTransits(r);                   // world-map Task 9: the room ends (R14)
    if (r.xc) { for (const e of r.xc.values()) { clearTimeout(e.timer); clearTimeout(e.hold); } r.xc.clear(); }
    if (r.oRep) { for (const e of r.oRep.values()) clearTimeout(e.timer); r.oRep.clear(); }
    if (r.snapWait) { clearTimeout(r.snapWait.timer); r.snapWait = null; }
  }
  // a seat that plays now: a live socket, not a hole (a taker counts)
  const seatLive = (r, i) => {
    const p = r.players[i];
    return !!p && p.readyState === 1 &&
           !(r.free && r.free.has(i) && !(r.takers && r.takers.has(i)));
  };
  // net §6.3а: the owner's seat is never handed to another identity
  const reserved = (r, s, ws) => Number.isInteger(r.ownerSeat) && s === r.ownerSeat &&
                                 !!r.owner && ws.cid !== r.owner;
  // net §6.2: the carrier is the lowest live seat
  function carrierOf(r) {
    for (let i = 0; i < r.N; i++) if (seatLive(r, i)) return r.players[i];
    return null;
  }
  /* world-map final review: an XC's carrier is the lowest live seat that is
     not the command's target (e.target, relay-xc.cjs) — a target could hold
     its own truceOff back unstamped */
  function carrierFor(r, e) {
    for (let i = 0; i < r.N; i++) if (i !== e.target && seatLive(r, i)) return r.players[i];
    return null;
  }
  /* Fix round 1 (I3): the identity of each seat's last occupant, kept
     after its socket closed — an accepted owner outcome binds r.owner from
     here, so r.owner and r.ownerSeat always move together. */
  function noteSeatCid(r, seat, ws) {
    r.seatCid = r.seatCid || [];
    /* world-map Task 7: how the seat came in (ws.how, validated at its
       join); a new identity on the seat brings its own (none = unknown) */
    r.seatHow = r.seatHow || [];
    if (ws && (ws.viaJoin || r.seatCid[seat] !== ws.cid)) r.seatHow[seat] = ws.how;
    if (ws && ws.cid) r.seatCid[seat] = ws.cid;
    // Siege Task 18: the seat's label, the owned maze's owner label if it wins
    r.seatNick = r.seatNick || [];
    if (ws) r.seatNick[seat] = ws.nick || "";
    // world-map Task 9: a room this socket sat in may report its points once
    if (ws) (ws.stays || (ws.stays = new Set())).add(r.code);
    // world-map Task 9 (R14): a transit's seat taken by another identity
    // ends it; its own identity back on it (resume, BACK) is told again
    const t = (ws && r.transits) ? r.transits.get(seat) : null;
    if (t && t.cid !== ws.cid) endTransit(r, seat);
    else if (t) tellTransit(r, seat, ws);
  }
  // the carrier still holds the XC: its socket is the live seat it took it on
  const holds = (r, e) => !!e.cws && r.players[e.cws.__idx] === e.cws && seatLive(r, e.cws.__idx);
  function dropXC(r, e) {
    clearTimeout(e.timer); clearTimeout(e.hold);
    r.xc.delete(e.id);
    pushLog(r, { q: ++r.seq, t: "XC-", xc: e.id });
    if (e.from.readyState === 1) e.from.send(JSON.stringify({ t: "XC", id: e.id, ok: false }));
  }
  /* (re)hand every XC whose carrier is gone. Fix round 1 (I1): one carrier
     at a time, and a re-hand only after that carrier's seat is dead (a dead
     carrier comes back through catch-up, so it can never apply the id
     twice). An id past XC_TTL whose carrier died is dropped, not re-handed. */
  function carryXC(r) {
    if (!r.xc || !r.xc.size) return;
    for (const e of Array.from(r.xc.values())) {
      if (holds(r, e)) continue;
      if (e.late) { dropXC(r, e); continue; }
      const cw = carrierFor(r, e);
      // final review: the live target is alone — the relay stamps it
      if (!cw && e.target !== null && seatLive(r, e.target)) {
        selfStampXC(r, e, revivalTick(r, Date.now(), null).at, true);
        continue;
      }
      e.cws = cw;
      armXC(r, e, !!cw);
      holdXC(r, e, !!cw);
      if (cw) cw.send(JSON.stringify({ t: "XR", id: e.id, seat: e.seat, c: e.c, hold: XC_HOLD_MS }));
    }
  }
  /* world-map final review: the relay stamps the XC e itself at `tick`, as
     it stamps a portalIn (relayCmd): archived as the commander's seat's
     cmd, sent to the room (`send` false: it rides in a bundle built after) */
  function selfStampXC(r, e, tick, send) {
    let list = r.cmds.get(tick);
    if (!list) r.cmds.set(tick, (list = []));
    list.push([e.seat, e.c]);
    pushLog(r, { q: ++r.seq, t: "X", от: "релето", tk: tick, за: e.seat, xc: e.id });
    xcLanded(r, e, tick);
    if (send) sendX(r, tick, e.seat, e.c, null);
  }
  // what a stamped XC tells besides its X (one row per command kind)
  const XC_LANDED = {
    truceOff: (r, e, tick) => truceOffAt(r, e.target, tick),
  };
  // the XC e is stamped at `tick` (by its carrier or the relay): off the queue
  function xcLanded(r, e, tick) {
    clearTimeout(e.timer); clearTimeout(e.hold);
    r.xc.delete(e.id);
    const k = e.c && e.c.k;
    if (typeof k === "string" && Object.hasOwn(XC_LANDED, k)) XC_LANDED[k](r, e, tick);
  }
  /* Task 9 (dispatch ruling): XC_TTL runs only while a seat is live. No
     carrier = the clock stops (the timer is cleared); a carrier again = a
     full XC_TTL from then. Fix round 1 (I1): judged here only, on the
     relay's clock, and only for an id never stamped (a stamped id has left
     r.xc). An id a live carrier holds is not dropped under it; the id is
     dropped at the TTL only when no live carrier holds it. */
  function armXC(r, e, run) {
    if (!run) { clearTimeout(e.timer); e.timer = 0; return; }
    if (e.timer || e.late) return;
    e.timer = setTimeout(() => {
      e.timer = 0;
      if (!r.xc || r.xc.get(e.id) !== e) return;
      e.late = true;
      if (!holds(r, e)) dropXC(r, e);
    }, XC_TTL);
  }
  /* Siege answers В7: each hand of an XC to a live carrier (re)starts its
     hold; no carrier = no hold. When the hold fires and the id still waits
     unstamped, it is dropped — a later stamp finds no r.xc entry and goes
     nowhere. dropXC and the stamp clear it. */
  function holdXC(r, e, run) {
    clearTimeout(e.hold); e.hold = 0;
    if (!run) return;
    e.hold = setTimeout(() => {
      e.hold = 0;
      if (r.xc && r.xc.get(e.id) === e) dropXC(r, e);
    }, XC_HOLD_MS);
  }
  // Task 9: the steward (= the carrier) and the number of live seats
  function liveCount(r) {
    let n = 0;
    for (let i = 0; i < r.N; i++) if (seatLive(r, i)) n++;
    return n;
  }
  /* Task 9: the seats changed (a start, a seating, a leave, a close, a
     wake): a new steward or live count goes to the room; a new seat's
     socket (newWs) hears it in any case; then the XC queue is re-handed. */
  function seatsChanged(r, newWs) {
    if (registry.get(r.code) !== r) return;
    if (r.rules) {
      const c = carrierOf(r);
      const seat = c ? c.__idx : -1, live = liveCount(r);
      const msg = JSON.stringify({ t: "steward", seat: seat, live: live });
      if (r.stewardSeat !== seat || r.stewardLive !== live) {
        r.stewardSeat = seat; r.stewardLive = live;
        for (const p of r.players) if (p && p.readyState === 1) p.send(msg);
        for (const wt of (r.watch || [])) if (wt.readyState === 1) wt.send(msg);
        pushLog(r, { q: ++r.seq, t: "STEWARD", seat: seat, live: live });
      } else if (newWs && newWs.readyState === 1) newWs.send(msg);
    }
    carryXC(r);
    sendNames(r);                     // admin Task 4: the admin watchers' seat labels
  }
  const killRoom = (r, why) => {
    clearRoomTimers(r);
    // resume-прозорците угасват заедно със стаята — иначе таймерите биха
    // дръпнали keepalive/V към мъртва стая
    if (r.pending) {
      for (const pd of r.pending.values()) {
        clearInterval(pd.iv);
        clearTimeout(pd.timer);
      }
      r.pending = new Map();
    }
    registry.delete(r.code);
    registry.markEnded(r.code, { seed: r.seed });
    registry.dropRoomNicks(r.code);
    const doomed = r.players.slice();
    r.players = [];
    for (const wt of (r.watch || [])) { try { wt.close(); } catch (e) {} }
    r.watch = [];
    for (const p of doomed) {
      if (!p) continue;           // HOT стая: празните седалки са null (иначе релето пада)
      p.room = null;              // close handler-ът да не пипа затворена стая
      if (p.readyState === 1) {
        try { p.send(JSON.stringify({ t: "roomGone", room: r.code, why: why })); }
        catch (e) {}
        try { p.close(); } catch (e) {}
      }
    }
    archive.push({ стая: r.code, seed: r.kind === "conquest" ? undefined : r.seed,
               затворена: true, причина: why,
               кадри: r.log.slice(-120) });
    console.log("[staya " + r.code + "] закрита: " + why);
    // Siege Task 18: a conquered maze is never gone — it sleeps again on
    // its record (the players heard roomGone; the maze stays the owner's)
    reviveOwned(r);
  };

  const MAZES = __dirname + "/mazes";
  // Сензор за карта: стаята декларира картата при create/join. Bundle-ът
  // строи референтния свят ВЪРХУ нея — без това snapshot-ите на фиксирани
  // карти се смятаха срещу default генератор (грешен свят по жиците).
  // Липсващ файл = отказ с причина, не гадане (фалшивият свят е по-лош
  // от менюто). Празна декларация = генератор (старото поведение).
  // maps-are-data: a room with rules (the new core) is always on a map — an
  // empty declaration is the default map (src/config/maps.json), a WxH
  // declaration (the generator, gone) is refused like a missing file.
  const rulesMapOf = (mp) => {
    // review M7: the page's name rule (src/config/maps.json names) is
    // tools/maps.cjs's — a name the page loads, the relay loads
    try { return { layout: Maps.loadMap(mp || Maps.MAPS.default) }; }
    catch (e) { return null; }
  };
  const geoOf = (mp) => rulesMapOf(mp) || {};
  const oldMapOf = (r) => {
    const mp = r.map || "";
    if (!mp) return {};
    const d = /^(\d{1,3})x(\d{1,3})$/.exec(mp);
    if (d) return { cols: +d[1], rows: +d[2] };
    if (!/^[a-z0-9][a-z0-9._-]{0,31}$/.test(mp)) return {};
    const file = (/\.(txt|lay)$/.test(mp)) ? mp : mp + ".txt";
    // the old core knows no T: the map's towers go to it as o (tools/maps.cjs)
    try { return { layout: Maps.oldCoreText(Maps.stripBom(fs.readFileSync(MAZES + "/" + file, "utf8"))) }; }
    catch (e) { return null; }
  };
  const mapOnlyOf = (r) => (r.rules ? rulesMapOf(r.map) : oldMapOf(r));
  // Фаза A (спец §3.7): режимът пътува със стаята като картата — и coolTicks
  // с него. Само когато са зададени: класическата стая дава СЪЩИТЕ опции.
  // Net §6.8: that is the old page's room only. A room with rules carries
  // worldOpts and plugin ids on r (buildBundle reads the envelope there);
  // here it adds only the plugin objects of its set (pluginSet).
  const mapOptsOf = (r) => {
    const mo = mapOnlyOf(r);
    if (mo === null) return null;
    if (r.rules) { mo.pluginSet = r.pluginSet; return mo; }
    if (r.mode) mo.mode = r.mode;
    if (r.coolTicks) mo.coolTicks = r.coolTicks;
    return mo;
  };
  // the catch-up bundle; a rules room's bundle also carries the room kind
  // (mode, as its welcome does) next to the envelope
  const bundleOf = (r, mo) => {
    const b = Catchup.buildBundle(r, coreOf(r), mo);
    if (b.ok && r.rules && r.mode) b.msg.mode = r.mode;
    return b;
  };

  /* Task 9 (was B0 final fix 2a + 3, from the owner's ownedSnap): an
     accepted steward snap {at, wtick, h, data} becomes the room's base AT
     THE NET TICK AFTER IT (r.base, r.baseAt = at; r.baseTick = the world's
     own tick, which steps only in play/cool): every later bundle (resume /
     BACK / watcher / wake) rebuilds from it. Only when the relay can stand
     on it: it is not older than the base it replaces, and the archive of
     every seated seat already covers [0, at) (so C >= baseAt). Then the
     cmds below baseAt are pruned: no bundle starts below it any more. (The
     snap's restore and hash were checked when it arrived.) */
  function moveBase(r, s) {
    if (!r.rules || !r.cmds || !s || !Number.isInteger(s.at)) return false;
    if (Number.isInteger(r.baseAt) && s.at < r.baseAt) return false;
    for (let i = 0; i < r.N; i++) {
      if (r.free && r.free.has(i)) continue;
      const a = r.arch && r.arch.get(i);
      if (!a) return false;
      let mx = -1;
      for (const k of a.keys()) if (k > mx) mx = k;
      if (mx + 1 < s.at) return false;
    }
    r.base = s.data;
    r.baseAt = s.at;
    r.baseTick = s.wtick;
    for (const t of Array.from(r.cmds.keys())) if (t < s.at) r.cmds.delete(t);
    pushLog(r, { q: ++r.seq, t: "BASE", tick: s.wtick, hash: s.h >>> 0, at: s.at });
    return true;
  }
  // Task 9: a seat's hash for a tick (H, or O.h) — what a snap is checked against
  function noteH(r, seat, tick, h) {
    if (!r.rules || !Number.isInteger(tick) || tick < 0 || typeof h !== "number") return;
    r.hrec = r.hrec || new Map();
    let e = r.hrec.get(tick);
    if (!e) {
      r.hrec.set(tick, (e = new Map()));
      while (r.hrec.size > HREC_MAX) r.hrec.delete(r.hrec.keys().next().value);
    }
    e.set(seat, h >>> 0);
    if (r.snapWait && r.snapWait.tick === tick) judgeSnap(r, false);
  }
  // Task 9: the waiting snap against the other live seats' hashes. final =
  // O_WAIT passed: a seat still silent no longer holds it back
  function judgeSnap(r, final) {
    const sw = r.snapWait;
    if (!sw || registry.get(r.code) !== r) return;
    const e = r.hrec && r.hrec.get(sw.tick);
    let others = 0, heard = 0, agree = false, differ = false;
    for (let i = 0; i < r.N; i++) {
      if (i === sw.seat || !seatLive(r, i)) continue;
      others++;
      const v = e && e.get(i);
      if (v === undefined) continue;
      heard++;
      if (v === sw.h) agree = true; else differ = true;
    }
    let verdict = "";
    if (agree || others === 0) verdict = "ok";
    else if (heard === others) verdict = "mismatch";
    else if (final) verdict = differ ? "mismatch" : "unverified";
    if (!verdict) return;
    clearTimeout(sw.timer);
    r.snapWait = null;
    if (verdict === "ok") acceptSnap(r, sw);
    else refuseSnap(r, sw.ws, verdict, sw.tick);
  }
  function refuseSnap(r, ws, why, tick) {
    if (r) pushLog(r, { q: ++r.seq, t: "SNAP-", tick: tick, why: why });
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: "snapRefused", why: why }));
  }
  function acceptSnap(r, sw) {
    const s = { tick: sw.tick, at: sw.tick + 1, wtick: sw.wtick, h: sw.h, data: sw.data };
    if (!moveBase(r, s)) { refuseSnap(r, sw.ws, "base", sw.tick); return; }
    r.snap = s;
    pushLog(r, { q: ++r.seq, t: "SNAP", tick: s.tick, hash: s.h, wtick: s.wtick });
    // the private maze's owner keeps it for the next MY MAZE (spec §3.6):
    // only an owned world, the page restores it as one (loop.js fromSnap)
    const own = ownedRec(r);
    if (own && own.seed === r.seed && sw.mode === "owned") {
      own.snap = { tick: s.wtick, hash: s.h, data: s.data };
      saveRec(own);   // world-map Task 6: the record goes to the store
    }
    r.snapMode = sw.mode;
    /* Siege Task 18 fix round 1 (I1): the owner's win snap turns its live
       1-seat room into the maze's owned room at once (siegeNow). */
    if (r.kind === "conquest" && !r.sieged && own && own.code === r.code && own.rules &&
        Number.isInteger(r.ownedAt) && s.tick >= r.ownedAt && sw.ws && sw.ws.cid === r.owner &&
        r.players[sw.ws.idx] === sw.ws && sw.ws.idx === own.ownerSeat &&
        r.players.every((p, i) => i === sw.ws.idx || !seatLive(r, i)))
      siegeNow(r, own, s, sw.ws);
  }
  /* Siege Task 18 fix round 1 (I1, spec §7.2): a won maze is an owned maze
     while its owner is still in it. The room of the record is built from
     the win snap itself (buildOwnedRoom(rec, live): restored into
     SIEGE_SEATS heroes and grown, the clock kept) and replaces the live
     1-seat room under the same code; the owner wakes it at once (wakeRoom:
     a fresh seat bundle at the snap's net tick, ownerSeat). The page takes
     the bundle as any wake (relay-net onSeatBundle -> resume): the same
     win world, 8 seats, the win screen and COMMAND unchanged. The room is
     sieged: listed in /rooms, open to attackers, alerts on. Frames the old
     lock already sent are dropped until the new lock's preload I at the
     bundle's tick (ws.swapFrom). */
  // final review m1 (M-new-2): the swap guard lives only until this
  // socket's next seat bundle, its leave or its close
  function endSwap(ws) { delete ws.swapFrom; delete ws.swapUntil; }
  function siegeNow(r, rec, s, ws) {
    const nr = buildOwnedRoom(rec, s);
    if (!nr) return;
    clearRoomTimers(r);
    if (r.lobbyTimer) { clearTimeout(r.lobbyTimer); r.lobbyTimer = null; }
    if (r.pending) {
      for (const pd of r.pending.values()) { clearInterval(pd.iv); clearTimeout(pd.timer); }
      r.pending = new Map();
    }
    nr.watch = (r.watch || []).filter((wt) => wt.readyState === 1);
    for (const wt of nr.watch) wt.room = nr;
    r.watch = [];
    r.players[ws.idx] = null;
    ws.room = null; ws.idx = -1;
    registry.set(r.code, nr);
    registry.clearEnded(r.code);
    pushLog(r, { q: ++r.seq, t: "SIEGE", at: nr.snap.at });
    wakeRoom(nr, ws, ws.nick);
    if (ws.room !== nr) return;
    ws.swapFrom = nr.snap.at;
    ws.swapUntil = Date.now() + SWAP_MS;
    console.log("[stая " + r.code + "] спечелена → завладян лабиринт с " + SIEGE_SEATS +
                " места (тик " + nr.snap.at + ")");
  }
  /* Task 9: {t:"snap", tick, h, data} from the steward. Not the steward of
     a started rules room -> "not steward"; malformed (tick not an integer
     >= 0, h not a number, data not an object) -> dropped silently; JSON of
     data > SNAP_MAX -> "too big"; data that does not restore (the room's
     map and rules) to a world with wireHash h -> "mismatch". Then judged
     against the other live seats (judgeSnap); a new snap replaces a
     waiting one. */
  function onSnap(ws, m) {
    const r = ws.room;
    if (!(r && registry.get(r.code) === r && r.rules && r.started && !r.sleeping &&
          !ws.watch && ws.idx >= 0 && r.players[ws.idx] === ws && carrierOf(r) === ws)) {
      refuseSnap(r && registry.get(r.code) === r ? r : null, ws, "not steward", m && m.tick);
      return;
    }
    if (!Number.isInteger(m.tick) || m.tick < 0 || typeof m.h !== "number" ||
        m.data === null || typeof m.data !== "object") return;
    if (JSON.stringify(m.data).length > SNAP_MAX) { refuseSnap(r, ws, "too big", m.tick); return; }
    const mo = mapOptsOf(r);
    let w = null;
    if (mo !== null) try {
      // spread, as catch-up and the page merge worldOpts (net §6.8)
      const o = { ...(r.worldOpts || {}), plugins: r.pluginSet, seed: r.seed >>> 0, nHeroes: r.N };
      if (mo.layout) o.layout = mo.layout;
      if (mo.cols) { o.cols = mo.cols; o.rows = mo.rows; }
      w = NewCore.createWorld(o);
      w.restore(m.data);
      // net §6.3: the hash is the page's wireHash (plugin layers in)
      if ((w.wireHash() >>> 0) !== (m.h >>> 0)) w = null;
    } catch (e) { w = null; }
    if (!w) { refuseSnap(r, ws, "mismatch", m.tick); return; }
    if (r.snapWait) { clearTimeout(r.snapWait.timer); r.snapWait = null; }
    const sw = { ws: ws, seat: ws.idx, tick: m.tick, h: m.h >>> 0, data: m.data,
                 wtick: w.tick, mode: w.mode, timer: 0 };
    r.snapWait = sw;
    sw.timer = setTimeout(() => { if (r.snapWait === sw) judgeSnap(r, true); }, O_WAIT);
    judgeSnap(r, false);
  }
  /* Task 9 (net §6.8): the empty maze. A rules room (not a private
     conquest maze) whose last seat left sleeps on its last accepted snap;
     without one it is forgotten as before. */
  const canSleep = (r) => !!(r.rules && r.hot && r.started && r.snap &&
                             (r.kind !== "conquest" || (r.sieged && r.N === SIEGE_SEATS && ownedRec(r) && r.snapMode === "owned")));
  function sleepRoom(r) {
    if (r.oRep) { for (const e of r.oRep.values()) clearTimeout(e.timer); r.oRep.clear(); }
    if (r.snapWait) { clearTimeout(r.snapWait.timer); r.snapWait = null; }
    if (r.pending) {
      for (const pd of r.pending.values()) { clearInterval(pd.iv); clearTimeout(pd.timer); }
      r.pending = new Map();
    }
    endTransits(r);                   // world-map Task 9 (R14)
    r.sleeping = true;
    r.sleptAt = Date.now();
    seatsChanged(r);                  // steward -1; the XC clocks stop
    pushLog(r, { q: ++r.seq, t: "SLEEP", at: r.snap.at });
    console.log("[stая " + r.code + "] празна → спи на снимката (тик " + r.snap.at + ")");
    // (a conquered maze is not evicted: it lives on its record, spec §7.2)
    const sleepers = Array.from(registry.values()).filter((q) => q.sleeping && !ownedRec(q));
    if (sleepers.length > SLEEP_MAX) {
      sleepers.sort((x, y) => x.sleptAt - y.sleptAt);
      killRoom(sleepers[0], "твърде много празни лабиринти");
    }
  }
  /* Net §6.7: room helpers shared by close, leave and the AWAY_MS expiry. */
  const allGone = (r) => r.players.every((p) => !p || p.readyState !== 1);
  function wipeRoom(r) {
    clearRoomTimers(r);
    if (r.pending) {
      for (const pd of r.pending.values()) { clearInterval(pd.iv); clearTimeout(pd.timer); }
      r.pending = new Map();
    }
    registry.delete(r.code);
    registry.markEnded(r.code, { seed: r.seed });
    for (const wt of (r.watch || [])) { try { wt.close(); } catch (e) {} }
    r.watch = [];
    registry.dropRoomNicks(r.code);
    // Запаметяваме огледа: иначе след като затворя браузерите, няма какво
    // да чета, а точно тогава ми трябва (кое отиде и кое не).
    archive.push({ стая: r.code, seed: r.kind === "conquest" ? undefined : r.seed,
               затворена: true, кадри: r.log.slice(-120) });
    console.log("[staya " + r.code + "] prazna → zabravena");
  }
  // Task 9: the last seat gone: a room with a snap sleeps, else forgotten
  /* Siege Task 18 (spec §7.2): a conquered maze is never wiped when empty.
     A room of SIEGE_SEATS seats with a snap sleeps on it as any maze; any
     other (the 1-seat room of the win, no snap yet) is wiped and sleeps
     again built from its record. */
  const restRoom = (r) => {
    if (canSleep(r)) sleepRoom(r);
    else { wipeRoom(r); reviveOwned(r); }
  };
  /* Net §6.7: the seat `s` is cut — away from its frontier. The hole opens
     there (V kind "away"); the seat hears {t:"cut", from} on its own socket,
     which stays open: its late codes are forwarded as 0 (zeroInHole), and it
     may come back with resume (BACK kind "back"). After AWAY_MS the away
     becomes out. */
  function cutSeat(r, s) {
    const ws = r.players[s];
    r.pending = r.pending || new Map();
    const old = r.pending.get(s);
    if (old) { clearInterval(old.iv); clearTimeout(old.timer); r.pending.delete(s); }
    const from = releaseSeat(r, s, "away");
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: "cut", from: from }));
    const pd = { cut: true, quiet: true, iv: 0, timer: 0, release: null,
                 cid: (ws && ws.cid) || "" };
    pd.release = () => expireAway(r, s, pd);
    pd.timer = setTimeout(pd.release, AWAY_MS);
    r.pending.set(s, pd);
    seatsChanged(r);
    pushLog(r, { q: ++r.seq, t: "CUT", seat: s, from: from, ms: AWAY_MS });
    console.log("[stая " + r.code + "] седалка " + s + " изостана — cut от тик " +
                from + " (away " + (AWAY_MS / 1000) + " s)");
  }
  // Net §6.7: an away seat that did not come back is out at a common tick
  function expireAway(r, s, pd, dead = null) {
    if (registry.get(r.code) !== r || !r.pending || r.pending.get(s) !== pd) return;
    r.pending.delete(s);
    clearInterval(pd.iv);
    clearTimeout(pd.timer);
    const at = revivalTick(r, Date.now()).at;
    const list = r.vac && r.vac.get(s);
    const sp = list && list.length ? list[list.length - 1] : null;
    if (sp && sp[1] === null) {
      if (!sp[2]) sp[2] = "away";
      if (sp.length < 4) sp[3] = "in";
      (sp[4] = sp[4] || []).push([at, "out"]);
    }
    const msg = JSON.stringify({ t: "V", seat: s, from: at, kind: "out", codes: [] });
    for (let i = 0; i < r.N; i++) {
      const p = r.players[i];
      if (i === s || !p || p.readyState !== 1) continue;
      if (r.free && r.free.has(i) && !(r.takers && r.takers.has(i))) continue;
      p.send(msg);
    }
    for (const wt of (r.watch || [])) if (wt.readyState === 1) wt.send(msg);
    const z = r.players[s];
    r.players[s] = null;
    endTransit(r, s);                 // world-map Task 9: out, the transit left
    if (z) { try { z.terminate(); } catch (e) {} }
    seatsChanged(r);
    // Siege Task 18: out = dead; В4: the hero dies now (the seat
    // expired), so the cool counts from now; the owner is cooled only
    // with attackers in (a peaceful drop never cooled it). A cut seat that
    // leaves with dead (its page saw the death) counts from the death and
    // is cooled as died, as a plain leave with dead is
    coolSeat(r, pd.cid, dead === null ? Date.now() : Date.now() - dead,
             dead !== null || !!attackersIn(r), s);
    pushLog(r, { q: ++r.seq, t: "OUT", seat: s, from: at });
    console.log("[stая " + r.code + "] седалка " + s + " away → out от тик " + at);
    if (allGone(r) && r.pending.size === 0) restRoom(r);
  }
  /* Net §6.7: the LAG_CUT clock. eff(X) = min(top X, top Y + D for every
     other seat Y) is how far X can step; lead = the furthest. r.leadAt
     remembers when lead first reached each tick. A seat s holds the lead
     back once lead reached top s + D; after LAG_CUT of that (counted from
     its seating and its last peer pause, a hidden tab being paused up to
     HOLD_MS) it is cut. */
  function lagSweep(r, now) {
    if (!cutOn(r) || !r.started || r.sleeping || LAG_CUT <= 0) return;
    const S = [];
    // (a taker waiting for its first input is not a seat yet: its top is
    // a seed, and its code is 0 by rule until BACK)
    for (let i = 0; i < r.N; i++)
      if (r.players[i] && !(r.free && r.free.has(i)) && !(r.takers && r.takers.has(i))) S.push(i);
    if (S.length < 2) return;
    let lead = -Infinity, low = Infinity;
    for (const x of S) {
      let e = topOf(r, x);
      for (const y of S) if (y !== x) e = Math.min(e, topOf(r, y) + DLY);
      if (e > lead) lead = e;
      if (topOf(r, x) + DLY < low) low = topOf(r, x) + DLY;
    }
    r.leadAt = r.leadAt || new Map();
    for (const k of Array.from(r.leadAt.keys())) if (k > lead || k < low) r.leadAt.delete(k);
    const start = r.lead === undefined || r.lead > lead ? Math.max(low, lead) : r.lead + 1;
    for (let t = Math.max(start, low); t <= lead; t++) if (!r.leadAt.has(t)) r.leadAt.set(t, now);
    r.lead = lead;
    for (const s of S) {
      const p = r.players[s];
      if (!p || p.readyState !== 1 || (r.pending && r.pending.has(s))) continue;
      const at = r.leadAt.get(topOf(r, s) + DLY);
      if (at === undefined) continue;
      if ((p.pausedUntil || 0) > now && now - (p.pauseSince || now) < HOLD_MS) continue;
      if (now - Math.max(at, p.seatAt || 0, p.pausedUntil || 0) >= LAG_CUT) cutSeat(r, s);
    }
  }
  const lagIv = setInterval(() => {
    const now = Date.now();
    for (const r of registry.values()) lagSweep(r, now);
  }, 10);
  if (lagIv.unref) lagIv.unref();
  /* Task 3: the admin room list — one timer per relay over the admin
     sockets that have not joined a room; cleared when the server closes */
  const adminH = { std: STD_RULES_HEX,
                   live: (r) => r.players.filter((q) => q && q.readyState === 1).length,
                   ownedLabel: (r) => (r.sieged && ownedRec(r) ? ownedRec(r).label : null) };
  const adminListOut = () => JSON.stringify({ t: "adminRooms",
    rooms: Array.from(registry.values()).map((r) => Admin.adminRow(r, adminH)) });
  const adminListening = (c) => c.admin && !c.room && c.readyState === 1;
  const adminSend = (c, out) => { if (adminListening(c)) c.send(out || adminListOut()); };
  const adminIv = setInterval(() => {
    const listening = Array.from(wss.clients).filter(adminListening);
    if (!listening.length) return;
    const out = adminListOut();
    for (const c of listening) adminSend(c, out);
  }, ADMIN_LIST_MS);
  if (adminIv.unref) adminIv.unref();
  srv.on("close", () => clearInterval(adminIv));
  /* Task 9 (net §6.8): the first entry into a sleeping room. A fresh
     archive starts at the snap's next tick `at`: the entrant's hole is
     [0, at) (its hero comes in at at), every other seat is a hole from at;
     the bundle is the snap itself (T0 = C = at, fresh: the relay's top is
     at - 1). The owner gets its seat back; anybody else the lowest seat
     that is not reserved. Then the steward and the XC queue (in arrival
     order) go to the entrant. */
  /* Task 19 fix round 1 (net §6.4.5, §6.8; siege §7.3): the watcher of an
     empty maze (the commander from the lobby's WATCH) sees it standing on
     its snap. The bundle is the snap itself: T0 = C = at, no tail, no open
     seat, no line, no cmds — the watcher's feed has nothing to run, so its
     world stands still, and the room stays asleep (nothing here touches
     its archive, clock or queue). It is built on a shim room (the woken
     entrant's shape: a hole [0, at), the same base) so the world, map and
     plugin envelope come out exactly as the wake bundle's; then the
     entrant's parts are dropped. The wake later sends the watchers the
     wake bundle as before, and the page restarts from it. */
  function sleepBundleOf(r, mo) {
    const sn = r.snap, at = sn && sn.at;
    if (!Number.isInteger(at) || at < 1) return { ok: false, why: "без снимка" };
    const shim = { seed: r.seed, N: r.N, worldOpts: r.worldOpts, plugins: r.plugins,
                   rules: r.rules, mode: r.mode, base: sn.data, baseAt: at, baseTick: sn.wtick,
                   arch: new Map(), free: new Set(), cmds: new Map(), vac: new Map() };
    shim.vac.set(0, [[0, at]]);
    for (let i = 1; i < r.N; i++) shim.free.add(i);
    const b = bundleOf(shim, mo);
    if (!b.ok) return b;
    b.msg.tail = b.msg.tail.map(() => []);
    b.msg.out = []; b.msg.tl = []; b.msg.hs = []; b.msg.cmds = [];
    b.msg.asleep = 1;
    return b;
  }
  function wakeRoom(r, ws, nick) {
    endSwap(ws);                          // final review m1: a new lock
    const sn = r.snap, at = sn.at;
    let seat = -1;
    if (Number.isInteger(r.ownerSeat) && r.owner && ws.cid === r.owner) seat = r.ownerSeat;
    else for (let i = 0; i < r.N; i++) if (!reserved(r, i, ws)) { seat = i; break; }
    if (seat < 0) { ws.send(JSON.stringify({ t: "full", runд: false })); return; }
    const mo = mapOptsOf(r);
    if (mo === null) { refuseC(ws, "refused.noMap", { map: r.map }); return; }
    r.arch = new Map(); r.vac = new Map(); r.cmds = new Map(); r.top = new Map();
    r.takers = new Map(); r.pending = new Map(); r.oRep = new Map(); r.oDone = new Map();
    r.hrec = new Map(); r.free = new Set(); r.players = new Array(r.N).fill(null);
    r.leadAt = new Map(); r.lead = undefined;      // net §6.7: a fresh clock
    for (let i = 0; i < r.N; i++) {
      if (i === seat) { r.vac.set(i, [[0, at]]); continue; }
      r.free.add(i);
      r.vac.set(i, [[at, null]]);
    }
    r.maxT = at; r.base = sn.data; r.baseAt = at; r.baseTick = sn.wtick;
    r.players[seat] = ws;
    ws.nick = nick; ws.room = r; ws.idx = seat; ws.__idx = seat;
    ws.rx = 0; ws.tx = 0; ws.dropFor = 0;
    // world-map Task 8 (R3): the portalIn at the wake tick (in the bundle)
    relayCmd(r, at, seat, ws);
    // final review: a queued XC that targets the entrant's seat is never
    // its to carry — the relay stamps it at the wake tick (in the bundle)
    if (r.xc) for (const e of Array.from(r.xc.values()))
      if (!e.late && e.target === seat) selfStampXC(r, e, at, false);
    const b = bundleOf(r, mo);
    if (!b.ok) {
      r.players[seat] = null; ws.room = null; ws.idx = -1;
      r.free.add(seat); r.vac.set(seat, [[at, null]]);
      pushLog(r, { q: ++r.seq, t: "C", refused: b.why });
      console.log("[stая " + r.code + "] събуждане: отказ — " + b.why);
      refuseC(ws, "refused.archive");
      return;
    }
    r.sleeping = false;
    noteSeatCid(r, seat, ws);
    seedTop(r, seat, at - 1);
    noteFrom(r, ws, at);
    const wm = JSON.stringify(b.msg);
    b.msg.seat = seat; b.msg.resumeAt = at; b.msg.fresh = 1;
    /* Fix round 1 (net §6.4.5): the queued XC ride in the wake bundle as
       carry [{id, seat, c}] in arrival order, handed to the entrant here.
       It stamps them at `at` before its first I frame; an XR after the
       bundle would reach it behind that frame and land at at + D. */
    const carry = [];
    if (r.xc) for (const e of r.xc.values()) {
      if (e.late || holds(r, e)) continue;   // late: carryXC drops it below
      e.cws = ws;
      armXC(r, e, true);
      holdXC(r, e, true);
      carry.push({ id: e.id, seat: e.seat, c: e.c, hold: XC_HOLD_MS });
    }
    if (carry.length) b.msg.carry = carry;
    ws.send(JSON.stringify(b.msg));
    if (r.owner && ws.cid === r.owner) ws.send(JSON.stringify({ t: "owned", tick: r.ownedAt }));
    for (let s = 0; s < r.N; s++)
      if (s !== seat) ws.send(JSON.stringify({ t: "V", seat: s, from: at, codes: [] }));
    for (const wt of (r.watch || [])) if (wt.readyState === 1) wt.send(wm);
    pushLog(r, { q: ++r.seq, t: "WAKE", seat: seat, at: at, wtick: sn.wtick });
    console.log("[stая " + r.code + "] събуждане: седалка " + seat + " от снимката (тик " + at + ")");
    seatsChanged(r, ws);
  }

  /* World-map Task 6: НАЧАЛНИЯТ ЛАБИРИНТ е квадрат от световната мрежа
     (relay-world.cjs). {t:"home"} поставя CID-а (grid.place: същият
     квадрат, докато го държи); семето, кодът и формата са на квадрата.
     Мрежата, записите и познатите квадрати минават през контролера
     (relay-store.cjs): всяка промяна се праща без чакане (играта никога
     не чака диска); при старт всичко се зарежда преди listen. */
  const cellOf = (x, y) => x + "," + y;
  let grid = null;            // set before listen (startup below)
  const homeSq = (cid) => cid ? grid.homeOf(cid) : null;
  const storeErr = (what) => (e) =>
    console.log("[свят] запис в хранилището (" + what + ") не мина — " + e.message);
  // every grid change goes to putSquare
  const saveGrid = () => {
    for (const sq of grid.changed()) store.putSquare(sq).catch(storeErr("квадрат " + cellOf(sq.x, sq.y)));
  };
  /* Known squares: CID -> ["x,y", ...] (the map's lit cells), kept in the
     store; a freed square leaves every list (R13). */
  const known = new Map();
  const addKnown = (cid, x, y) => {
    const l = known.get(cid) || [], c = cellOf(x, y);
    if (l.includes(c)) return;
    l.push(c);
    known.set(cid, l);
    store.putKnown(cid, l.slice()).catch(storeErr("познати на " + cidTag(cid)));
  };
  const forgetCell = (x, y) => {
    const c = cellOf(x, y);
    for (const [cid, l] of known) {
      const i = l.indexOf(c);
      if (i < 0) continue;
      l.splice(i, 1);
      store.putKnown(cid, l.slice()).catch(storeErr("познати на " + cidTag(cid)));
    }
  };
  // the CID's home square (placed now when it has none), saved and known
  const placeHome = (cid) => {
    const sq = grid.place(cid);
    saveGrid();
    addKnown(cid, sq.x, sq.y);
    return sq;
  };
  /* СОБСТВЕНОСТ (спец §3.6, final review I1; siege Task 18, spec §7.2).
     Ownership is by MAZE: mazes = code -> record of the conquered maze
     {code, cid, ownerSeat, seed, ownedAt, ownedHash, snap, rules, plugins,
     pluginSet, baseOpts, ghosts, map, label, x, y}. World-map Task 6: a
     record sits on its square (x, y; recCell = cell -> its code); one CID
     may own many squares (it takes them by an owner outcome). The CID's MY
     MAZE is the record on its home square. The record outlives every room
     of its code: an empty owned maze sleeps on it. */
  const mazes = new Map();    // code -> record
  const recCell = new Map();  // "x,y" -> code of the record on that square
  const recAt = (sq) => sq ? mazes.get(recCell.get(cellOf(sq.x, sq.y))) || null : null;
  const ownedBy = (cid) => {
    const rec = recAt(homeSq(cid));
    return rec && rec.cid === cid ? rec : null;
  };
  // the stored copy of a record: pluginSet holds functions (rebuilt on load)
  const recToStore = (rec) => {
    const o = Object.assign({}, rec);
    delete o.pluginSet;
    return o;
  };
  const saveRec = (rec) => store.putRecord(recToStore(rec)).catch(storeErr("запис " + rec.code));
  const putRec = (rec) => {
    mazes.set(rec.code, rec);
    if (onSquare(rec)) recCell.set(cellOf(rec.x, rec.y), rec.code);
    saveRec(rec);
    for (const old of trimRecords(mazes, RelayNumbers.HOME_MAX))
      store.dropRecord(old.code).catch(storeErr("изтриване " + old.code));
  };
  const dropRec = (rec) => {
    if (mazes.get(rec.code) === rec) mazes.delete(rec.code);
    if (onSquare(rec) && recCell.get(cellOf(rec.x, rec.y)) === rec.code)
      recCell.delete(cellOf(rec.x, rec.y));
    store.dropRecord(rec.code).catch(storeErr("изтриване " + rec.code));
  };
  /* Кодът MAZE-xxxxxxxx (fnv1a на CID-а) е старият код на MY MAZE (същата
     сметка като pac-rooms.js conquestCode()). World-map Task 6: кодът на
     началния лабиринт е кодът на квадрата; старият се приема още само за
     conquest create на същия CID (на неговия квадрат). Чужд CID не може да
     заеме нито един от двата. */
  const mazeCodeOf = (cid) =>
    "MAZE-" + PacCore.fnv1a(String(cid || "")).toString(16).padStart(8, "0").toUpperCase();
  const starterOk = (cid, code) => {
    const sq = homeSq(cid);
    return code === mazeCodeOf(cid) || (!!sq && code === sq.code);
  };
  /* VACATING (world-map Task 6, R13). A room on a square carries r.sq =
     {x, y, gen}; it is "live" while a seat of it has an open socket.
     - a square whose room was live and is quiet RESUME_MS: grey (no record)
       -> freed, even if its player is online elsewhere (R13);
     - a CID with no open socket RESUME_MS is gone: its squares are freed,
       each only once its room is quiet RESUME_MS (records dropped).
     One sweep timer looks; nothing here touches the game path. */
  const quiet = new Map();    // "x,y" -> since when its seen room is quiet
  const seenRoom = new Set(); // "x,y#gen" — a room on it has been opened
  const offSince = new Map(); // CID -> since when it has no open socket
  const sqOfRoom = (r, sq) => !!r.sq && r.sq.x === sq.x && r.sq.y === sq.y && r.sq.gen === sq.gen;
  const roomLive = (r) => r.players.some((p) => p && p.readyState === 1);
  const markRoom = (r, sq) => {
    r.sq = { x: sq.x, y: sq.y, gen: sq.gen };
    seenRoom.add(cellOf(sq.x, sq.y) + "#" + sq.gen);
    quiet.delete(cellOf(sq.x, sq.y));
  };
  const cidOnline = (cid) => {
    for (const c of wss.clients) if (c.cid === cid && c.readyState === 1) return true;
    return false;
  };
  function freeSquare(sq, why) {
    const rec = recAt(sq);
    if (rec) {
      const r = registry.get(rec.code);
      if (r && ownedRec(r) === rec) dropRoom(r);
      dropRec(rec);
    }
    for (const r of [...registry.values()]) if (sqOfRoom(r, sq) && !roomLive(r)) dropRoom(r);
    grid.vacateAt(sq.x, sq.y);
    saveGrid();
    const knew = knowersOf(sq.x, sq.y);     // world-map Task 8: their map changes
    forgetCell(sq.x, sq.y);
    for (const cid of knew) pushMap(cid);
    quiet.delete(cellOf(sq.x, sq.y));
    seenRoom.delete(cellOf(sq.x, sq.y) + "#" + sq.gen);
    console.log("[свят] квадрат " + cellOf(sq.x, sq.y) + " освободен (" + why + ")" +
                (rec ? " — записът " + rec.code + " отпадна" : ""));
  }
  function sweepWorld() {
    if (!grid) return;
    const now = Date.now();
    for (const c of wss.clients) if (c.cid && c.readyState === 1) offSince.delete(c.cid);
    const live = new Set();
    for (const r of registry.values())
      if (r.sq && roomLive(r)) live.add(cellOf(r.sq.x, r.sq.y) + "#" + r.sq.gen);
    for (const sq of grid.all()) {
      if (sq.owner === null) continue;
      const k = cellOf(sq.x, sq.y);
      if (live.has(k + "#" + sq.gen)) { quiet.delete(k); continue; }
      const gone = offSince.has(sq.owner) && now - offSince.get(sq.owner) >= RESUME_MS;
      const seen = seenRoom.has(k + "#" + sq.gen);
      if (!seen && !gone) continue;
      if (!quiet.has(k)) quiet.set(k, now);
      if (now - quiet.get(k) < RESUME_MS) continue;
      if (gone) freeSquare(sq, "собственикът " + cidTag(sq.owner) + " го няма");
      else if (!recAt(sq)) freeSquare(sq, "сив, стаята му е празна");
    }
    for (const [cid, t] of offSince)
      if (now - t >= RESUME_MS && grid.ownedBy(cid).length === 0) offSince.delete(cid);
  }
  // a socket of `cid` closed: with none left it is offline from now
  const cidMaybeGone = (cid) => {
    if (!cid || !grid || cidOnline(cid) || offSince.has(cid)) return;
    if (grid.ownedBy(cid).length) offSince.set(cid, Date.now());
  };
  const SWEEP_MS = RelayNumbers.sweepMs(RESUME_MS);
  const sweepTimer = setInterval(sweepWorld, SWEEP_MS);
  sweepTimer.unref();
  /* Siege Task 12 / world-map Task 7 (R4): a conquest room of SIEGE_SEATS
     seats keeps the ghost count of the 1-seat world of its rules and seed;
     it travels in worldOpts, so the page and every catch-up build the same
     world. */
  function pinGhosts(r) {
    const wo = Object.assign({}, r.worldOpts);
    delete wo.owned; delete wo.ghosts; delete wo.nHeroes;
    const cw = NewCore.createWorld({ ...wo, ...geoOf(r.map), plugins: r.pluginSet,
                                     seed: r.seed >>> 0, mode: "conquest" });
    r.worldOpts = Object.assign({}, r.worldOpts, { ghosts: cw.cq.start.n0 });
  }
  // the record of the conquered maze this room is (its owner owns it), or null
  const ownedRec = (r) => {
    if (!r || r.kind !== "conquest" || !r.rules || !r.owner) return null;
    const rec = mazes.get(r.code);
    return rec && rec.rules && rec.cid === r.owner ? rec : null;
  };
  // the live seats of a room that are not its owner's identity, and came
  // in as an attack (world-map Task 8: a transit, enter or own seat is not)
  const seatAttacks = (r, i) => !NOT_ATTACK.has((r.seatHow || [])[i]);
  const attackersIn = (r) => {
    let n = 0;
    for (let i = 0; i < r.N; i++)
      if (seatLive(r, i) && r.players[i].cid !== r.owner && seatAttacks(r, i)) n++;
    return n;
  };
  // every socket of an identity: the lobby, any room, watching or seated
  const toCid = (cid, msg) => {
    if (!cid) return;
    const out = JSON.stringify(msg);
    for (const c of wss.clients) if (c.cid === cid && c.readyState === 1) c.send(out);
  };
  /* World-map Task 8: THE PLAYER'S MAP. {t:"map", here, squares, fog} —
     here: the square of the room this socket plays in (or null); squares:
     the CID's known squares as it sees them {x, y, whose, label}; fog: the
     existing squares next to them that it does not know, only {x, y}.
     Never a CID (labels are owner labels). Pushed to every socket of the
     CID when it enters a square (it becomes known) and when a known square
     changes owner or is freed. */
  function mapOf(cid, sock) {
    const r = sock && sock.room;
    const here = (r && sock.idx >= 0 && r.sq) ? { x: r.sq.x, y: r.sq.y } : null;
    const cells = known.get(cid) || [];
    const squares = [], fog = [], seen = new Set(cells);
    for (const c of cells) {
      const [x, y] = c.split(",").map(Number);
      const sq = grid.at(x, y);
      if (!sq) continue;
      squares.push({ x: x, y: y, whose: whoseOf(sq, cid), label: labelOf(sq) });
      for (const side of Object.keys(WORLD.sides)) {
        const nb = grid.neighbour(x, y, side);
        if (!nb || seen.has(cellOf(nb.x, nb.y))) continue;
        seen.add(cellOf(nb.x, nb.y));
        fog.push({ x: nb.x, y: nb.y });
      }
    }
    return { t: "map", here: here, squares: squares, fog: fog };
  }
  function pushMap(cid) {
    if (!cid || !grid) return;
    for (const c of wss.clients)
      if (c.cid === cid && c.readyState === 1) c.send(JSON.stringify(mapOf(cid, c)));
  }
  const knowersOf = (x, y) => {
    const c = cellOf(x, y), out = [];
    for (const [cid, l] of known) if (l.includes(c)) out.push(cid);
    return out;
  };
  const pushKnowers = (x, y) => { for (const cid of knowersOf(x, y)) pushMap(cid); };
  // a seat entered a room by a join: the owner's alert (an attack), and
  // the square becomes known — the CID's map is pushed
  function entered(r, ws) {
    alertOwner(r, ws);
    if (ws.room !== r || ws.idx < 0 || !r.sq || !ws.cid || !grid) return;
    addKnown(ws.cid, r.sq.x, r.sq.y);
    pushMap(ws.cid);
  }
  /* {t:"beyond", side}: what is past the portal on `side` of the square
     this seated socket plays in — {t:"beyond", side, to: null} or to
     {code, map, x, y, whose, label} (+ fee and the CID's balance `you`
     for another's maze, R12). Nothing is learned (known) by asking. */
  function onBeyond(ws, m) {
    const side = String(m.side);
    const r = ws.room;
    const here = (r && ws.idx >= 0 && r.sq && grid) ? grid.at(r.sq.x, r.sq.y) : null;
    const nb = (here && here.gen === r.sq.gen) ? grid.neighbour(here.x, here.y, side) : null;
    if (!nb) { ws.send(JSON.stringify({ t: "beyond", side: side, to: null })); return; }
    const whose = whoseOf(nb, ws.cid);
    const to = { code: nb.code, map: nb.form, x: nb.x, y: nb.y, whose: whose, label: labelOf(nb) };
    if (whose === "foreign") {
      to.fee = feeOf(nb);
      to.you = wallets.points(ws.cid);   // world-map Task 9: the live balance
    }
    if (ws.readyState === 1) ws.send(JSON.stringify({ t: "beyond", side: side, to: to }));
  }
  /* World-map Task 9 (R12, R14): the end of a join's turn. A transit that
     paid (ws.paid) and got a live seat is told to the maze's owner —
     {t:"transit", code, seat, label}, to all its sockets, never a CID; one
     that got no seat (refused, full, watching) has its fee given back. */
  function settleTransit(ws) {
    const p = ws.paid;
    if (!p) return;
    delete ws.paid;
    const r = ws.room;
    const seated = !!r && !ws.watch && ws.idx >= 0 && r.players[ws.idx] === ws;
    if (!seated) {
      wallets.refund(ws.cid, p.to, p.fee, p.code);
      console.log("[stая " + p.code + "] транзит без място — таксата се връща");
      return;
    }
    r.transits = r.transits || new Map();
    r.transits.set(ws.idx, { cid: ws.cid, owner: p.to });
    tellTransit(r, ws.idx, ws);
  }
  // the owner hears the transit on `seat` (seated now, or back on it)
  function tellTransit(r, seat, ws) {
    const t = r.transits.get(seat);
    if (t.off) return;                // its truce is already off: nothing to unleash
    toCid(t.owner, { t: "transit", code: r.code, seat: seat, label: ws.nick || cidTag(t.cid) });
  }
  /* final review: the owner's truceOff for the transit on `seat` is
     stamped at `tick` — the owner hears it landed (its notice goes) */
  function truceOffAt(r, seat, tick) {
    const t = r.transits ? r.transits.get(seat) : null;
    if (!t) return;
    t.off = true;
    toCid(t.owner, { t: "transitOff", code: r.code, seat: seat, tick: tick });
  }
  /* the transit on `seat` is over: it left (leave), went out (its resume
     window or away time ran out), another identity took the seat, or the
     room ended. A dropped socket is none of these — its seat waits. */
  function endTransit(r, seat) {
    const t = r.transits ? r.transits.get(seat) : null;
    if (!t) return;
    r.transits.delete(seat);
    // re-review: a queued command aimed at it dies with it (owner: ok:false)
    if (r.xc) for (const e of Xc.aimedAt(r.xc.values(), seat)) dropXC(r, e);
    toCid(t.owner, { t: "transitEnd", code: r.code, seat: seat });
  }
  function endTransits(r) {
    if (r.transits) for (const seat of Array.from(r.transits.keys())) endTransit(r, seat);
  }
  /* {t:"earned", code, score}: the points of a stay in room `code` (a room
     this socket sat in, once per stay) go to its CID's wallet — at most
     WALLET_EARN_MAX (final review: the score is the page's own word) */
  function onEarned(ws, m) {
    const code = String(m.code), gain = Wallet.earnOf(m.score);
    if (!ws.cid || !ws.stays || !ws.stays.has(code) || gain === null) return;
    ws.stays.delete(code);
    wallets.add(ws.cid, gain, "earned", code);
  }
  // Siege Task 18 (spec §7.2): a non-owner took a seat in an owned maze
  function alertOwner(r, ws) {
    if (!ownedRec(r) || ws.room !== r || ws.cid === r.owner) return;
    if (ws.idx >= 0 && !seatAttacks(r, ws.idx)) return;
    const n = attackersIn(r);
    toCid(r.owner, { t: "alert", code: r.code, n: n });
    pushLog(r, { q: ++r.seq, t: "ALERT", n: n });
  }
  /* Siege Task 18 (spec §2.2): ATTACK_COOL. A seat that went out of an
     owned maze (left, or away past AWAY_MS — the relay sees a death as
     that) may not enter it again for ATTACK_COOL_MS from then: an attacker
     always, the owner only when attackers were in or it died (it was
     eaten, not a peaceful exit). Keyed by CID and maze. В4: `at` is the
     death moment (ms; default now), `died` true when the seat died. For
     the owner "died" means eaten by an attacker only because ghosts cannot
     kill the owner (siege ownBlocksGhost); a rule change there would widen
     the owner's cool to ghost deaths too. */
  const cools = new Map();    // CID|code -> until (ms)
  function coolSeat(r, cid, at, died, seat) {
    if (!cid || !ownedRec(r)) return;
    if (Number.isInteger(seat) && !seatAttacks(r, seat)) return;   // Task 8
    if (cid === r.owner && !died && !attackersIn(r)) return;
    const now = Date.now();
    for (const [k, v] of cools) if (v <= now) cools.delete(k);
    cools.set(cid + "|" + r.code, (at || now) + ATTACK_COOL_MS);
    pushLog(r, { q: ++r.seq, t: "COOL", ms: ATTACK_COOL_MS });
  }
  const coolLeft = (r, cid) => {
    const u = cid ? cools.get(cid + "|" + r.code) : undefined;
    return u === undefined ? 0 : Math.max(0, u - Date.now());
  };
  /* Siege Task 18 (net §6.8, spec §7.2): the sleeping room of a record.
     SIEGE_SEATS seats (task 12), the record's last snap (or, with none,
     the clean owned maze of its seed) restored and rebased the way the page
     does it (loop.js fromSnap), as a snap at net tick 1 of a fresh archive:
     its first entrant wakes it like any empty maze (wakeRoom). Task 17:
     only the entrant's hero comes in — every other seat, the owner's too,
     is a hole from the wake. */
  /* Fix round 1 (I1): with `live` (an accepted snap of the won 1-seat
     room) the world is that snap grown to SIEGE_SEATS heroes with its
     clock kept, a snap at the live net tick (siegeNow wakes it there). */
  function buildOwnedRoom(rec, live) {
    const wo = { ...rec.baseOpts, ghosts: rec.ghosts };
    const mo = rulesMapOf(rec.map);
    if (mo === null) return null;
    const geo = { ...(mo.layout ? { layout: mo.layout } : {}),
                  ...(mo.cols ? { cols: mo.cols, rows: mo.rows } : {}) };
    let w;
    try {
      const one = live ? live.data : rec.snap ? rec.snap.data : JSON.parse(NewCore.createWorld({
        ...wo, ...geo, owned: true, plugins: rec.pluginSet, seed: rec.seed >>> 0,
        nHeroes: 1 }).serialize());
      w = NewCore.createWorld({ ...wo, ...geo, plugins: rec.pluginSet,
                                seed: rec.seed >>> 0, nHeroes: SIEGE_SEATS });
      w.restore(one);
      if (live) w.grow(); else w.rebase();
    } catch (e) {
      console.log("[stая " + rec.code + "] запис: светът не се построи — " + e.message);
      return null;
    }
    const r = {
      code: rec.code, seed: rec.seed, N: SIEGE_SEATS, hot: true,
      players: new Array(SIEGE_SEATS).fill(null),
      log: [], seq: 0, dropTo: -1, dropLeft: 0, maxT: 0, started: true,
      born: Date.now(), lobbyTimer: null, proto: PROTO,
      arch: new Map(), vac: new Map(), name: rec.label + " maze", host: rec.label,
      hid: "", map: rec.map || "",
      rules: rec.rules, cmds: new Map(), plugins: rec.plugins, pluginSet: rec.pluginSet,
      worldOpts: wo, kind: "conquest", mode: "conquest", creator: rec.cid,
      owner: rec.cid, ownerSeat: rec.ownerSeat, ownedAt: rec.ownedAt,
      ownedHash: rec.ownedHash, sieged: true, watch: [],
      snap: { tick: live ? live.tick : 0, at: live ? live.at : 1, wtick: w.tick,
              h: w.wireHash() >>> 0, data: JSON.parse(w.serialize()) },
      snapMode: w.mode,
      sleeping: true, sleptAt: Date.now(),
    };
    r.afterStart = () => seatsChanged(r);
    // world-map Task 6: the sleeping maze is on its record's square
    const sq = onSquare(rec) && grid ? grid.at(rec.x, rec.y) : null;
    if (sq) r.sq = { x: sq.x, y: sq.y, gen: sq.gen };
    pushLog(r, { q: ++r.seq, t: "SLEEP", at: r.snap.at, от: live ? "победа" : "запис" });
    return r;
  }
  // the room of a record is gone (wiped, killed): it sleeps again
  function reviveOwned(r) {
    const rec = ownedRec(r);
    if (!rec || registry.has(r.code)) return;
    const nr = buildOwnedRoom(rec);
    if (!nr) return;
    registry.set(r.code, nr);
    registry.clearEnded(r.code);
    console.log("[stая " + r.code + "] завладян лабиринт → спи на записа си");
  }
  // a room dropped without a trace (the owner opens its MY MAZE again)
  function dropRoom(r) {
    clearRoomTimers(r);
    if (r.pending) {
      for (const pd of r.pending.values()) { clearInterval(pd.iv); clearTimeout(pd.timer); }
      r.pending = new Map();
    }
    registry.delete(r.code);
    for (const wt of (r.watch || [])) { try { wt.close(); } catch (e) {} }
    r.watch = [];
    for (const p of r.players) if (p) { p.room = null; try { p.terminate(); } catch (e) {} }
    r.players = [];
  }
  // coolTicks идва от клиента: само в разумни граници (1 s .. 5 min).
  // Net §6.8: only the old page's room (no rules); a rules room's coolTicks
  // is inside worldOpts and createWorld clamps it.
  /* Отказите са ключове на езиковия файл (src/lang/en.js, Lang T3): релето
     не носи текст за играча, страницата превежда t(key, args). {t:"refused"}
     е отказ преди стаята; {t:"C", refused:true} — отказ на мястото на
     бундъла (клиентите гледат m.refused, за да не го вземат за свят). */
  const keyed = (key, args) => (args ? { key: key, args: args } : { key: key });
  const refuse = (ws, key, args) =>
    ws.send(JSON.stringify({ t: "refused", ...keyed(key, args) }));
  const refuseC = (ws, key, args) =>
    ws.send(JSON.stringify({ t: "C", refused: true, ...keyed(key, args) }));
  /* Task 19 fix round 1: the watcher of an empty (asleep) maze — the
     frozen snap bundle first (the page builds the standing maze and the
     commander panel), then the steward line that says the maze is empty.
     The room sleeps on. true = the socket now watches. */
  function watchAsleep(r, ws) {
    const mo = mapOptsOf(r);
    const b = mo === null ? { ok: false, why: "карта " + r.map } : sleepBundleOf(r, mo);
    if (!b.ok) {
      pushLog(r, { q: ++r.seq, t: "C", refused: b.why });
      console.log("[stая " + r.code + "] наблюдател на празен лабиринт: отказ — " + b.why);
      refuseC(ws, mo === null ? "refused.noMap" : "refused.archive", mo === null ? { map: r.map } : undefined);
      return false;
    }
    ws.watch = true; ws.room = r;
    (r.watch = r.watch || []).push(ws);
    ws.send(JSON.stringify(b.msg));
    ws.send(JSON.stringify({ t: "steward", seat: -1, live: 0 }));
    return true;
  }
  /* late-join v1 (MECH §2, P3-lite): the watcher of a running room. The
     bundle comes FROM THE ARCHIVE: snapshot at T0 + the tail to the last
     full coverage. A hole or too short an archive = a refusal, never a
     patch of zeros. true = the socket now watches. */
  function watchRunning(r, ws) {
    const mo = mapOptsOf(r);
    if (mo === null) {
      pushLog(r, { q: ++r.seq, t: "C", refused: "карта " + r.map });
      refuseC(ws, "refused.noMap", { map: r.map });
      console.log("[stая " + r.code + "] late join: отказ — карта " + r.map);
      return false;
    }
    const b = bundleOf(r, mo);
    if (!b.ok) {
      pushLog(r, { q: ++r.seq, t: "C", refused: b.why });
      console.log("[staya " + r.code + "] late join: отказ — " + b.why);
      refuseC(ws, "refused.archive");
      return false;
    }
    ws.watch = true; ws.room = r;
    (r.watch = r.watch || []).push(ws);
    const kb = (JSON.stringify(b.msg).length / 1024).toFixed(1);
    pushLog(r, { q: ++r.seq, t: "C", надб: kb + "KB T0=" + b.T0 +
                  " tail=" + (b.C - b.T0) });
    console.log("[stая " + r.code + "] late join: bundle " + kb +
                "KB (T0=" + b.T0 + ", опашка " + (b.C - b.T0) +
                " кода) — наблюдател без седалка");
    ws.send(JSON.stringify(b.msg));
    return true;
  }
  /* Admin page Task 4: an admin socket only watches — a join with
     watch:true to a room the admin list calls watchable (Admin.adminRow,
     the same rule), through the watcher path above, then {t:"names"}.
     Everything else a join/create could do (a seat, a new room, a wake,
     the cool, alertOwner, seatsChanged) never runs for it: it does not
     go down the player's join path at all. The private checks (foreign,
     the MAZE- code) are not on this path, so the admin sees private
     mazes too. */
  function adminWatch(ws, m) {
    const code = String(m.room || "").slice(0, 16).toUpperCase();
    const r = registry.get(code);
    if (m.t !== "join" || m.watch !== true || !r || !Admin.adminRow(r, adminH).watchable) {
      refuseC(ws, "refused.admin");
      return;
    }
    // Task 7: the admin page computes the world too — a page with other
    // rules (an old, cached page) would drift silently; it is told instead
    if (m.rules !== r.rules) { refuseC(ws, "refused.rules"); return; }
    const ok = r.sleeping ? watchAsleep(r, ws) : watchRunning(r, ws);
    if (ok) ws.send(namesOut(r));
  }
  /* {t:"names", names}: one label per seat — the live seat socket's nick
     (else the seat's last label), null for a seat nobody plays. Only admin
     watchers hear it: players and page watchers never do. */
  const namesOut = (r) => {
    const names = [];
    for (let i = 0; i < r.N; i++)
      names.push(seatLive(r, i) ? (r.players[i].nick || (r.seatNick && r.seatNick[i]) || "") : null);
    return JSON.stringify({ t: "names", names: names });
  };
  function sendNames(r) {
    const to = (r.watch || []).filter((wt) => wt.admin && wt.readyState === 1);
    if (!to.length) return;
    const out = namesOut(r);
    for (const wt of to) wt.send(out);
  }
  /* Admin page Task 4: an admin socket's room messages. join goes to
     adminWatch (a second join while watching is dropped, as for any
     socket in a room); create and resume are answered refused.admin;
     start, leave, X, XC, O and snap are dropped — an admin is never a
     seat and never acts in a room. Anything else goes on as before (home
     is refused.noId; a watcher's I/F/H/p/N are dropped there). */
  const ADMIN_MSG = {
    join: (ws, m) => { if (!ws.room) adminWatch(ws, m); },
    create: (ws) => refuseC(ws, "refused.admin"),
    resume: (ws) => refuseC(ws, "refused.admin"),
    start: () => {}, leave: () => {}, X: () => {}, XC: () => {}, O: () => {}, snap: () => {},
  };
  // world-map Task 7: the entry modes a join may name (via.how)
  const VIA_HOWS = new Set(["own", "enter", "transit", "attack"]);
  /* World-map Task 8: a square as one CID sees it — its own ("mine"),
     another's maze ("foreign": a record of another CID), or nobody's
     ("empty": grey, even if placed as another's starter). The label is
     the record's owner label, never a CID. */
  const whoseOf = (sq, cid) => {
    const rec = recAt(sq);
    if (rec) return rec.cid === cid ? "mine" : "foreign";
    return (cid && sq.owner === cid) ? "mine" : "empty";
  };
  const labelOf = (sq) => { const rec = recAt(sq); return rec ? String(rec.label || "") : ""; };
  // which squares each mode may enter (by whose, and the record)
  const VIA_FITS = {
    own: (whose) => whose === "mine",
    enter: (whose, rec) => !rec,
    transit: (whose) => whose === "foreign",
    attack: (whose) => whose === "foreign",
  };
  // via {from, side, how, fee?} on a join to square sq -> {ok, why, portal}
  // (fee is taken and not used here: payment is Task 9)
  function viaCheck(via, sq, cid) {
    if (!via || typeof via !== "object") return { ok: false, why: "via" };
    if (!sq) return { ok: false, why: "не е квадрат" };
    const how = via.how;
    if (!VIA_HOWS.has(how)) return { ok: false, why: "режим " + String(how) };
    const rec = recAt(sq);
    if (!VIA_FITS[how](whoseOf(sq, cid), rec)) return { ok: false, why: "режимът не пасва" };
    const hasFrom = via.from !== undefined, hasSide = via.side !== undefined;
    if (hasFrom !== hasSide) return { ok: false, why: "from без side" };
    // fix round 1: a non-attack mode comes only through a portal — the
    // seat's mode on the relay is then always the mode the world gets in
    // portalIn (no self-granted transit for a cooled attacker)
    if (!hasSide) return NOT_ATTACK.has(how) ? { ok: false, why: "без портал" } : { ok: true, portal: null };
    const nb = grid.neighbour(sq.x, sq.y, String(via.side));
    if (!nb || nb.code !== via.from) return { ok: false, why: "не е съсед" };
    const form = WORLD.forms.find((f) => f.map === sq.form);
    const p = form && form.portals && Object.hasOwn(form.portals, via.side) ? form.portals[via.side] : null;
    if (!p) return { ok: false, why: "няма портал" };
    return { ok: true, portal: { k: "portalIn", x: p[0], y: p[1], how: how } };
  }
  // Частна стая: всеки CID освен създателя е чужд (и празният CID).
  // Siege Task 18 (spec §7.2): a conquered maze of SIEGE_SEATS seats is
  // public — attackers come in; the 1-seat maze stays private.
  // World-map Task 7 (spec: the starter is no longer private): a room on
  // a square code (r.open) is open to everyone; the legacy code stays private.
  const foreign = (r, ws) => r.kind === "conquest" && !r.sieged && !r.open &&
                             (!ws.cid || ws.cid !== r.creator);

  /* Поемане на седалка насред рунда (v9): ЕДИН път и за ВРЪЩАНЕ (собствен
     стол след пауза), и за НОВО поемане (запознал се играч поема обявена
     дупка). Светът идва от архива (snapshot + опашка), а възкресението е на
     ОБЩ тик: при седалка със записан поток BACK-ът тръга веднага от
     измерената граница на живите (revivalTick), при безпоточна седалка
     изчаква ПЪРВИЯ ѝ вход (r.takers). Няма „аз влязох
     сега, а вие ме чакайте": часовник на влизането няма. Отказът е истинска
     причина в {t:"C"} — никога кърпа с нули (фалшив свят е по-лош от менюто). */
  // world-map Task 8: the relay's own X to the seated pages (as a page's X
  // goes: not to a free seat that is no taker) and the watchers; `but` is
  // the socket that has it already (in its bundle), or null
  function sendX(r, tick, seat, c, but) {
    const out = JSON.stringify({ t: "X", tick: tick, seat: seat, c: c });
    for (const p of r.players) {
      if (!p || p === but || p.readyState !== 1) continue;
      if (r.free && r.free.has(p.__idx) && !(r.takers && r.takers.has(p.__idx))) continue;
      p.send(out);
    }
    for (const wt of (r.watch || [])) if (wt.readyState === 1) wt.send(out);
  }
  function giveSeat(r, ws, seat, pd, back) {
    endSwap(ws);                          // final review m1: a new lock
    const mo = mapOptsOf(r);
    if (mo === null) {
      if (pd) pd.release();
      refuseC(ws, "refused.noMap", { map: r.map });
      return false;
    }
    const b = bundleOf(r, mo);
    if (!b.ok) {
      // дупка или отровен архив: отказваме, играта не замира заради отказ
      if (pd) pd.release();
      console.log("[staya " + r.code + "] поемане: отказ — " + b.why);
      refuseC(ws, "refused.archive");
      return false;
    }
    if (pd) {
      r.pending.delete(seat);
      clearInterval(pd.iv);
      clearTimeout(pd.timer);
      if (!pd.quiet) pauseSend(r, seat, 0);   // паузата пада — играта тръгва
    }
    const old = r.players[seat];
    // net §6.7: a cut seat comes back on its own socket — not terminated
    if (old && old !== ws) { try { old.terminate(); } catch (e) {} }
    r.players[seat] = ws;
    noteSeatCid(r, seat, ws);
    ws.room = r; ws.idx = seat; ws.__idx = seat;
    ws.rx = 0; ws.tx = 0; ws.dropFor = 0;
    b.msg.seat = seat;              // маркер: поемане на седалка, не наблюдение
    // B0 T11 fix 2: новият собственик не наследява стария X-фронт — живите
    // табла вече са стъпили до C-1 (бандълът), а при BACK и до backAt-1.
    let seed = b.C - 1;
    if (back) {
      if (r.free) r.free.delete(seat);
      // Дупката се затваря от общ тик: нулите спират, входът ПAKI се чака.
      // Тикът НЕ е гадане: той е измерената граница на живите табла + резерв.
      const rev = revivalTick(r, Date.now(), ws);
      const backAt = rev.at;
      seed = Math.max(seed, backAt - 1);
      const hadStream = r.arch.has(seat) && r.arch.get(seat).size > 0;
      if (hadStream) {
        const kind = backKind(r, seat);   // net §6.7: back after away, else in
        spanClose(r, seat, backAt, kind);   // дупката свършва на общия тик
        // world-map Task 8 (R3): the portalIn on the in tick, before BACK
        const pc = relayCmd(r, backAt, seat, ws);
        if (pc) {
          if (b.msg.cmds) {          // in tick order, as buildBundle lists them
            let i = b.msg.cmds.length;
            while (i > 0 && b.msg.cmds[i - 1][0] > backAt) i--;
            b.msg.cmds.splice(i, 0, [backAt, seat, pc]);
          }
          sendX(r, backAt, seat, pc, ws);
        }
        const backMsg = JSON.stringify({ t: "BACK", seat: seat, from: backAt, kind: kind });
        for (const p of r.players)
          if (p !== null && p !== ws && p.readyState === 1) p.send(backMsg);
        for (const w of (r.watch || []))
          if (w.readyState === 1) w.send(backMsg);
        b.msg.resumeAt = backAt;    // страницата подравнява возобновяването
        b.msg.resumeKind = kind;
        pushLog(r, { q: ++r.seq, t: "BACK", seat: seat, from: backAt,
                     мерен: rev.measured, граница: rev.guess,
                     бездоказ: rev.unknown });
      } else {
        // Нов поемател: BACK-ът изчаква ПЪРВИЯ вход, за да кацнат всички на
        // един и същи тик ( reviveAt = backAt и при него).
        r.takers = r.takers || new Map();
        r.takers.set(seat, { ws: ws, at: backAt });   // ws.portal waits for its BACK
        // Поемателят научава тика си чак от BACK (1 RTT). Дотогава той е
        // „възкресение предстои": собственият му код е 0, както го виждат
        // всички останали (zeroInHole) — иначе кадърът му зависи от това
        // кога е кацнал BACK-ът.
        b.msg.backPending = 1;
        pushLog(r, { q: ++r.seq, t: "TAKE", seat: seat, at: backAt });
      }
    }
    seedTop(r, seat, seed);
    noteFrom(r, ws, seed + 1);      // fix round 2 (I2): the seat is its own from here
    const kb = (JSON.stringify(b.msg).length / 1024).toFixed(1);
    pushLog(r, { q: ++r.seq, t: "RESUME", seat: seat,
                 надб: kb + "KB T0=" + b.T0 + " tail=" + (b.C - b.T0) });
    // Фразата „се възстановява" е част от договора с .py гейта: той чака
    // точно нея (wait_log), за да разбере, че resume-бандълът е тръгнал.
    // Премахната беше при въвеждането на етикета поемане/resume, и четирите
    // rejoin-гейта останаха червени по тази причина, а не защото входът не
    // е кацнал.
    console.log("[stая " + r.code + "] " + (back ? "поемане" : "resume") +
                ": седалка " + seat + " се възстановява (" + kb + "KB, T0=" +
                b.T0 + ", опашка " + (b.C - b.T0) + " кода) — паузата пада");
    ws.send(JSON.stringify(b.msg));
    /* The owner identity's seat bundle is followed by {t:"owned", tick}
       (new-core rooms only — the old page never gets it from here), so a
       page that resumed learns its room is owned (it stops re-sending the
       win as O). */
    if (r.rules && r.owner && ws.cid === r.owner)
      ws.send(JSON.stringify({ t: "owned", tick: r.ownedAt }));
    seatsChanged(r, ws);            // Task 9: the steward; the XC queue
    /* Закъснелият трябва да получи и ПРАВИЛОТО за останалите вакантни места.
       Без тях той чака вход от седалка, която никога няма да проговори:
       10 s мълчание = мъртъв свят, а заедно с него умират и останалите,
       защото чакат него (хванато от _v9-work/probe-take-seat.js: късият
       паникьосва на stall:3, двойката на stall:2). Пращат се СЛЕД C, не
       преди него — LS на клиента ражда чак при C, преди него V-тата се
       изгубват. from = b.C, не 0: отговореният минал поток идва в tail-а
       на bundle-а, а here от C напред мястото дава 0 по правило. */
    const stillFree = [];
    for (let s = 0; s < r.N; s++) {
      if (s === seat) continue;
      if (seatLive(r, s)) continue;     // net §6.7: a cut seat's socket is not live
      const a = r.arch && r.arch.get(s);
      // Седалка СЪС записан поток бандълът го обявява сам през {t:"out"}
      // (страницата :280-284 го слага в ls.out/retiring от тика на напускане).
      // Втори V за него е излишен и би преименувап „retiring" от C — затова
      // тук минават само местата, за които НИКОЙ друг не знае правилото.
      if (a && a.size) continue;
      stillFree.push(s);
    }
    if (stillFree.length) {
      for (const s of stillFree)
        ws.send(JSON.stringify({ t: "V", seat: s, from: b.C, codes: [] }));
      pushLog(r, { q: ++r.seq, t: "V+FORJOIN", seat: seat,
                   дупки: stillFree.join(",") + "@" + b.C });
    }
    return true;
  }

  /* net §6.2: {t:"XC", c} from the commander — the room's owner identity
     (ws.cid === r.owner; identity only, seated or watching). Anything else
     (no room, no rules, no owner, another identity, too big, no c) is
     answered {t:"XC", id, ok:false} and goes nowhere. */
  function onXC(ws, m, buf) {
    /* world-map Task 8 (R14): {t:"XC", code, c} names the room — the
       owner's truceOff from outside it (its lobby, another maze); the
       owner check below holds the same, the stamp is r.ownerSeat */
    const r = m.code !== undefined ? registry.get(String(m.code).toUpperCase()) : ws.room, id = ++xcSeq;
    const no = () => { if (ws.readyState === 1) ws.send(JSON.stringify({ t: "XC", id: id, ok: false })); };
    if (!(r && registry.get(r.code) === r && r.cmds && r.owner && ws.cid && ws.cid === r.owner &&
          Number.isInteger(r.ownerSeat) && buf.length <= CMD_MAX && m.c !== undefined &&
          !relayOnly(m.c) && Xc.aimOk(m.c, r.transits))) {   // re-review: a live transit
      no(); return;
    }
    r.xc = r.xc || new Map();
    const e = { id: id, seat: r.ownerSeat, c: m.c, target: Xc.targetOf(m.c),
                cws: null, timer: 0, hold: 0, from: ws, late: false };
    // (XC_TTL: armXC — it runs only while a seat is live, Task 9)
    armXC(r, e, !!carrierOf(r));
    r.xc.set(id, e);
    pushLog(r, { q: ++r.seq, t: "XC", xc: id, за: e.seat });
    carryXC(r);
  }

  /* net §6.5: {t:"O", tick, r, h} — a result the seat's world produced at
     tick (w.out). r is {k:"conquered"} (conquest rooms) or {k:"owner",
     seat}; h is the seat's wireHash at that tick. Only seated sockets; a
     malformed O is dropped silently. The key is tick|k: once every live
     seat reported, or O_WAIT after the first report, the reports must be
     one value — else the room closes as a desync. */
  /* (The round-2 text below: its frontier and O_WAIT parts are replaced by
     the round-3 rule after it.)
     Fix round 2 (I2, controller ruling; replaces the H-timing rule of
     round 1). O(T) counts only when T is within the committed frontier —
     the highest tick any live seat has committed input codes for (r.top);
     an O beyond it is dropped. O(T) is decided once each live seat that
     was seated at T (ws.oFrom <= T) has sent an equal O(T) or committed
     codes for a tick > T + O_LAG. A seat past T + O_LAG without O(T)
     dissents (desync, no change). At O_WAIT a seat that committed nothing
     past T + O_LAG is not counted; a seat seated after T never is; a lone
     live seat agrees with itself. */
  /* Fix round 3 (I2, controller ruling; replaces round 2's "nothing past T
     by O_WAIT"). O(T) is held until every live seat seated at T has sent an
     equal O(T), committed codes past T + O_LAG (a dissent: desync), or
     stalled — committed no new codes for O_WAIT. A seat that keeps
     progressing always reaches T + O_LAG, however far ahead T is. A lone
     live seat agrees with itself. */
  function oFrontier(r) {
    let f = -1;
    for (let i = 0; i < r.N; i++) if (seatLive(r, i) && topOf(r, i) > f) f = topOf(r, i);
    return f;
  }
  function oLowest(r) {
    let f = Infinity;
    for (let i = 0; i < r.N; i++) if (seatLive(r, i) && topOf(r, i) < f) f = topOf(r, i);
    return f === Infinity ? -1 : f;
  }
  const stalled = (p, now) => now - (p.topAt || 0) >= O_WAIT;
  // "dissent" | "open" (a counted seat still progresses short of T + O_LAG) | "done"
  function oState(r, key, rep) {
    const T = Number(key.split("|")[0]), now = Date.now();
    let open = false;
    for (let i = 0; i < r.N; i++) {
      if (!seatLive(r, i) || rep.by.has(i)) continue;
      const p = r.players[i];
      if (Number.isInteger(p.oFrom) && p.oFrom > T) continue;   // seated after T
      if (topOf(r, i) > T + O_LAG) return "dissent";
      if (stalled(p, now)) continue;                            // not counted
      open = true;
    }
    return open ? "open" : "done";
  }
  // a seat's committed frontier moved: settle what it decides
  function noteTop(r) {
    if (!r.oRep || !r.oRep.size) return;
    for (const [key, rep] of Array.from(r.oRep))
      if (oState(r, key, rep) !== "open") settleO(r, key);
  }
  // the first tick a socket's seat is its own (its codes from there on)
  function noteFrom(r, ws, t) {
    if (Number.isInteger(t)) ws.oFrom = Math.max(Number.isInteger(ws.oFrom) ? ws.oFrom : 0, t);
    // seated = the stall clock starts. Fix round 4 (I2): every seating
    // (join, resume/takeover, a taker's BACK) restarts it — a taker that
    // waited for its first input is not stalled when BACK seats it; a lobby
    // seat's clock restarts again in doStart.
    ws.topAt = Date.now();
    ws.seatAt = ws.topAt;             // net §6.7: the LAG_CUT clock too
  }
  function onOutcome(ws, m, buf) {
    const r = ws.room;
    if (!r || registry.get(r.code) !== r || !r.rules || ws.watch || ws.idx < 0 ||
        r.players[ws.idx] !== ws || !seatLive(r, ws.idx)) return;   // §6.7: not a cut seat
    if (!r.started) return;     // fix round 4 (I2): no outcome before the round
    if (buf.length > CMD_MAX || !Number.isInteger(m.tick) || m.tick < 0 ||
        typeof m.h !== "number" || !m.r || typeof m.r !== "object") return;
    let canon;
    const seatOk = Number.isInteger(m.r.seat) && m.r.seat >= 0 && m.r.seat < r.N;
    // world-map Task 7 (R5): a win names the seat that finished it; none = the owner's
    if (m.r.k === "conquered" && r.kind === "conquest" && m.r.seat === undefined) canon = "conquered";
    else if (m.r.k === "conquered" && r.kind === "conquest" && seatOk) canon = "conquered:" + m.r.seat;
    else if (m.r.k === "owner" && seatOk)
      canon = "owner:" + m.r.seat;
    else return;
    const key = m.tick + "|" + m.r.k;
    r.oDone = r.oDone || new Map();
    if (!r.oDone.has(key) && m.tick > oLowest(r) + O_AHEAD) {   // fix round 3 (I2)
      pushLog(r, { q: ++r.seq, t: "O-FAR", от: ws.idx, tk: m.tick, фронт: oLowest(r) });
      return;
    }
    if (r.oDone.has(key)) {
      // a repeat (a page that resumed): the owner hears owned again
      if (r.owner && ws.cid === r.owner) ws.send(JSON.stringify({ t: "owned", tick: r.ownedAt }));
      return;
    }
    r.oRep = r.oRep || new Map();
    let rep = r.oRep.get(key);
    if (!rep) {
      rep = { by: new Map(), timer: 0 };
      // fix round 3: no deadline — re-checked until every counted seat
      // reported, passed T + O_LAG, or stalled
      const poll = () => {
        if (registry.get(r.code) !== r || !r.oRep || r.oRep.get(key) !== rep) return;
        if (oState(r, key, rep) !== "open") settleO(r, key);
        else rep.timer = setTimeout(poll, O_POLL);
      };
      rep.timer = setTimeout(poll, O_POLL);
      r.oRep.set(key, rep);
    }
    rep.by.set(ws.idx, canon + "#" + (m.h >>> 0));
    noteH(r, ws.idx, m.tick, m.h);    // Task 9: O.h checks a snap too
    pushLog(r, { q: ++r.seq, t: "O", от: ws.idx, tk: m.tick, r: canon, h: m.h >>> 0 });
    if (oState(r, key, rep) !== "open") settleO(r, key);
  }
  function settleO(r, key) {
    const rep = r.oRep && r.oRep.get(key);
    if (!rep || registry.get(r.code) !== r) return;
    clearTimeout(rep.timer);
    r.oRep.delete(key);
    const vals = new Set(rep.by.values());
    if (vals.size !== 1 || oState(r, key, rep) === "dissent") {
      pushLog(r, { q: ++r.seq, t: "O-DESYNC", k: key, стойности: Array.from(vals).join(" / ") });
      const out = JSON.stringify({ t: "desync", key: "outcome.mismatch" });
      for (const p of r.players) if (p && p.readyState === 1) p.send(out);
      for (const wt of (r.watch || [])) if (wt.readyState === 1) wt.send(out);
      killRoom(r, "outcome mismatch " + key);
      return;
    }
    r.oDone.set(key, true);
    if (r.oDone.size > 256) r.oDone.delete(r.oDone.keys().next().value);
    const v = vals.values().next().value;
    const tick = Number(key.split("|")[0]);
    const h = Number(v.split("#")[1]);
    const owned = (cid) => {
      for (const p of r.players)
        if (p && p.readyState === 1 && p.cid && p.cid === cid)
          p.send(JSON.stringify({ t: "owned", tick: r.ownedAt }));
    };
    if (v.startsWith("conquered")) {
      /* World-map Task 7 (R5): the winner is the finisher's seat identity
         (r.seatCid), or with no seat the creator, as before */
      const fs = v.split("#")[0].split(":")[1];
      const fSeat = fs === undefined ? null : Number(fs);
      const winner = fSeat === null ? r.creator : (r.seatCid && r.seatCid[fSeat]);
      if (!r.owner && !winner) {
        pushLog(r, { q: ++r.seq, t: "CONQUERED-", seat: fSeat, tick: tick, защо: "no identity" });
        return;
      }
      if (!r.owner) {
        r.owner = winner;
        if (fSeat !== null) r.ownerSeat = fSeat;
        r.ownedAt = tick;
        r.ownedHash = h;
        pushLog(r, { q: ++r.seq, t: "CONQUERED", tick: tick, hash: h });
        console.log("[stая " + r.code + "] завладяна на тик " + tick);
      }
      /* I1: собствеността оцелява закриването на стаята. Siege Task 18:
         it is the maze's record (by code). World-map Task 6: the record sits
         on the room's square (this generation of it, still the owner's,
         with no record yet) and goes to the store. */
      const sq = r.sq ? grid.at(r.sq.x, r.sq.y) : null;
      if (r.owner && sq && sq.gen === r.sq.gen && !recAt(sq) && !mazes.has(r.code)) {
        /* World-map Task 7 (R5): anyone may win a grey maze — the square
           goes to the winner; its player hears lost and, with no square
           left, gets a new starter (the lost-maze path below) */
        const was = sq.owner;
        if (was !== r.owner) {
          grid.give(sq.x, sq.y, r.owner);
          saveGrid();
          if (r.creator !== r.owner) {
            const nk = r.seatNick && r.seatNick[r.ownerSeat];
            r.host = nk || cidTag(r.owner); r.name = r.host + " maze";
          }
        }
        const baseOpts = Object.assign({}, r.worldOpts || {});
        delete baseOpts.owned; delete baseOpts.ghosts; delete baseOpts.nHeroes;
        let ghosts;
        if (r.rules) try {
          ghosts = (r.worldOpts && r.worldOpts.ghosts !== undefined) ? r.worldOpts.ghosts
            : NewCore.createWorld({ ...baseOpts, ...geoOf(r.map), plugins: r.pluginSet,
                                    seed: r.seed >>> 0, mode: "conquest" }).cq.start.n0;
        } catch (e) { ghosts = undefined; }
        putRec({ code: r.code, cid: r.owner, ownerSeat: r.ownerSeat, seed: r.seed,
                 ownedAt: r.ownedAt, ownedHash: r.ownedHash, snap: null,
                 rules: ghosts === undefined ? undefined : r.rules,
                 plugins: r.plugins, pluginSet: r.pluginSet, baseOpts: baseOpts,
                 ghosts: ghosts, map: r.map || "",
                 label: r.host || cidTag(r.owner), x: sq.x, y: sq.y });
        addKnown(r.owner, sq.x, sq.y);
        pushKnowers(sq.x, sq.y);          // world-map Task 8: the map changed
        console.log("[свят] квадрат " + cellOf(sq.x, sq.y) + " завладян — запис " + r.code);
        if (was && was !== r.owner) {
          toCid(was, { t: "lost", code: r.code });
          if (grid.ownedBy(was).length === 0) {
            const ns = placeHome(was);
            pushLog(r, { q: ++r.seq, t: "STARTER", кому: cidTag(was), x: ns.x, y: ns.y });
          }
          console.log("[stая " + r.code + "] чужд спечели сивия лабиринт (седалка " + r.ownerSeat + ")");
        }
      }
      owned(r.owner);
      return;
    }
    /* Fix round 1 (I3): r.ownerSeat and r.owner move together or not at
       all. The identity is the seat's last occupant (r.seatCid, kept after
       its socket closed); none known -> the outcome is refused, both stay. */
    const seat = Number(v.slice("owner:".length).split("#")[0]);
    const cid = r.seatCid && r.seatCid[seat];
    if (!cid) {
      pushLog(r, { q: ++r.seq, t: "OWNER-", seat: seat, tick: tick, защо: "no identity" });
      return;
    }
    /* World-map Task 7: a grey maze on a square has no owner to move (a
       stranger's death there changes nothing), and a seat that came in
       transit never takes the maze it passes through */
    const ownerGate = (r.sq && !ownedRec(r)) ? "grey" :
                      (r.seatHow && r.seatHow[seat] === "transit") ? "transit" : "";
    if (ownerGate) {
      pushLog(r, { q: ++r.seq, t: "OWNER-", seat: seat, tick: tick, защо: ownerGate });
      return;
    }
    const was = r.owner, rec = ownedRec(r);
    if (r.owner !== cid) r.ownedAt = tick;
    r.ownerSeat = seat;
    r.owner = cid;
    pushLog(r, { q: ++r.seq, t: "OWNER", seat: seat, tick: tick });
    /* Siege Task 18 (spec §7.2): the maze changes hands with the room —
       its record moves with r.owner/r.ownerSeat (one step). */
    if (rec) {
      rec.cid = cid; rec.ownerSeat = seat; rec.ownedAt = r.ownedAt;
      const nk = r.seatNick && r.seatNick[seat];
      rec.label = nk || cidTag(cid);
      r.host = rec.label; r.name = rec.label + " maze";
      // World-map Task 6: the square goes with its record
      if (onSquare(rec)) {
        grid.give(rec.x, rec.y, cid);
        saveGrid();
        addKnown(cid, rec.x, rec.y);
      }
      saveRec(rec);
      if (onSquare(rec) && was !== cid) pushKnowers(rec.x, rec.y);   // Task 8
    }
    if (was === cid) { owned(cid); return; }
    // every tab of the old identity hears it lost the maze; the new one
    // hears it owns it, wherever it is (lobby, this room, another room)
    if (was) toCid(was, { t: "lost", code: r.code });
    toCid(cid, { t: "owned", tick: r.ownedAt, code: r.code });
    /* the old owner with no square left gets a new starter (world-map
       Task 6: first vacated, then a new spot — grid.place: a new square,
       its own seed and code; phase A again) */
    if (rec && was && grid.ownedBy(was).length === 0) {
      const ns = placeHome(was);
      pushLog(r, { q: ++r.seq, t: "STARTER", кому: cidTag(was), x: ns.x, y: ns.y });
    }
    console.log("[stая " + r.code + "] лабиринтът смени собственика (седалка " + seat + ")");
  }

  wss.on("connection", (ws) => {
    ws.room = null; ws.idx = -1;
    ws.adminList = (c) => adminSend(c);   // Task 3: the list right after login
    ws.on("message", (buf) => {
      let m; try { m = JSON.parse(buf.toString()); } catch (e) { return; }
      // Admin page Task 1: the admin login comes before the id line, so an
      // admin message's id never becomes a CID; an admin socket keeps none.
      if (m.t === "admin") { onAdmin(ws, m); return; }
      if (ws.admin && Object.hasOwn(ADMIN_MSG, m.t)) { ADMIN_MSG[m.t](ws, m); return; }   // Task 4
      // Самоличност per-tab (keepa self in page memory, no disk).
      if (typeof m.id === "string" && m.id && !ws.cid && !ws.admin)
        ws.cid = m.id.slice(0, 40);
      // Фаза A: {t:"home"} -> {t:"home", seed} — началното семе на този CID.
      if (m.t === "home") {
        if (!ws.cid) { refuse(ws, "refused.noId"); return; }
        // world-map Task 6: the home square — its seed, code, form, cell
        const sq = placeHome(ws.cid);
        const own = ownedBy(ws.cid);
        ws.send(JSON.stringify({ t: "home", seed: sq.seed, code: sq.code, map: sq.form,
                                 x: sq.x, y: sq.y,
                                 ...(own ? { owned: true } : {}),
                                 ...(own && own.snap ? { snap: own.snap } : {}) }));
        return;
      }
      /* Siege Task 18 fix round 1: after siegeNow the old lock's frames
         still in flight belong to the 1-seat room — dropped until the new
         lock's preload I at the wake tick (or SWAP_MS). Final review I1:
         the preload is D codes at the wake tick; the old lock's batch
         {tick: T-B+1, codes: B+D} can start at that tick too (400 ms on)
         and does not end the swap. */
      if (ws.swapFrom !== undefined && SWAP_T.has(m.t)) {
        if (Date.now() > ws.swapUntil ||
            (m.t === "I" && m.tick === ws.swapFrom &&
             Array.isArray(m.codes) && m.codes.length === DLY)) {
          endSwap(ws);
        } else return;
      }
      if (m.t === "snap") { onSnap(ws, m); return; }
      /* Task 8 (net §6.5, named contract change): {t:"conquered"} is gone;
         the win is the outcome {t:"O", tick, r:{k:"conquered"}, h}. */
      if (m.t === "O") { onOutcome(ws, m, buf); return; }
      if (m.t === "XC") { onXC(ws, m, buf); return; }
      // world-map Task 8: what is past a portal; the player's map
      if (m.t === "beyond") { onBeyond(ws, m); return; }
      if (m.t === "map") { if (ws.cid && grid) ws.send(JSON.stringify(mapOf(ws.cid, ws))); return; }
      // world-map Task 9: the wallet — points of a stay in, the balance out
      if (m.t === "earned") { onEarned(ws, m); return; }
      if (m.t === "wallet") { ws.send(JSON.stringify({ t: "wallet", points: wallets.points(ws.cid) })); return; }
      if (m.t === "join" || m.t === "create") {
        /* World-map Task 9: the whole join is one synchronous turn; a transit
           paid in it (ws.paid) is settled on every way out — seated, or the
           fee goes back (settleTransit). */
        try {
          if (ws.room) return;
          // Лоби v1 (план A.2): 'create' е отделно съобщение — не се бърка с
          // join към съществуващ код. Никът идва от профила на клиента; без
          // ник стаята е анонимна КАКТО ПРЕДИ (test-net/test-resume го правят).
          let isCreate = m.t === "create";
          // B0 T11: правилата на страницата (sessionHash hex). Липсващи = старата
          // страница. Дадени, но различни от релето = отказ още тук.
          const mRules = (m.rules === undefined || m.rules === null) ? undefined : m.rules;
          const rulesMismatch = () => {
            refuseC(ws, "refused.rules");
            console.log("[stая " + code + "] " + m.t + " с други правила — отказ");
          };
          const nick0 = String(m.nick || "").trim().slice(0, 20);
          const code = String(m.room || (isCreate && nick0
                             ? nick0.toUpperCase() + "МАЗЕ" : "DEFAULT"))
                         .slice(0, 16).toUpperCase();
          const nk = nick0.toLowerCase();
          let r = registry.get(code);
          /* World-map Task 7: the square this code is now (null for any other
             code, an old generation's or the legacy fnv1a one) and how the
             seat comes in — the value kept for it, never a later claim. */
          const sqc = (grid && /^MAZE-/.test(code)) ? grid.byCode(code) : null;
          ws.how = (m.via && VIA_HOWS.has(m.via.how)) ? m.via.how : undefined;
          /* Siege Task 18 (spec §7.2): a conquered maze always has its room —
             sleeping on its record if nothing else (a relay that dropped it).
             Its owner's MY MAZE (a conquest create on the code of its home
             record) opens it again when no seat plays there: the sleeping
             room is dropped and the owned maze is made below as before. Any
             other create on an owned code is an entry (an attack, or the
             owner into its live maze). Net §6.8 (Task 9 M2): a create on a
             sleeping maze is an entry too — it wakes it, never kills it. */
          const rec = mazes.get(code);
          if (!r && rec && rec.rules) {
            const nr = buildOwnedRoom(rec);
            if (nr) { registry.set(code, nr); r = nr; registry.clearEnded(code); }
          }
          /* World-map Task 8: the via is checked before anything else — the
             mode must fit the target (own / enter / transit / attack) and a
             portal entry (from + side) must come from the target's grid
             neighbour on that side. The seat keeps the mode (noteSeatCid);
             a portal entry is placed by the relay's portalIn (relayCmd). */
          ws.viaJoin = true;
          delete ws.portal;
          if (m.via !== undefined && !m.watch) {
            const v = viaCheck(m.via, sqc, ws.cid);
            if (!v.ok) {
              refuse(ws, "refused.via");
              console.log("[stая " + code + "] вход през портал: отказ (" + v.why + ")");
              return;
            }
            if (v.portal) ws.portal = v.portal;
          }
          /* Siege Task 18 (spec §2.2): a seat entry into an owned maze while
             this identity's ATTACK_COOL runs is refused (watching is not) —
             before anything else touches the room */
          if (r && !m.watch && ownedRec(r)) {
            // final review m3: the cool is keyed by CID — no id, no seat
            if (!ws.cid) { refuse(ws, "refused.noId"); return; }
            // world-map Task 8: ATTACK_COOL gates an attack only
            const left = NOT_ATTACK.has(ws.how) ? 0 : coolLeft(r, ws.cid);
            if (left > 0) {
              refuse(ws, "refused.cool", { ms: left });
              console.log("[stая " + code + "] вход в ATTACK_COOL — отказ (" +
                          Math.ceil(left / 1000) + " s)");
              return;
            }
          }
          /* World-map Task 9 (R12): a transit pays its fee to the maze's owner
             here, in the same turn as the seat below (settleTransit refunds it
             when no seat came of it). The entrant confirms the fee it saw
             (via.fee); a fee that changed since is refused. */
          delete ws.paid;
          if (ws.portal && ws.how === "transit" && !m.watch) {
            const fee = feeOf(sqc), to = recAt(sqc).cid;
            const key = (m.via.fee !== fee) ? "refused.fee" : wallets.pay(ws.cid, to, fee, code);
            if (key) {
              refuse(ws, key);
              console.log("[stая " + code + "] транзит: отказ (" + key + ")");
              return;
            }
            ws.paid = { fee: fee, to: to, code: code };
            console.log("[stая " + code + "] транзит: платени " + fee + " т. на собственика");
          }
          if (r && isCreate && ownedRec(r)) {
            const mine = m.conquest === true && !!ws.cid && ws.cid === r.owner &&
                         !!ownedBy(ws.cid) && ownedBy(ws.cid).code === code;
            if (mine && (r.sleeping || !r.players.some((q) => q && q.readyState === 1))) {
              dropRoom(r);
              r = null;
            } else if (r.sieged) isCreate = false;
            // (the live 1-seat maze of the win: its owner's repeat create is
            // refused.codeTaken below, as before)
          } else if (r && isCreate && r.sleeping) isCreate = false;
          /* World-map Task 7: on a square code a create is an entry when the
             square is another's, or its open room is played in now (never a
             new world over the seats inside, never refused.codeTaken). */
          if (isCreate && sqc && !rec &&
              (sqc.owner !== ws.cid || (r && r.open && roomLive(r)))) isCreate = false;
          // a join on a square code with no room and no record builds it (cold)
          const coldSq = !!(sqc && !r && !rec && !isCreate && mRules !== undefined);
          // Фаза A (спец §3.5): стаята на завладяването е частна. Чужд CID —
          // join, watch или create по кода — получава отказ, преди всичко
          // друго (и преди „create по мъртъв код“, който иначе би я закрил
          // докато създателят е в resume-прозореца).
          if (r && foreign(r, ws)) {
            refuse(ws, "refused.private");
            console.log("[stая " + code + "] чужд " + m.t + " към частна стая — отказ");
            return;
          }
          // Net §6.9 (controller ruling on a missing proto): a room with a
          // plugin set needs proto; without one only the classic wire passes
          const envelope = m.plugins !== undefined || m.worldOpts !== undefined;
          if (m.proto !== undefined && m.proto !== PROTO) {
            refuseC(ws, "refused.proto");
            console.log("[stая " + code + "] " + m.t + " с друг proto — отказ");
            return;
          }
          if (m.proto === undefined && (mRules !== undefined || envelope || (r && (r.rules || r.proto)))) {
            refuseC(ws, "refused.proto");
            console.log("[stая " + code + "] " + m.t + " без proto към стая с правила — отказ");
            return;
          }
          if (envelope && mRules === undefined) { rulesMismatch(); return; }
          // Net §6.0: the set of a room this message makes (a create, or a
          // join to a code with no room): ids from the registry (unknown =
          // refused.rules), and the page's rules must be that set's hash. A
          // join to a live room only compares rules with the room's (below).
          let mSet = null;
          if (mRules !== undefined && (isCreate || !r)) {
            const ids = m.plugins === undefined ? STD_IDS : m.plugins;
            try {
              mSet = NewCore.pluginsFor(ids, PLUGIN_REG);
              if (rulesHexOf(mSet) !== mRules) mSet = null;
            } catch (e) { mSet = null; }
            if (!mSet) { rulesMismatch(); return; }
          }
          // review M9: the declared map first — a map the relay has no file
          // for is refused by name (refused.noMap), not as a bad worldOpts
          // (the world check below would fail for the missing layout)
          const mMap = String(coldSq ? sqc.form : (m.map || "")).toLowerCase();
          if (mSet && rulesMapOf(mMap) === null) {
            refuseC(ws, "refused.noMap", { map: mMap || Maps.MAPS.default });
            console.log("[stая " + code + "] " + m.t + " с непозната карта " + JSON.stringify(mMap) + " — отказ");
            return;
          }
          // Net §6.8: worldOpts — a plain object, at most WORLD_OPTS_MAX bytes
          // of JSON, and one createWorld accepts with this set (the core is
          // the only judge of what is inside)
          if (mSet && m.worldOpts !== undefined) {
            const wo = m.worldOpts;
            let ok = isPlainOpts(wo);
            try {
              ok = ok && Buffer.byteLength(JSON.stringify(wo), "utf8") <= WORLD_OPTS_MAX;
              if (ok) NewCore.createWorld({ ...wo, ...geoOf(mMap),
                                            plugins: mSet, seed: 1, nHeroes: 1 });
            } catch (e) { ok = false; }
            if (!ok) {
              refuseC(ws, "refused.worldOpts");
              console.log("[stая " + code + "] " + m.t + " с невалиден worldOpts — отказ");
              return;
            }
          }
          const conquest = isCreate && m.conquest === true;
          if (conquest && !ws.cid) { refuse(ws, "refused.noId"); return; }
          // MAZE-код: само собственият CID и само за MY MAZE (няма заемане на
          // освободен чужд код, няма и класическа стая с частно име)
          if (/^MAZE-/.test(code) && !(r && ownedRec(r) && r.sieged) &&
              !(conquest && starterOk(ws.cid, code)) &&
              !(sqc && mRules !== undefined)) {   // world-map Task 7: squares are open
            refuse(ws, "refused.private");
            console.log("[stая " + code + "] " + m.t + " по чужд MAZE-код — отказ");
            return;
          }
          if (isCreate && r &&
              !r.players.some((q) => q && q.readyState === 1)) {
            // 'create' по мъртъв код = НОВ свят, не настаняване в гробището:
            // без живи сокет-и там няма срещу кого да се играе, а старият seed
            // ражда „различни лабиринти“ между прозорците. Стаята се закрива
            // и се маркира като приключила — последвал join получава честен
            // отказ, а не тиха замръзнала карта.
            killRoom(r, "нов мазе по същия код");
            r = null;
          }
          // Завладяването никога не сяда в чужда (жива) стая по същия код:
          // иначе държи истинска седалка, която не праща вход, и чуждата игра
          // засяда. Същото и за собствената жива стая — нова не се прави отгоре.
          // нова страница в стара стая или обратното: отказ, никога разминаване
          if (r && r.rules !== mRules) { rulesMismatch(); return; }
          if (conquest && r) {
            refuse(ws, "refused.codeTaken");
            console.log("[stая " + code + "] conquest create по зает код — отказ");
            return;
          }
          /* Siege Task 18: MY MAZE at another code than its record's (the
             record of a win at a code that was not MAZE-): the record moves
             with it when its old room is not played in. */
          if (conquest && !r && mRules !== undefined) {
            const own = ownedBy(ws.cid);
            if (own && own.code !== code && !mazes.has(code)) {
              const old = registry.get(own.code);
              if (old && old.players.some((q) => q && q.readyState === 1)) {
                refuse(ws, "refused.codeTaken");
                return;
              }
              if (old) dropRoom(old);
              dropRec(own);
              own.code = code;
              putRec(own);
            }
          }
          if (!r && !isCreate && !coldSq) {
            const en = registry.endedInfo(code);
            if (en) {
              // Линкът е за СВЪРШИЛА стая — честен отказ, не нов свят с нов
              // seed, който прилича на поемане на чуждия лабиринт.
              refuseC(ws, "refused.ended", { code: code });
              console.log("[stая " + code + "] join към приключила стая — отказ (" +
                          Math.round((Date.now() - en.at) / 1000) + " s след края)");
              return;
            }
          }
          if (!r) {
            // Една стая на играч (Adit): новата стая на НОСИТЕЛЯ замества
            // старата му — старата се закрива (ws-овете ѝ чуват "roomGone").
            // При join към ЧУЖДА стая той е гост — не пипаме неговата собствена.
            // MY MAZE стои ВЪН от правилото „една стая на играч“ в двете
            // посоки (final review I1): частната стая не закрива класическата
            // стая на същия CID (там може да седят приятели), и обратно.
            const who = (conquest || coldSq) ? "" : (ws.cid || nk || "").toLowerCase();
            // v3 identity rule: a player is his auto CID (typed name is only
            // a label). Raw clients without id fall back to the nick, so the
            // old test protocol (S3/S4) keys exactly as before.
            if (who && registry.nickRoom(who) && registry.nickRoom(who) !== code) {
              const old = registry.get(registry.nickRoom(who));
              if (old) killRoom(old, "собственикът направи нова стая");
            }
            if (who) registry.setNickRoom(who, code);
            // Броя играчи го КАЗВА първият, който отваря картата (код "ЛАБ@4"
            // или --n=4). По-рано беше резба 2..4 — трима+ клиенти нямаха шанс.
            // Siege Task 12: MY MAZE of a new-core page whose owner has a snap
            // = an owned maze with SIEGE_SEATS seats (the base below)
            // (siege Task 18, the task 12 ruling: with no snap too — the clean
            // owned maze of the seed, made by worldOpts owned below)
            const ownBase = conquest && mRules !== undefined && ownedBy(ws.cid);
            const sieged = !!(ownBase && ownBase.rules);
            /* World-map Task 7 (R4): a room on a square code is open — the
               owner's starter, or a cold square anyone enters — with
               SIEGE_SEATS seats, the ghosts pinned to the 1-seat count */
            const openSq = !sieged && mRules !== undefined && !!sqc &&
                           (coldSq || (conquest && sqc.owner === ws.cid));
            const nSeat = (sieged || openSq) ? SIEGE_SEATS : conquest ? 1 :
                          Math.max(2, Math.min(MAXN || 9999, Math.round(Number(m.N) || 2)));
            // HOT по подразбиране (v9): местата на картата НЕ се свиват до
            // дошлите — непостъпилите са обявени дупки от тик 0 и се поемат
            // и насред рунда. PAC_HOT=0 връща старото поведение за регресиите.
            // (an owned maze is always hot: its free seats are holes from 0)
            const hotOn = (sieged || openSq) ? true : (m.hot != null) ? !!m.hot
                          : (process.env.PAC_HOT === undefined ? true
                             : Number(process.env.PAC_HOT) !== 0);
            r = {
              code: code,
              seed: (m.seed >>> 0) || crypto.randomBytes(4).readUInt32BE(0),
              N: nSeat,
              hot: hotOn,
              players: hotOn ? new Array(nSeat).fill(null) : [],
              log: [], seq: 0, dropTo: -1, dropLeft: 0,
              maxT: 0, started: false, born: Date.now(), lobbyTimer: null,
              proto: m.proto === PROTO ? PROTO : 0,   // net §6.7: cut on/off
              arch: new Map(),   // седалка -> Map(тик -> код): архивът на
                                 // мъртвия се излъчва при напускане
              vac: new Map(),    // седалка -> интервали без герой (виж spanOpen)
              name: nick0 ? nick0 + " maze" : code,   // план A.4 (UI is EN)
              host: nick0,
              hid: (String(ws.cid || "").replace(/[^0-9a-f]/gi, "")
                    .slice(0, 6).toUpperCase() || "GUEST"),
              map: String(m.map || "").slice(0, 40).toLowerCase(),
            };
            // B0 T11: стая на новото ядро — правила + архив на командите
            if (mRules !== undefined) {
              r.rules = mRules; r.cmds = new Map();
              // net §6.0/§6.8: the envelope, stored and returned unchanged
              r.plugins = mSet.map((p) => p.id);
              r.pluginSet = mSet;
              r.worldOpts = (isCreate && m.worldOpts !== undefined) ? m.worldOpts : {};
            }
            if (coldSq) {
              /* World-map Task 7: a cold square — its own seed and form, its
                 player (if any) the creator; nobody owns it until it is won */
              r.kind = "conquest";
              r.mode = "conquest";
              r.creator = sqc.owner;
              r.ownerSeat = 0;
              r.seed = sqc.seed;
              r.map = sqc.form;
              markRoom(r, sqc);
              r.worldOpts = { mode: "conquest" };
            }
            if (conquest) {
              // Едно място, лабиринтът от началното семе на създателя, режимът
              // и coolTicks пътуват със стаята (welcome, bundle, mapOptsOf).
              // Невалиден coolTicks (не положително цяло) се ПРЕНЕБРЕГВА:
              // ядрото взима своя COOLDOWN_TICKS, всички страни — същото.
              r.kind = "conquest";
              r.mode = "conquest";
              r.creator = ws.cid;
              r.ownerSeat = 0;   // net §6.3а: the maze's one seat is its owner's
              // world-map Task 6: the room is on the creator's home square
              const hs = openSq ? sqc : placeHome(ws.cid);
              markRoom(r, hs);
              r.seed = hs.seed;
              if (!r.rules && Number.isInteger(m.coolTicks) && m.coolTicks > 0)
                r.coolTicks = Math.max(RelayNumbers.COOL_MIN, Math.min(RelayNumbers.COOL_MAX, m.coolTicks));
              // I1: табът вече притежава лабиринта си — новата стая е завладяна
              // от самото начало (не опит 1 без собственик)
              const own = ownedBy(ws.cid);
              if (own) {
                r.owner = ws.cid;
                r.ownedAt = own.ownedAt;
                r.ownedHash = own.ownedHash;
                pushLog(r, { q: ++r.seq, t: "OWNED", tick: own.ownedAt });
                // B0 T11: снимката на лабиринта е началото на новия свят
                // (само за новото ядро: старото не я чете)
                /* Siege Task 12: the owned world keeps the ghost count of
                   the conquest (the 1-seat world of these rules and seed),
                   whatever its seats: it travels in worldOpts, so the page
                   and every catch-up build the same world. */
                if (sieged) {
                  r.sieged = true;
                  pinGhosts(r);
                  /* Siege Task 18: no snap yet (it never reached the relay) =
                     the clean owned maze of the seed, built so by worldOpts */
                  if (!own.snap) r.worldOpts.owned = true;
                }
                if (own.snap && r.rules) {
                  r.base = own.snap.data;
                  pushLog(r, { q: ++r.seq, t: "BASE", tick: own.snap.tick,
                               hash: own.snap.hash });
                  /* Fix round 1 (I1, net §6.8): the close snap holds the
                     owner's exit, so its hero is out in the base. MY MAZE
                     brings it in at tick 0 the way the wake brings its
                     entrant in: a hole [0, 0) that closes at once = "out"
                     then "in" at tick 0 in every catch-up; the owner's page
                     stages the same "in" at tick 0 (relay-net onWelcome). */
                  r.vac.set(r.ownerSeat, [[0, 0]]);
                }
              }
            }
            if (openSq) { r.open = true; pinGhosts(r); }
            registry.set(code, r);
            r.afterStart = () => seatsChanged(r);   // Task 9: doStart's steward
            // нов свят по същия код = нов живот: старият белег „приключила“
            // не бива да виси над жива стая (marker-ът важи само когато стаята
            // я няма — тук я има)
            registry.clearEnded(code);
            console.log("[staya " + code + "] nova, seed=" + r.seed + ", N=" + r.N +
                        (nick0 ? " · стопанин " + nick0 : ""));
          }
          /* Task 9 (net §6.8): the empty maze. A player wakes it from the
             snap. Task 19 fix round 1: a watcher gets the frozen snap bundle
             (sleepBundleOf) and the room sleeps on — nothing runs. */
          if (r.sleeping) {
            if (m.watch) { watchAsleep(r, ws); return; }
            wakeRoom(r, ws, nick0);
            entered(r, ws);              // Siege Task 18; world-map Task 8
            return;
          }
          if (r.started) {
            /* v9 (G2): в HOT стаята местата остават ОТВОРЕНИ и насред рунда.
               Който казва „искам да играя", поема обявена дупка през СЪЩИя път
               като resume-а (giveSeat → BACK/takers, общ тик на възкресение),
               вместо да се свива до наблюдател. m.watch = изрично „само
               гледам" и заобикаля поемането. Няма свободна седалка или архивът
               е дупка = отказ с причина, после наблюдение — без кърпа. */
            if (r.hot && !m.watch) {
              // the owner first gets its own seat back; nobody else gets it
              const order = [];
              if (Number.isInteger(r.ownerSeat) && r.owner && ws.cid === r.owner)
                order.push(r.ownerSeat);
              for (let sIdx = 0; sIdx < r.N; sIdx++) if (!order.includes(sIdx)) order.push(sIdx);
              for (const sIdx of order) {
                if (!r.free || !r.free.has(sIdx)) continue;
                if (reserved(r, sIdx, ws)) continue;
                if (r.pending && r.pending.has(sIdx)) continue;   // §6.7: away, kept for its holder
                const occ = r.players[sIdx];
                if (occ && occ.readyState === 1) continue;
                if (!ws.nick) ws.nick = nick0;   // the seat's label (siege Task 18)
                if (giveSeat(r, ws, sIdx, null, true)) {
                  entered(r, ws);          // Siege Task 18; world-map Task 8
                  console.log("[stая " + code + "] late join: " +
                    (nick0 || "гост") + " поема седалка " + sIdx +
                    " (hot · насред рунд · тик " + r.maxT + ")");
                }
                return;
              }
            }
            // late-join v1 (MECH §2, P3-lite): ако няма какво да се поеме,
            // закъснелият Е наблюдател без седалка. Bundle-ът се сглобява ОТ
            // АРХИВА: snapshot на T0 + опашка до последно пълно покритие.
            // Дупка или твърде къс архив = ОТКАЗ, никога кърпа с нули.
            watchRunning(r, ws);
            return;
          }
          let seat;
          if (r.hot) {
            seat = -1;
            for (let sIdx = 0; sIdx < r.N; sIdx++) {
              const p = r.players[sIdx];
              if (reserved(r, sIdx, ws)) continue;
              if (!p || p.readyState !== 1) { seat = sIdx; break; }
            }
          } else {
            seat = r.players.length;
            if (seat >= r.N || reserved(r, seat, ws)) seat = -1;
          }
          if (seat < 0) {
            ws.send(JSON.stringify({ t: "full", runд: false }));
            return;
          }
          // Уникалност на ника в стаята (план A.2): сблъсък -> авто-суфикс
          // "#k" + сигнал {t:"nick"} към клиента (уникалността е задължителна,
          // суфиксът е уговореният избор).
          let nick = nick0;
          if (nick) {
            const taken = new Set();
            for (const p of r.players) if (p && p.nick) taken.add(p.nick.toLowerCase());
            if (taken.has(nick.toLowerCase())) {
              let k = 2;
              while (taken.has(nick0.toLowerCase() + "#" + k)) k++;
              nick = nick0 + "#" + k;
              ws.send(JSON.stringify({ t: "nick", taken: nick0, use: nick }));
            }
          }
          ws.nick = nick;
          ws.room = r; ws.idx = seat; ws.__idx = seat;
          ws.rx = 0; ws.tx = 0; ws.dropFor = 0;
          if (r.hot) r.players[seat] = ws;
          else r.players.push(ws);
          noteSeatCid(r, seat, ws);
          if (r.cmds) noteFrom(r, ws, oFrontier(r) + 1);   // fix round 2 (I2)
          const nLive = r.players.filter((p) => p && p.readyState === 1).length;
          console.log("[staya " + code + "] +1 (" + nLive + "/" + r.N + ")");
          if (!r.hot && r.players.length === r.N) doStart(r);
          // Siege Task 12: an owned maze starts with its owner, as the 1-seat
          // maze did; the other seats are holes from tick 0 (doStart)
          // world-map Task 7: an open square starts with its first seat
          if (r.hot && (nLive === r.N || (r.sieged && seat === r.ownerSeat) || r.open)) doStart(r);
          entered(r, ws);                // Siege Task 18; world-map Task 8
          return;
        } finally { settleTransit(ws); }
      }
      // 'start' = "пусни с каквито има". Без него стаята с 6 места чака
      // шестима и solos-ът никога не тръгва. Броят на картата става колкото
      // са на масата ВЕЧЕ; закъснелите влизат в следващия рунд.
      if (m.t === "start" && ws.room) {
        const r = ws.room;
        if (r.started) return;
        const live = r.players.filter((p) => p && p.readyState === 1);
        if (live.length < 1) return;
        // ЧОВЕШКИ СТАРТ (8 ное 2026): копчето/клавишът в готовността праща
        // now:1 — човек, който е натиснал, иска игра сега, не да гледа
        // празен екран до изтичане на прозореца. Закъснелите не се
        // заключват: в гореща стая стол се поема и насред рунда.
        if (m.now) { doStart(r); return; }
        // НЕПЪЛНА маса: бави се САМО ако някой е поискал прозорец
        // (PAC_LOBBY>0). По подразбиране той е 0 и играта тръгва с каквито
        // са дошли: самият създател не чака непознат, а закъснелият поема
        // седалка насред рунда — един и същи seed, един и същ свят.
        if (LOBBY_MS > 0 && live.length < r.N &&
            Date.now() - (r.born || 0) < LOBBY_MS) {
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
      /* P2 resume: връщащият се играч праща ПЪРВОТО съобщение на новия
         socket вместо join — ако седалката му все още виси (прозорец).
         Отговорът е bundle като на наблюдател (snapshot + опашка) + маркер
         seat; страницата влиза в ИГРА от средата на потока (resumeAt).
         Няма прозорец / жив окупатор / счупен архив = отказ — без кърпи:
         фалшивият свят е по-лош от менюто (урок 0.2516). */
      if (m.t === "resume") {
        const code = String(m.room || "DEFAULT").toUpperCase();
        const r = registry.get(code);
        const seat = Math.round(Number(m.seat));
        if (r && foreign(r, ws)) { refuse(ws, "refused.private"); return; }
        if (!r || !r.started || r.sleeping) {   // Task 9: no seat to resume
          refuseC(ws, "refused.noRound", { code: code });
          return;
        }
        // B0 T11 fix: симетрично с join — правилата на страницата и стаята
        if ((m.rules === null ? undefined : m.rules) !== r.rules) {
          refuseC(ws, "refused.rules");
          return;
        }
        if (!(seat >= 0 && seat < r.N)) {
          refuseC(ws, "refused.badSeat", { seat: String(m.seat).slice(0, 16) });
          return;
        }
        const old = r.players[seat];
        const pd = r.pending && r.pending.get(seat);
        // net §6.7: a cut seat's socket may still be open — the seat is away
        if ((old && old !== ws && old.readyState === 1 && !(pd && pd.cut)) ||
            reserved(r, seat, ws)) {
          refuseC(ws, "refused.seatTaken", { seat: seat });
          return;
        }
        if (pd && pd.cut) {
          // BACK after away: the hole closes at a common tick (a refused
          // bundle turns the away into out via pd.release)
          giveSeat(r, ws, seat, pd, true);
          return;
        }
        // BACK-режим (DESIGN-hotjoin-v1): изтекъл прозорец ≠ отказ. Седалка
        // в r.free е дупка с ПЪЛЕН архив (нулите са обявено правило).
        // Връщането затваря дупката от общ тик C и връща героя; нулите
        // преди C остават изиграни — никой не кърпи минало.
        const back = !pd && r.free && r.free.has(seat);
        if (!pd && !back) {
          refuseC(ws, "refused.seatGone", { seat: seat });
          return;
        }
        /* Final review I2 (spec §2.2): a BACK onto a seat that went out of
           an owned maze is a new entry — ATTACK_COOL holds here as on
           join/create (an away seat, pd.cut above, has not gone out) */
        if (back && ownedRec(r)) {
          if (!ws.cid) { refuse(ws, "refused.noId"); return; }   // final review m3
          const left = coolLeft(r, ws.cid);
          if (left > 0) {
            refuse(ws, "refused.cool", { ms: left });
            console.log("[stая " + code + "] resume в ATTACK_COOL — отказ (" +
                        Math.ceil(left / 1000) + " s)");
            return;
          }
        }
        giveSeat(r, ws, seat, pd, back);
        return;
      }
      if (m.t === "leave" && ws.room && ws.idx >= 0) {
        endSwap(ws);                    // final review m1
        const r = ws.room, seat = ws.idx;
        if (r.players[seat] === ws) {
          ws.left = true;
          endTransit(r, seat);          // world-map Task 9 (R14): it leaves
          if (r.takers && r.takers.get(seat) && r.takers.get(seat).ws === ws) {
            r.takers.delete(seat);
            r.players[seat] = null;
            if (r.free) r.free.add(seat);
          } else if (r.pending && r.pending.get(seat) && r.pending.get(seat).cut) {
            expireAway(r, seat, r.pending.get(seat), deadOf(m.dead));   // §6.7: away -> out now
          } else {
            if (r.pending && r.pending.has(seat)) {
              const pd = r.pending.get(seat);
              r.pending.delete(seat);
              clearInterval(pd.iv);
              clearTimeout(pd.timer);
              if (!pd.quiet) pauseSend(r, seat, 0);
            }
            releaseSeat(r, seat, "out");   // net §6.7: leave after exit = out
            // Siege Task 18: out of an owned maze; В4: from the death when
            // the page says it died (dead ms ago), else from now
            const dead = deadOf(m.dead);
            coolSeat(r, ws.cid, dead === null ? 0 : Date.now() - dead, dead !== null, seat);
          }
          try { ws.close(); } catch (e) {}
          seatsChanged(r);              // Task 9: the steward; the XC queue
        }
        return;
      }
      /* B0 T11: {t:"X", tick, c} — команда (ruling R1: X, защото {t:"C"} е
         отказът и bundle-ът). Само от седнал играч в стая на новото ядро;
         над CMD_MAX байта или тик не цяло = мълчком навън. Релето не
         проверява c: applyCmd на ядрото отказва еднакво при всички. Отива
         при ОСТАНАЛИТЕ (като I — изпращачът си я прилага сам) и при
         наблюдателите като {t:"X", tick, seat, c}; архивира се в r.cmds.
         Task 8 (net §6.2, named contract change): from ANY seat (the old
         owner-only rule is gone). {t:"X", tick, ref} is a carried XC: the
         relay archives and forwards the stored (seat, c) of the request;
         only its current carrier may stamp it, once, while the id still
         waits (siege answers В7: an id held XC_HOLD_MS is dropped). Every
         drop rule here is one the sender checks before it applies the cmd
         (relay-net.js sendCmd / sendCmdAs; for the hold: the XR / carry
         says hold, the carrier stamps only within hold/2 of receiving it
         and drops it unstamped after). The archive's bound: pruning below each
         accepted steward snap (moveBase) times the per-tick limits —
         X_PER_TICK (4) per sending seat per tick, CMD_MAX (1024 B) each. */
      if (m.t === "X") {
        const r = ws.room;
        if (!r || !r.cmds || ws.watch || ws.idx < 0 || r.players[ws.idx] !== ws) return;
        if (!seatLive(r, ws.idx)) return;      // net §6.7: a cut seat sends nothing
        if (buf.length > CMD_MAX || !Number.isInteger(m.tick)) return;
        const xe = m.ref !== undefined ? (r.xc && r.xc.get(m.ref)) : null;
        if (m.ref !== undefined && !(xe && xe.cws === ws)) return;
        if (!xe && m.c === undefined) return;
        if (!xe && relayOnly(m.c)) return;   // world-map Task 8: the relay's alone
        const top = topOf(r, ws.idx);
        if (m.tick <= top || m.tick > top + X_HORIZON) return;
        let list = r.cmds.get(m.tick);
        // the per-tick cap counts what this socket's seat sent (a carried X
        // is the carrier's: [seat, c, carrier])
        if (list && list.filter((e) => (e.length > 2 ? e[2] : e[0]) === ws.idx).length >= X_PER_TICK) return;
        if (!list) r.cmds.set(m.tick, (list = []));
        const xs = xe ? xe.seat : ws.idx, xcmd = xe ? xe.c : m.c;
        list.push(xe ? [xs, xcmd, ws.idx] : [xs, xcmd]);
        if (xe) xcLanded(r, xe, m.tick);
        const out = JSON.stringify({ t: "X", tick: m.tick, seat: xs, c: xcmd });
        const to = [];
        for (const p of r.players) {
          if (p === ws || !p || p.readyState !== 1) continue;
          if (r.free && r.free.has(p.__idx) &&
              !(r.takers && r.takers.has(p.__idx))) continue;
          p.send(out);
          to.push(p.__idx);
        }
        for (const wt of (r.watch || []))
          if (wt.readyState === 1) wt.send(out);
        pushLog(r, { q: ++r.seq, t: "X", от: ws.idx, към: to, tk: m.tick,
                     ...(xe ? { за: xs, xc: xe.id } : {}) });
        return;
      }
      // 'N' = NACK (искат се закъснели входове) — без него дупката е фатална.
      if ((m.t === "I" || m.t === "F" || m.t === "H" || m.t === "p" ||
           m.t === "N") && ws.room) {
        const r = ws.room;
        if (ws.watch) return;   // наблюдателят само слуша; вход от него няма
        ws.rx = (ws.rx || 0) + 1; ws.lastRx = Date.now();
        /* Net §6.7: a cut seat's socket stays open. Its late I/F are
           forwarded with the archive's codes before the hole and 0 inside
           it — they never move the archive, the frontier or the clocks. */
        const zomb = ws.idx >= 0 && r.players[ws.idx] === ws && r.free &&
                     r.free.has(ws.idx) && !(r.takers && r.takers.has(ws.idx));
        if (zomb) {
          if (m.t !== "I" && m.t !== "F") return;
          const za = r.arch && r.arch.get(ws.idx);
          const old = (t) => (za && za.has(t) ? za.get(t) : 0);
          if (m.t === "I" && Array.isArray(m.codes))
            for (let i = 0; i < m.codes.length; i++) m.codes[i] = old(m.tick + i);
          else if (m.t === "F") m.code = old(m.tick);
        }
        if (!zomb && typeof m.tick === "number" && m.tick > r.maxT) r.maxT = m.tick;
        if (!zomb) notePos(ws, m);   // от тук релето знае КОЙ КЪДЕ е (виж по-горе)
        if (m.t === "p" && ws.idx >= 0 && r.players[ws.idx] === ws) {
          // net §6.7: a hidden tab's pause holds the LAG_CUT clock (HOLD_MS)
          const now = Date.now();
          if (m.on) { ws.pausedUntil = now + PEER_PAUSE_MS; ws.pauseSince = ws.pauseSince || now; }
          else { ws.pausedUntil = now; ws.pauseSince = 0; }
        }
        // Task 9: a seated seat's H checks the steward's snap at that tick
        if (m.t === "H" && ws.idx >= 0 && r.players[ws.idx] === ws)
          noteH(r, ws.idx, m.tick, m.h);
        if (r.takers && (m.t === "I" || m.t === "F")) {
          const tk = r.takers.get(ws.idx);
          if (tk && tk.ws === ws) {
            // Първият вход на поемателя: дупката се затваря от общ тик,
            // СМЯТАН от измерените позиции на живите, а не от 25 на око.
            const rev = revivalTick(r, Date.now(), ws);
            const at = Math.max(tk.at, rev.at);
            console.log("[stая " + r.code + "] BACK за седалка " + ws.idx +
                        " от тик " + at + " · измерено " + rev.measured +
                        " · долна граница " + rev.guess +
                        " · табла без доказателство: " + rev.unknown);
            r.takers.delete(ws.idx);
            r.free.delete(ws.idx);
            seedTop(r, ws.idx, at - 1);   // B0 T11 fix 2: общият тик на BACK
            noteFrom(r, ws, at);          // fix round 2 (I2): seated from BACK
            const kind = backKind(r, ws.idx);   // net §6.7: back | in
            spanClose(r, ws.idx, at, kind);  // поемателят проговори: дупката свърши
            // world-map Task 8 (R3): the portalIn on its in tick, to all
            // (the taker too: its own in comes from this BACK), before BACK
            const pc = relayCmd(r, at, ws.idx, ws);
            if (pc) sendX(r, at, ws.idx, pc, null);
            const backMsg = JSON.stringify({ t: "BACK", seat: ws.idx, from: at, kind: kind });
            // BACK-ът отива и към поемателя: на неговата страница няма
            // ls.out за СВОЯТА седалка (тя е в replay-а), затова revive-ът
            // му идва от същия общ тик, а не от локачен часовник.
            for (const p of r.players)
              if (p !== null && p.readyState === 1) p.send(backMsg);
            for (const w of (r.watch || []))
              if (w.readyState === 1) w.send(backMsg);
            pushLog(r, { q: ++r.seq, t: "BACK", seat: ws.idx, from: at,
                         мерен: rev.measured, граница: rev.guess,
                         бездоказ: rev.unknown });
          }
        }
        // Архив на входовете: всичко, което мина през релето, е и това,
        // което останалите са МОГЛИ да получат (входовете пътуват само
        // през релето). При напускане този архив става потокът на мъртвия.
        if (m.t === "I" || m.t === "F") zeroInHole(r, ws.idx, m);
        if ((m.t === "I" || m.t === "F") && r.arch && !zomb) {
          let a = r.arch.get(ws.idx);
          if (!a) { a = new Map(); r.arch.set(ws.idx, a); }
          if (m.t === "I" && Array.isArray(m.codes))
            for (let i = 0; i < m.codes.length; i++) a.set(m.tick + i, m.codes[i] | 0);
          else if (m.t === "F") a.set(m.tick, m.code | 0);
          // B0 T11 fix: фронтът на седалката за X-прозореца (само в стая
          // на новото ядро — старата стая не носи r.top)
          // fix 2: само цял тик >= текущия фронт, и скок не над TOP_JUMP —
          // дробен тик или огромен скок не местят фронта
          if ((r.cmds || cutOn(r)) && Number.isInteger(m.tick)) {
            const top = topOf(r, ws.idx);
            const hi = m.t === "I" && Array.isArray(m.codes)
              ? m.tick + m.codes.length - 1 : m.tick;
            // (началото на batch-а нормално е ПОД фронта — той носи опашка
            // от минали тикове; мери се краят hi)
            if (m.tick >= 0 && hi > top && hi <= top + TOP_JUMP) {
              r.top.set(ws.idx, hi);
              ws.topAt = Date.now();     // fix round 3: not stalled
              noteTop(r);                // net §6.5 (fix round 2, I2)
            }
          }
        }
        const to = [];
        for (const p of r.players) {
          if (p === ws || !p || p.readyState !== 1) continue;
          if (r.free && r.free.has(p.__idx) &&
              !(r.takers && r.takers.has(p.__idx))) continue; // мъртвият не
              // слуша; поемателят на дупка е жив клиент — целият свят му
              // тръбва (резюме-бундълът свършва на C, после редовете идват
              // по нормалния път)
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
    ws.on("close", () => cidMaybeGone(ws.cid));   // world-map Task 6: vacating
    ws.on("close", () => {
      endSwap(ws);                      // final review m1
      const r = ws.room; if (!r) return;
      if (ws.watch) {
        // наблюдател: няма седалка, няма V-правило — просто си отива
        const wi = (r.watch || []).indexOf(ws);
        if (wi >= 0) r.watch.splice(wi, 1);
        return;
      }
      const seat = ws.idx;
      if (r.players[seat] !== ws) return;   // заменен socket (resume-замяна)
      seatsChanged(r);                      // Task 8/9: the next seat carries
      const rest = () => { if (registry.get(r.code) === r && !r.sleeping) restRoom(r); };
      const gone = () => allGone(r) && (!r.pending || r.pending.size === 0);
      if (ws.left) {
        if (allGone(r)) rest();
        return;
      }
      if (r.takers && r.takers.get(seat) && r.takers.get(seat).ws === ws) {
        // Поемателят си отиде без нито един вход: BACK не е бил изпратен,
        // дупката продължава по правило. Седалката остава свободна и може
        // да се поеме отново (от същия след презареждане или от друг).
        r.takers.delete(seat);
        r.players[seat] = null;
        if (r.free) r.free.add(seat);
        endTransit(r, seat);            // world-map Task 9: the seat is freed
        if (allGone(r)) rest();
        return;
      }
      if (r.pending && r.pending.get(seat) && r.pending.get(seat).cut) {
        // net §6.7: a cut seat's socket closed — it stays away till AWAY_MS
        if (gone()) rest();
        return;
      }
      if (!r.started || RESUME_MS <= 0){
        // Стара схема: веднага дупка + правило (MECH §2). До старт няма
        // какво да чака; PAC_RESUME_MS=0 я връща за регресионните тествания.
        releaseSeat(r, seat, "out");
        endTransit(r, seat);            // world-map Task 9: out at once
        if (allGone(r)) rest();
        return;
      }
      if (cutOn(r) && LAG_CUT > 0) {
        /* Net §6.7: a proto room does not pause for a closed socket. The
           seat has LAG_CUT to resume (the others stall at most that long),
           then it is cut — away, its hole from its frontier. */
        r.pending = r.pending || new Map();
        if (!r.pending.has(seat)) {
          const pd = { cut: false, quiet: true, iv: 0, timer: 0, release: null,
                       cid: ws.cid || "" };
          pd.release = () => {
            if (registry.get(r.code) !== r || r.pending.get(seat) !== pd) return;
            r.pending.delete(seat);
            clearTimeout(pd.timer);
            cutSeat(r, seat);
          };
          pd.timer = setTimeout(pd.release, LAG_CUT);
          r.pending.set(seat, pd);
          pushLog(r, { q: ++r.seq, t: "PEND", seat: seat, ms: LAG_CUT });
        }
        return;
      }
      /* P2 resume (DESIGN-resume-p2 D1–D3): седалката НЕ умира веднага.
         W секунди поддържана обща пауза + право {t:"resume"} да върне
         играча на МЯСТОТО. Изтече ли прозорецът — стар V-път. Масов F5
         (всички едновременно) не трие стаята: тя живее, докато последният
         прозорец се затвори, после wipe. Без keepalive паузата се яде от
         10-сек. drop-бюджет и играта умира (репро B). */
      r.pending = r.pending || new Map();
      if (!r.pending.has(seat)) {
        const pd = { iv: 0, timer: 0, release: null,
                         cid: ws.cid || "" };
        const release = () => {
          if (registry.get(r.code) !== r) return;      // стаята вече я няма
          if (!r.pending.has(seat)) return;         // вече освободена
          r.pending.delete(seat);
          clearInterval(pd.iv);
          clearTimeout(pd.timer);
          pauseSend(r, seat, 0);
          releaseSeat(r, seat, "away");   // net §6.7: a closed socket is away
          endTransit(r, seat);            // world-map Task 9: the window ran out
          seatsChanged(r);
          if (gone()) rest();
        };
        pd.release = release;
        pd.timer = setTimeout(release, RESUME_MS);
        r.pending.set(seat, pd);
        pauseSend(r, seat, 1);
        pd.iv = setInterval(() => pauseSend(r, seat, 1), PAUSE_KEEP_MS);
        pushLog(r, { q: ++r.seq, t: "PEND", seat: seat, ms: RESUME_MS });
        console.log("[stая " + r.code + "] седалка " + seat + " увисна — " +
                    "resume прозорец " + (RESUME_MS / 1000) + " s (обща " +
                    "пауза); после дупка");
      }
      if (gone()) rest();
    });
  });
  /* World-map Task 6: load the world before listening — the grid from its
     squares, the records (their sleeping mazes) and the known lists. A data
     file the store refuses rejects here: the relay does not start (R10). */
  return store.loadAll().then((d) => {
    grid = createGrid({ world: WORLD, squares: d.squares, rnd: () => crypto.randomInt(2 ** 31) });
    for (const rec of d.records) {
      if (Array.isArray(rec.plugins)) {
        try { rec.pluginSet = NewCore.pluginsFor(rec.plugins, PLUGIN_REG); }
        catch (e) { console.log("[свят] запис " + rec.code + ": добавките не се намериха — " + e.message); }
      }
      mazes.set(rec.code, rec);
      if (onSquare(rec)) recCell.set(cellOf(rec.x, rec.y), rec.code);
      if (rec.rules && rec.pluginSet && !registry.has(rec.code)) {
        const nr = buildOwnedRoom(rec);
        if (nr) registry.set(rec.code, nr);
      }
    }
    for (const [cid, l] of Object.entries(d.known)) known.set(cid, l.slice());
    wallets.load(d.wallets);       // world-map Task 9
    // every owner is offline at the start: back within RESUME_MS or vacated
    const now = Date.now();
    for (const sq of grid.all()) if (sq.owner !== null) offSince.set(sq.owner, now);
    console.log("[свят] " + (DATA_PATH ? "файл " + DATA_PATH : "само в паметта") + ": " +
                d.squares.length + " квадрата, " + d.records.length + " записа");
    return new Promise((resolve) => srv.listen(port, "0.0.0.0", () => resolve(srv)));
  });
}

if (require.main === module) {
  const PORT = Number(process.env.PAC_PORT || 8766);
  startServer(PORT).then(() => {
    console.log("HOST SERVER : http://0.0.0.0:" + PORT +
      " — другата машина отваря http://<IP-na-hosta>:" + PORT);
    console.log("оглед: curl http://127.0.0.1:" + PORT + "/debug  ·  дупка: /drop?room=X&to=1&n=8");
  }, (e) => {
    // R10: an unreadable data file stops the relay; the file stays as it is
    console.error("[свят] релето НЕ тръгва: файлът с данни " + DATA_PATH +
                  " не се чете — " + e.message);
    process.exit(1);
  });
}
module.exports = { startServer, trimRecords };
