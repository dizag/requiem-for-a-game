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
const RelayNumbers = require("./src/config/relay-numbers.cjs");
const { RelayEvents } = require("./server/events.cjs");
const { RoomRegistry } = require("./server/rooms/room-registry.cjs");
const { ArchiveRing } = require("./server/rooms/archive-ring.cjs");
const { RoomTimeline } = require("./server/rooms/room-timeline.cjs");
const { RoomMaps } = require("./server/rooms/room-maps.cjs");
const { SeatQueries } = require("./server/rooms/seat-queries.cjs");
const { Seats } = require("./server/rooms/seats.cjs");
const { SnapJudge } = require("./server/rooms/snapshots.cjs");
const { ResumeWindow } = require("./server/rooms/resume-window.cjs");
const { Outcomes } = require("./server/rooms/outcomes.cjs");
const { Lockstep, isRelayOnly } = require("./server/rooms/lockstep.cjs");
const { FrameRelay } = require("./server/rooms/frame-relay.cjs");
const { RoomSleep, allGone } = require("./server/rooms/room-sleep.cjs");
const { RoomWake } = require("./server/rooms/room-wake.cjs");
const { AdminFeed } = require("./server/admin/admin-feed.cjs");
const { HttpRoutes } = require("./server/http/routes.cjs");
const { refuse, refuseC, sendX } = require("./server/protocol/wire.cjs");
const { SeatHandover } = require("./server/rooms/seat-handover.cjs");
const { JoinFlow } = require("./server/join/join-flow.cjs");
const { STEPS } = require("./server/join/steps.cjs");
const { MazeRecords, trimRecords } = require("./server/world/maze-records.cjs");
const { HomeSquares } = require("./server/world/home-squares.cjs");
const { Conquest } = require("./server/world/conquest.cjs");
const { MapKnowledge } = require("./server/world/map-knowledge.cjs");
const { Vacancy } = require("./server/world/vacancy.cjs");
const { Cooldowns } = require("./server/transit/cooldowns.cjs");
const { Transits } = require("./server/transit/transits.cjs");
const { PortalEntry, VIA_HOWS } = require("./server/portal/portal-entry.cjs");
const { OwnerCommands } = require("./server/owner/owner-commands.cjs");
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

// worldOpts' shape (isPlainOpts): server/join/steps-envelope.cjs (Task 13)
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
/* World-map Task 6: the HOME_MAX cap of the records — trimRecords lives
   in server/world/maze-records.cjs (re-exported below, as before). */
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

/* SOLID split Task 2: the scene's time line of the seats (holes, X
   frontier), the room log, the common pause and the revival tick —
   server/rooms/room-timeline.cjs. No state of its own: one instance. */
const timeline = new RoomTimeline({ logMax: LOG_MAX, staleMs: STALE_MS,
                                    tickMs: TICK_MS, margin: MARGIN });

/* World-map Task 8 (R3): the commands only the relay stamps — the
   entrant's portalIn (Lockstep.relayCmd, server/rooms/lockstep.cjs). A
   client never sends one: Lockstep/FrameRelay and OwnerCommands drop it. */
const RELAY_ONLY = new Set(["portalIn"]);
/* World-map Task 8: the entry modes that are no attack — no alert, not
   counted, no ATTACK_COOL (in or out). A seat with no mode is an attack,
   as before the modes. */
