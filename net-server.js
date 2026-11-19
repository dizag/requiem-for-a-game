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
const RoomMap = require("./relay-roommap.cjs");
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
        if (r.sieged && records.ownedRec(r)) {
          list.push({ code: r.code, kind: "owned", owner: records.ownedRec(r).label,
                      attackers: r.sleeping ? 0 : conquests.attackersIn(r), ...mapOf });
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
          if (!lockstep.joinFeasible(r)) { e.join = false; list.push(e); continue; }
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
      res.end(JSON.stringify(RoomMap.roomMapOf(u.searchParams.get("code"), { rooms: registry.rooms, grid: homes.grid })));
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

  // SOLID split Task 2: the map a room declares, its options and its
  // catch-up bundle (server/rooms/room-maps.cjs)
  const roomMaps = new RoomMaps({ maps: Maps, mazesDir: __dirname + "/mazes", fs,
                                  catchup: Catchup, coreOf });

  /* Task 3: the admin room list — one timer per relay over the admin
     sockets that have not joined a room; cleared when the server closes */
  const adminH = { std: STD_RULES_HEX,
                   live: (r) => r.players.filter((q) => q && q.readyState === 1).length,
                   ownedLabel: (r) => (r.sieged && records.ownedRec(r) ? records.ownedRec(r).label : null) };
  const adminListOut = () => JSON.stringify({ t: "adminRooms",
    rooms: Array.from(registry.values()).map((r) => Admin.adminRow(r, adminH)) });
  const adminListening = (c) => c.admin && !c.room && c.readyState === 1;
  const adminSend = (c, out) => { if (adminListening(c)) c.send(out || adminListOut()); };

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
     sendNames is still a closure function here (Task 12). Task 11: the
     last seat gone goes out of Seats and ResumeWindow as the "roomEmpty"
     event (RoomSleep, built after Seats, is the higher one); allGone is
     RoomSleep's stateless helper. */
  const seats = new Seats({ registry, timeline, clock, queries: seatQueries, ownerCommands, transits,
                            cooldowns, conquests, sendNames,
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
  // the relay's timers, in their order of old: the LAG_CUT sweep, the
  // admin room list (Task 3), the vacating sweep
  seats.start();
  const adminIv = setInterval(() => {
    const listening = Array.from(wss.clients).filter(adminListening);
    if (!listening.length) return;
    const out = adminListOut();
    for (const c of listening) adminSend(c, out);
  }, ADMIN_LIST_MS);
  if (adminIv.unref) adminIv.unref();
  srv.on("close", () => clearInterval(adminIv));
  vacancy.start();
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
  /* SOLID split Task 10: the outcome {t:"O"} (Outcomes), the round and a
     seat's way in and out of it (Lockstep) and the frames of the running
     round (FrameRelay). Built here, after refuse/refuseC (their consts);
     killRoom is RoomSleep's (built before); giveSeat/sendX/refuse/refuseC
     are Task 13's — closure functions passed in. Nothing calls them before
     a socket or a request does. */
  const outcomes = new Outcomes({ registry, timeline, clock, queries: seatQueries, snapJudge, records,
                                  conquests, killRoom: (r, why) => roomSleep.killRoom(r, why),
                                  oWait: O_WAIT, oLag: O_LAG, oAhead: O_AHEAD,
                                  oPoll: O_POLL, cmdMax: CMD_MAX });
  const lockstep = new Lockstep({ registry, timeline, clock, queries: seatQueries, portal, records,
                                  cooldowns, transits, seats, snapJudge, giveSeat, refuse, refuseC,
                                  deadOf, relayOnlyKinds: RELAY_ONLY, lobbyMs: LOBBY_MS });
  const frameRelay = new FrameRelay({ timeline, clock, queries: seatQueries, lockstep, outcomes, seats,
                                      snapJudge, ownerCommands, sendX, cmdMax: CMD_MAX,
                                      xHorizon: X_HORIZON, xPerTick: X_PER_TICK, topJump: TOP_JUMP,
                                      peerPauseMs: PEER_PAUSE_MS });
  /* SOLID split Task 11: the wake of a sleeping room and the watchers'
     bundles (RoomWake). It takes SnapJudge, Lockstep and Outcomes, built
     above; "wakeRoom" (SnapJudge's siegeNow) is subscribed here, before
     any socket, so before the first emit. */
  const roomWake = new RoomWake({ snapJudge, queries: seatQueries, roomMaps, lockstep, ownerCommands,
                                  timeline, outcomes, seats, refuseC, xcHoldMs: XC_HOLD_MS });
  events.on("wakeRoom", (r, ws, nick) => roomWake.wakeRoom(r, ws, nick));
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
    const ok = r.sleeping ? roomWake.watchAsleep(r, ws) : roomWake.watchRunning(r, ws);
    if (ok) ws.send(namesOut(r));
  }
  /* {t:"names", names}: one label per seat — the live seat socket's nick
     (else the seat's last label), null for a seat nobody plays. Only admin
     watchers hear it: players and page watchers never do. */
  const namesOut = (r) => {
    const names = [];
    for (let i = 0; i < r.N; i++)
      names.push(seatQueries.seatLive(r, i) ? (r.players[i].nick || (r.seatNick && r.seatNick[i]) || "") : null);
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
    snapJudge.endSwap(ws);                          // final review m1: a new lock
    const mo = roomMaps.mapOptsOf(r);
    if (mo === null) {
      if (pd) pd.release();
      refuseC(ws, "refused.noMap", { map: r.map });
      return false;
    }
    const b = roomMaps.bundleOf(r, mo);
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
      if (!pd.quiet) timeline.pauseSend(r, seat, 0);   // паузата пада — играта тръгва
    }
    const old = r.players[seat];
    // net §6.7: a cut seat comes back on its own socket — not terminated
    if (old && old !== ws) { try { old.terminate(); } catch (e) {} }
    r.players[seat] = ws;
    ownerCommands.noteSeatCid(r, seat, ws);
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
      const rev = timeline.revivalTick(r, Date.now(), ws);
      const backAt = rev.at;
      seed = Math.max(seed, backAt - 1);
      const hadStream = r.arch.has(seat) && r.arch.get(seat).size > 0;
      if (hadStream) {
        const kind = timeline.backKind(r, seat);   // net §6.7: back after away, else in
        timeline.spanClose(r, seat, backAt, kind);   // дупката свършва на общия тик
        // world-map Task 8 (R3): the portalIn on the in tick, before BACK
        const pc = lockstep.relayCmd(r, backAt, seat, ws);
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
        timeline.pushLog(r, { q: ++r.seq, t: "BACK", seat: seat, from: backAt,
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
        timeline.pushLog(r, { q: ++r.seq, t: "TAKE", seat: seat, at: backAt });
      }
    }
    timeline.seedTop(r, seat, seed);
    outcomes.noteFrom(r, ws, seed + 1);      // fix round 2 (I2): the seat is its own from here
    const kb = (JSON.stringify(b.msg).length / 1024).toFixed(1);
    timeline.pushLog(r, { q: ++r.seq, t: "RESUME", seat: seat,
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
    seats.seatsChanged(r, ws);            // Task 9: the steward; the XC queue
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
      if (seatQueries.seatLive(r, s)) continue;     // net §6.7: a cut seat's socket is not live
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
      timeline.pushLog(r, { q: ++r.seq, t: "V+FORJOIN", seat: seat,
                   дупки: stillFree.join(",") + "@" + b.C });
    }
    return true;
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
          const sqc = (homes.grid && /^MAZE-/.test(code)) ? homes.grid.byCode(code) : null;
          ws.how = (m.via && VIA_HOWS.has(m.via.how)) ? m.via.how : undefined;
          /* Siege Task 18 (spec §7.2): a conquered maze always has its room —
             sleeping on its record if nothing else (a relay that dropped it).
             Its owner's MY MAZE (a conquest create on the code of its home
             record) opens it again when no seat plays there: the sleeping
             room is dropped and the owned maze is made below as before. Any
             other create on an owned code is an entry (an attack, or the
             owner into its live maze). Net §6.8 (Task 9 M2): a create on a
             sleeping maze is an entry too — it wakes it, never kills it. */
          const rec = records.get(code);
          if (!r && rec && rec.rules) {
            const nr = roomSleep.buildOwnedRoom(rec);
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
            const v = portal.viaCheck(m.via, sqc, ws.cid);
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
          if (r && !m.watch && records.ownedRec(r)) {
            // final review m3: the cool is keyed by CID — no id, no seat
            if (!ws.cid) { refuse(ws, "refused.noId"); return; }
            // world-map Task 8: ATTACK_COOL gates an attack only
            const left = NOT_ATTACK.has(ws.how) ? 0 : cooldowns.coolLeft(r, ws.cid);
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
            const fee = feeOf(sqc), to = records.recAt(sqc).cid;
            const key = (m.via.fee !== fee) ? "refused.fee" : wallets.pay(ws.cid, to, fee, code);
            if (key) {
              refuse(ws, key);
              console.log("[stая " + code + "] транзит: отказ (" + key + ")");
              return;
            }
            ws.paid = { fee: fee, to: to, code: code };
            console.log("[stая " + code + "] транзит: платени " + fee + " т. на собственика");
          }
          if (r && isCreate && records.ownedRec(r)) {
            const mine = m.conquest === true && !!ws.cid && ws.cid === r.owner &&
                         !!records.ownedBy(ws.cid) && records.ownedBy(ws.cid).code === code;
            if (mine && (r.sleeping || !r.players.some((q) => q && q.readyState === 1))) {
              roomSleep.dropRoom(r);
              r = null;
            } else if (r.sieged) isCreate = false;
            // (the live 1-seat maze of the win: its owner's repeat create is
            // refused.codeTaken below, as before)
          } else if (r && isCreate && r.sleeping) isCreate = false;
          /* World-map Task 7: on a square code a create is an entry when the
             square is another's, or its open room is played in now (never a
             new world over the seats inside, never refused.codeTaken). */
          if (isCreate && sqc && !rec &&
              (sqc.owner !== ws.cid || (r && r.open && vacancy.roomLive(r)))) isCreate = false;
          // a join on a square code with no room and no record builds it (cold)
          const coldSq = !!(sqc && !r && !rec && !isCreate && mRules !== undefined);
          // Фаза A (спец §3.5): стаята на завладяването е частна. Чужд CID —
          // join, watch или create по кода — получава отказ, преди всичко
          // друго (и преди „create по мъртъв код“, който иначе би я закрил
          // докато създателят е в resume-прозореца).
          if (r && portal.foreign(r, ws)) {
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
          if (mSet && roomMaps.rulesMapOf(mMap) === null) {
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
              if (ok) NewCore.createWorld({ ...wo, ...roomMaps.geoOf(mMap),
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
          if (/^MAZE-/.test(code) && !(r && records.ownedRec(r) && r.sieged) &&
              !(conquest && records.starterOk(ws.cid, code)) &&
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
            roomSleep.killRoom(r, "нов мазе по същия код");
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
            const own = records.ownedBy(ws.cid);
            if (own && own.code !== code && !records.has(code)) {
              const old = registry.get(own.code);
              if (old && old.players.some((q) => q && q.readyState === 1)) {
                refuse(ws, "refused.codeTaken");
                return;
              }
              if (old) roomSleep.dropRoom(old);
              records.dropRec(own);
              own.code = code;
              records.putRec(own);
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
              if (old) roomSleep.killRoom(old, "собственикът направи нова стая");
            }
            if (who) registry.setNickRoom(who, code);
            // Броя играчи го КАЗВА първият, който отваря картата (код "ЛАБ@4"
            // или --n=4). По-рано беше резба 2..4 — трима+ клиенти нямаха шанс.
            // Siege Task 12: MY MAZE of a new-core page whose owner has a snap
            // = an owned maze with SIEGE_SEATS seats (the base below)
            // (siege Task 18, the task 12 ruling: with no snap too — the clean
            // owned maze of the seed, made by worldOpts owned below)
            const ownBase = conquest && mRules !== undefined && records.ownedBy(ws.cid);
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
              vacancy.markRoom(r, sqc);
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
              const hs = openSq ? sqc : homes.placeHome(ws.cid);
              vacancy.markRoom(r, hs);
              r.seed = hs.seed;
              if (!r.rules && Number.isInteger(m.coolTicks) && m.coolTicks > 0)
                r.coolTicks = cooldowns.coolTicksOf(m.coolTicks);
              // I1: табът вече притежава лабиринта си — новата стая е завладяна
              // от самото начало (не опит 1 без собственик)
              const own = records.ownedBy(ws.cid);
              if (own) {
                r.owner = ws.cid;
                r.ownedAt = own.ownedAt;
                r.ownedHash = own.ownedHash;
                timeline.pushLog(r, { q: ++r.seq, t: "OWNED", tick: own.ownedAt });
                // B0 T11: снимката на лабиринта е началото на новия свят
                // (само за новото ядро: старото не я чете)
                /* Siege Task 12: the owned world keeps the ghost count of
                   the conquest (the 1-seat world of these rules and seed),
                   whatever its seats: it travels in worldOpts, so the page
                   and every catch-up build the same world. */
                if (sieged) {
                  r.sieged = true;
                  conquests.pinGhosts(r);
                  /* Siege Task 18: no snap yet (it never reached the relay) =
                     the clean owned maze of the seed, built so by worldOpts */
                  if (!own.snap) r.worldOpts.owned = true;
                }
                if (own.snap && r.rules) {
                  r.base = own.snap.data;
                  timeline.pushLog(r, { q: ++r.seq, t: "BASE", tick: own.snap.tick,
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
            if (openSq) { r.open = true; conquests.pinGhosts(r); }
            registry.set(code, r);
            r.afterStart = () => seats.seatsChanged(r);   // Task 9: doStart's steward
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
            if (m.watch) { roomWake.watchAsleep(r, ws); return; }
            roomWake.wakeRoom(r, ws, nick0);
            transits.entered(r, ws);     // Siege Task 18; world-map Task 8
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
                if (seatQueries.reserved(r, sIdx, ws)) continue;
                if (r.pending && r.pending.has(sIdx)) continue;   // §6.7: away, kept for its holder
                const occ = r.players[sIdx];
                if (occ && occ.readyState === 1) continue;
                if (!ws.nick) ws.nick = nick0;   // the seat's label (siege Task 18)
                if (giveSeat(r, ws, sIdx, null, true)) {
                  transits.entered(r, ws); // Siege Task 18; world-map Task 8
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
            roomWake.watchRunning(r, ws);
            return;
          }
          let seat;
          if (r.hot) {
            seat = -1;
            for (let sIdx = 0; sIdx < r.N; sIdx++) {
              const p = r.players[sIdx];
              if (seatQueries.reserved(r, sIdx, ws)) continue;
              if (!p || p.readyState !== 1) { seat = sIdx; break; }
            }
          } else {
            seat = r.players.length;
            if (seat >= r.N || seatQueries.reserved(r, seat, ws)) seat = -1;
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
          ownerCommands.noteSeatCid(r, seat, ws);
          if (r.cmds) outcomes.noteFrom(r, ws, outcomes.oFrontier(r) + 1);   // fix round 2 (I2)
          const nLive = r.players.filter((p) => p && p.readyState === 1).length;
          console.log("[staya " + code + "] +1 (" + nLive + "/" + r.N + ")");
          if (!r.hot && r.players.length === r.N) lockstep.doStart(r);
          // Siege Task 12: an owned maze starts with its owner, as the 1-seat
          // maze did; the other seats are holes from tick 0 (doStart)
          // world-map Task 7: an open square starts with its first seat
          if (r.hot && (nLive === r.N || (r.sieged && seat === r.ownerSeat) || r.open)) lockstep.doStart(r);
          transits.entered(r, ws);       // Siege Task 18; world-map Task 8
          return;
        } finally { transits.settleTransit(ws); }
      }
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