const NOT_ATTACK = new Set(["transit", "enter", "own"]);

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
  // SOLID split Task 12: the routes (HttpRoutes) are the "request"
  // listener, added below once every part they read is built
  const srv = http.createServer();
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

  // SOLID split Task 2: the map a room declares, its options and its
  // catch-up bundle (server/rooms/room-maps.cjs)
  const roomMaps = new RoomMaps({ maps: Maps, mazesDir: __dirname + "/mazes", fs,
                                  catchup: Catchup, coreOf });


  /* World-map Task 6: НАЧАЛНИЯТ ЛАБИРИНТ е квадрат от световната мрежа
     (relay-world.cjs). {t:"home"} поставя CID-а (grid.place: същият
     квадрат, докато го държи); семето, кодът и формата са на квадрата.
     Мрежата, записите и познатите квадрати минават през контролера
     (relay-store.cjs): всяка промяна се праща без чакане (играта никога
     не чака диска); при старт всичко се зарежда преди listen. */
  const storeErr = (what) => (e) =>
    console.log("[свят] запис в хранилището (" + what + ") не мина — " + e.message);
  // the grid of the home squares (homes.grid: set by homes.load before
  // listen) and the records of the conquered mazes (SOLID split Task 3);
  // who knows which squares and the player's map (Task 4)
  const homes = new HomeSquares({ store, world: WORLD, rnd: () => crypto.randomInt(2 ** 31),
                                  onStoreErr: storeErr,
                                  addKnown: (cid, x, y) => events.emit("homeKnown", cid, x, y) });
  const records = new MazeRecords({ store, homeMax: RelayNumbers.HOME_MAX, onStoreErr: storeErr,
                                    homeSq: (cid) => homes.homeSq(cid) });
  const knowledge = new MapKnowledge({ homes, records, store, world: WORLD, onStoreErr: storeErr,
                                       tagOf: cidTag,
                                       socketsOf: (cid) => [...wss.clients].filter((c) => c.cid === cid) });
  // a placed home square becomes known (HomeSquares emits, MapKnowledge
  // listens: no cycle); subscribed before load and listen, so before any placeHome
  events.on("homeKnown", (cid, x, y) => knowledge.addKnown(cid, x, y));
  /* SOLID split Task 9: who plays now (SeatQueries: seatLive, reserved,
     liveCount). No state and no collaborators, so it is built first:
     Conquest and OwnerCommands read it, and Seats (built after them) too. */
  const seatQueries = new SeatQueries();
  /* SOLID split Task 8: a maze changes hands (Conquest) — pinGhosts, the
     seats that came in as an attack, the two win paths and the loser's
     starter. Built before Transits/Cooldowns, which take its seatAttacks/
     attackersIn; its lost/owned notices go out as "tellCid", which the root
     hands to transits.toCid below (Transits is the higher one). */
  const conquests = new Conquest({ records, homes, knowledge, timeline, events,
                                   seatLive: (r, i) => seatQueries.seatLive(r, i),
                                   notAttack: NOT_ATTACK, tagOf: cidTag, roomMaps,
                                   createWorld: NewCore.createWorld });
  /* SOLID split Task 6: the owner's notices of the seats that came in and
     the transit's settlement (Transits), ATTACK_COOL (Cooldowns), and the
     checks of a way in — via, the private room, beyond (PortalEntry).
     seatAttacks/attackersIn are Conquest's (Task 8). */
  const transits = new Transits({ wallets, records, homes, knowledge, events, timeline,
                                  seatAttacks: (r, i) => conquests.seatAttacks(r, i),
                                  attackersIn: (r) => conquests.attackersIn(r), tagOf: cidTag,
                                  clients: () => wss.clients });
  // Conquest's lost/owned notices reach every socket of the identity
  // (subscribed before listen, so before any win)
  events.on("tellCid", (cid, msg) => transits.toCid(cid, msg));
  /* SOLID split Task 7: the owner's commands (XC) and each seat's last
     occupant. Its constructor subscribes "transitEnded" (a queued command
     aimed at an ended transit dies with it, owner: ok:false) — built before
     listen, so before any endTransit. seatLive/reserved are SeatQueries'
     (Task 9). */
  const ownerCommands = new OwnerCommands({ transits, events, clock, xcHoldMs: XC_HOLD_MS,
                                            xcTtl: XC_TTL, cmdMax: CMD_MAX,
                                            seatLive: (r, i) => seatQueries.seatLive(r, i),
                                            reserved: (r, s, ws) => seatQueries.reserved(r, s, ws),
                                            timeline, registry, sendX,
                                            relayOnly: (c) => isRelayOnly(RELAY_ONLY, c),
                                            nextXcId: () => ++xcSeq });
  const cooldowns = new Cooldowns({ clock, min: RelayNumbers.COOL_MIN, max: RelayNumbers.COOL_MAX,
                                    coolMs: ATTACK_COOL_MS, records, timeline,
                                    seatAttacks: (r, i) => conquests.seatAttacks(r, i),
                                    attackersIn: (r) => conquests.attackersIn(r) });
  const portal = new PortalEntry({ homes, records, knowledge, wallets, feeOf, world: WORLD,
                                   notAttack: NOT_ATTACK });
  /* SOLID split Task 9: the seat lifecycle (Seats: a seat's hole, the
     steward, the cut, away -> out, the LAG_CUT clock), the steward's snaps
     (SnapJudge) and a closed seat socket (ResumeWindow). Built in that
     order, each after what it takes: Seats takes OwnerCommands, Transits,
     Cooldowns and Conquest; SnapJudge takes Seats; ResumeWindow takes both.
     The admin watchers' seat labels go out of Seats as the "sendNames"
     event (AdminFeed, built after RoomWake, is the higher one: Task 12). Task 11: the
     last seat gone goes out of Seats and ResumeWindow as the "roomEmpty"
     event (RoomSleep, built after Seats, is the higher one); allGone is
     RoomSleep's stateless helper. */
  const seats = new Seats({ registry, timeline, clock, queries: seatQueries, ownerCommands, transits,
                            cooldowns, conquests,
                            sendNames: (r) => events.emit("sendNames", r),
                            restRoom: (r) => events.emit("roomEmpty", r), allGone,
                            awayMs: AWAY_MS, lagCut: LAG_CUT, dly: DLY, tail: TAIL, holdMs: HOLD_MS });
  /* SOLID split Task 11: a room's end (RoomSleep: sleep, wipe, kill, drop,
     the owned maze's sleeping room). It takes Seats; "roomEmpty" is
     subscribed here, before the LAG_CUT timer and any socket, so before
     the first emit. */
  const roomSleep = new RoomSleep({ registry, timeline, clock, records, homes, roomMaps, archive,
                                    transits, seats, createWorld: NewCore.createWorld,
                                    siegeSeats: SIEGE_SEATS, sleepMax: SLEEP_MAX, proto: PROTO });
  events.on("roomEmpty", (r) => roomSleep.restRoom(r));
  /* VACATING (world-map Task 6, R13): Vacancy frees abandoned squares
     (SOLID split Task 5); its sweep timer starts below, after the LAG_CUT
     and admin timers (their order as before). It drops a room through
     RoomSleep (built before it). */
  const vacancy = new Vacancy({ rooms: registry, homes, records, knowledge, clock,
                                resumeMs: RESUME_MS, dropRoom: (r) => roomSleep.dropRoom(r), tagOf: cidTag,
                                clients: () => wss.clients });
  /* SnapJudge's siegeNow wakes the owned maze through the "wakeRoom" event
     (RoomWake, built after Lockstep and Outcomes below, is the higher one). */
  const snapJudge = new SnapJudge({ registry, timeline, clock, queries: seatQueries, records,
                                    ownerCommands, roomMaps, createWorld: NewCore.createWorld, seats,
                                    buildOwnedRoom: (rec, live) => roomSleep.buildOwnedRoom(rec, live),
                                    wakeRoom: (r, ws, nick) => events.emit("wakeRoom", r, ws, nick),
                                    snapMax: SNAP_MAX, oWait: O_WAIT,
                                    hrecMax: HREC_MAX, swapMs: SWAP_MS, siegeSeats: SIEGE_SEATS });
  const resumeWindow = new ResumeWindow({ seats, snapJudge, registry, timeline, clock, transits,
                                          restRoom: (r) => events.emit("roomEmpty", r), allGone,
                                          resumeMs: RESUME_MS, lagCut: LAG_CUT,
                                          pauseKeepMs: PAUSE_KEEP_MS });
  // coolTicks идва от клиента: само в разумни граници (1 s .. 5 min).
  // Net §6.8: only the old page's room (no rules); a rules room's coolTicks
  // is inside worldOpts and createWorld clamps it.
  // the refusals {t:"refused"} / {t:"C", refused} and the relay's own X:
  // server/protocol/wire.cjs (Task 13)
  /* SOLID split Task 10: the outcome {t:"O"} (Outcomes), the round and a
     seat's way in and out of it (Lockstep) and the frames of the running
     round (FrameRelay). killRoom is RoomSleep's (built before); refuse,
     refuseC and sendX are wire.cjs's (Task 13); Lockstep's giveSeat is the
     "giveSeat" event, which SeatHandover (built right after it) takes.
     Nothing calls them before a socket or a request does. */
  const outcomes = new Outcomes({ registry, timeline, clock, queries: seatQueries, snapJudge, records,
                                  conquests, killRoom: (r, why) => roomSleep.killRoom(r, why),
                                  oWait: O_WAIT, oLag: O_LAG, oAhead: O_AHEAD,
                                  oPoll: O_POLL, cmdMax: CMD_MAX });
  const lockstep = new Lockstep({ registry, timeline, clock, queries: seatQueries, portal, records,
                                  cooldowns, transits, seats, snapJudge, refuse, refuseC,
                                  giveSeat: (r, ws, seat, pd, back) => events.emit("giveSeat", r, ws, seat, pd, back),
                                  deadOf, relayOnlyKinds: RELAY_ONLY, lobbyMs: LOBBY_MS });
  const frameRelay = new FrameRelay({ timeline, clock, queries: seatQueries, lockstep, outcomes, seats,
                                      snapJudge, ownerCommands, sendX, cmdMax: CMD_MAX,
                                      xHorizon: X_HORIZON, xPerTick: X_PER_TICK, topJump: TOP_JUMP,
                                      peerPauseMs: PEER_PAUSE_MS });
  /* SOLID split Task 13: a seat taken in the middle of the round
     (SeatHandover.giveSeat). Lockstep, lower, asks for it by the
     "giveSeat" event, subscribed here, before any socket. */
  const handover = new SeatHandover({ snapJudge, roomMaps, timeline, ownerCommands, outcomes, seats,
                                      queries: seatQueries, lockstep, clock, refuseC, sendX });
  events.on("giveSeat", (r, ws, seat, pd, back) => handover.giveSeat(r, ws, seat, pd, back));
  /* SOLID split Task 11: the wake of a sleeping room and the watchers'
     bundles (RoomWake). It takes SnapJudge, Lockstep and Outcomes, built
     above; "wakeRoom" (SnapJudge's siegeNow) is subscribed here, before
     any socket, so before the first emit. */
  const roomWake = new RoomWake({ snapJudge, queries: seatQueries, roomMaps, lockstep, ownerCommands,
                                  timeline, outcomes, seats, refuseC, xcHoldMs: XC_HOLD_MS });
  events.on("wakeRoom", (r, ws, nick) => roomWake.wakeRoom(r, ws, nick));
  /* SOLID split Task 13: join and create as a chain of steps (JoinFlow,
     server/join/steps.cjs). It takes RoomWake and SeatHandover, built above;
     it starts nothing. PAC_HOT and the new room's random seed stay here. */
  const joinFlow = new JoinFlow({ steps: STEPS, registry, records, homes, portal, cooldowns, wallets,
                                  transits, roomSleep, roomWake, vacancy, conquests, seats,
                                  queries: seatQueries, handover, ownerCommands, outcomes, lockstep,
                                  timeline, clock, refuse, refuseC, feeOf, viaHows: VIA_HOWS,
                                  notAttack: NOT_ATTACK, proto: PROTO, stdIds: STD_IDS,
                                  pluginsOf: (ids) => NewCore.pluginsFor(ids, PLUGIN_REG),
                                  rulesHexOf, createWorld: NewCore.createWorld, roomMaps, maps: Maps,
                                  worldOptsMax: WORLD_OPTS_MAX, siegeSeats: SIEGE_SEATS, maxN: MAXN,
                                  hotDefault: () => (process.env.PAC_HOT === undefined ? true
                                                     : Number(process.env.PAC_HOT) !== 0),
                                  randomSeed: () => crypto.randomBytes(4).readUInt32BE(0) });
  /* SOLID split Task 12: the admin socket (AdminFeed: the login, the room
     list, the watch, the seat labels, its room messages). It takes RoomWake
     and refuseC, built above; "sendNames" (Seats) is subscribed here, before
     the timers and any socket, so before the first emit. */
  const adminFeed = new AdminFeed({ pass: ADMIN_PASS, waitMs: ADMIN_WAIT_MS, tries: ADMIN_TRIES,
                                    listMs: ADMIN_LIST_MS,
                                    relayNums: { ATTACK_COOL_MS, RESUME_MS, AWAY_MS, LAG_CUT,
                                                 XC_HOLD_MS, ADMIN_LIST_MS },
                                    std: STD_RULES_HEX, registry, records, queries: seatQueries,
                                    roomWake, refuseC, clients: () => wss.clients, clock });
  events.on("sendNames", (r) => adminFeed.sendNames(r));
  // the relay's timers, in their order of old: the LAG_CUT sweep, the
  // admin room list (Task 3; cleared when the server closes), the vacating
  // sweep. Task 12: started here, after AdminFeed (the constructors above
  // them start nothing), so their order among themselves is as before.
  seats.start();
  adminFeed.start();
  srv.on("close", () => adminFeed.stop());
  vacancy.start();
  /* SOLID split Task 12: the HTTP side (HttpRoutes) — /rooms, /room-map,
     /debug, /drop and the static files; the server's "request" listener
     (http.createServer(handler) adds the same). Nothing reaches it before
     listen. */
  const routes = new HttpRoutes({ root: ROOT, debugOpen: DEBUG_OPEN, pass: ADMIN_PASS,
                                  rooms: registry, records, conquests, lockstep, homes, archive,
                                  tagOf: cidTag, mime: MIME, fs, clock });
  srv.on("request", (req, res) => routes.handle(req, res));
  // the socket messages of the round, one handler each
  const LOCKSTEP_MSG = {
    start: (ws, m) => lockstep.onStart(ws, m),
    resume: (ws, m) => lockstep.onResume(ws, m),
    leave: (ws, m) => lockstep.onLeave(ws, m),
    X: (ws, m, buf) => frameRelay.onX(ws, m, buf),
    I: (ws, m) => frameRelay.onI(ws, m),
    N: (ws, m) => frameRelay.onN(ws, m),
    F: (ws, m) => frameRelay.onF(ws, m),
    H: (ws, m) => frameRelay.onH(ws, m),
    p: (ws, m) => frameRelay.onP(ws, m),
  };

  wss.on("connection", (ws) => {
    ws.room = null; ws.idx = -1;
    ws.on("message", (buf) => {
      let m; try { m = JSON.parse(buf.toString()); } catch (e) { return; }
      // Admin page Task 1: the admin login comes before the id line, so an
      // admin message's id never becomes a CID; an admin socket keeps none.
      if (m.t === "admin") { adminFeed.onAdmin(ws, m); return; }
      if (ws.admin && adminFeed.handles(m.t)) { adminFeed.handle(ws, m); return; }   // Task 4
      // Самоличност per-tab (keepa self in page memory, no disk).
      if (typeof m.id === "string" && m.id && !ws.cid && !ws.admin)
        ws.cid = m.id.slice(0, 40);
      // Фаза A: {t:"home"} -> {t:"home", seed} — началното семе на този CID.
      if (m.t === "home") {
        if (!ws.cid) { refuse(ws, "refused.noId"); return; }
        // world-map Task 6: the home square — its seed, code, form, cell
        const sq = homes.placeHome(ws.cid);
        const own = records.ownedBy(ws.cid);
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
          snapJudge.endSwap(ws);
        } else return;
      }
      if (m.t === "snap") { snapJudge.onSnap(ws, m); return; }
      /* Task 8 (net §6.5, named contract change): {t:"conquered"} is gone;
         the win is the outcome {t:"O", tick, r:{k:"conquered"}, h}. */
      if (m.t === "O") { outcomes.onOutcome(ws, m, buf); return; }
      if (m.t === "XC") { ownerCommands.onXC(ws, m, buf); return; }
      // world-map Task 8: what is past a portal; the player's map
      if (m.t === "beyond") { portal.onBeyond(ws, m); return; }
      if (m.t === "map") { if (ws.cid && homes.grid) ws.send(JSON.stringify(knowledge.mapOf(ws.cid, ws))); return; }
      // world-map Task 9: the wallet — points of a stay in, the balance out
      if (m.t === "earned") { transits.onEarned(ws, m); return; }
      if (m.t === "wallet") { ws.send(JSON.stringify({ t: "wallet", points: wallets.points(ws.cid) })); return; }
      // SOLID split Task 13: join and create (JoinFlow, a chain of steps)
      if (m.t === "join") { joinFlow.onJoin(ws, m); return; }
      if (m.t === "create") { joinFlow.onCreate(ws, m); return; }
      // SOLID split Task 10: start, resume, leave (Lockstep); X and the
      // input frames I, N, F, H, p (FrameRelay)
      // (only a string t: the old `m.t === "X"` chain matched nothing else)
      if (typeof m.t === "string" && Object.hasOwn(LOCKSTEP_MSG, m.t)) {
        LOCKSTEP_MSG[m.t](ws, m, buf);
        return;
      }
    });
    ws.on("close", () => vacancy.cidMaybeGone(ws.cid));   // world-map Task 6: vacating
    // SOLID split Task 9: the swap guard ends, then the seat's resume
    // window (ResumeWindow)
    ws.on("close", () => resumeWindow.onClose(ws));
  });
  /* World-map Task 6: load the world before listening — the grid from its
     squares, the records (their sleeping mazes) and the known lists. A data
     file the store refuses rejects here: the relay does not start (R10). */
  return store.loadAll().then((d) => {
    homes.load(d.squares);
    records.load(d.records, (ids) => NewCore.pluginsFor(ids, PLUGIN_REG), (rec) => {
      if (rec.rules && rec.pluginSet && !registry.has(rec.code)) {
        const nr = roomSleep.buildOwnedRoom(rec);
        if (nr) registry.set(rec.code, nr);
      }
    });
    knowledge.load(d.known);
    wallets.load(d.wallets);       // world-map Task 9
    // every owner is offline at the start: back within RESUME_MS or vacated
    vacancy.ownersOfflineFrom(Date.now());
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
