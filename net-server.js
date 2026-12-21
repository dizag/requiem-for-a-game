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
/* SOLID split Task 14: this file is only the composition root. startServer
   builds the relay's parts in dependency order (a lower part tells a higher
   one through RelayEvents, subscribed right after the higher one is built),
   starts the timers, wires the sockets to MessageRouter and the requests to
   HttpRoutes, loads the world and listens. The parts are under server/; the
   PAC_* settings are read when this file loads (below; the plugin registry:
   server/config/plugins.cjs), the fixed limits are server/config/relay-limits.cjs. */
"use strict";
const http = require("http");
const fs = require("fs");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");
const Catchup = require("./net-catchup.js");
const NewCore = require("./src/core/index.js");
// maps-are-data: the node map loader (the default map's name is in src/config/maps.json)
const Maps = require("./tools/maps.cjs");
const { openStore } = require("./relay-store.cjs");
const Wallet = require("./relay-wallet.cjs");
const Admin = require("./relay-admin.cjs");
const WORLD = require("./src/config/world.json");
/* Siege Task 12: an owned maze (MY MAZE with the owner's snap, new core)
   has SIEGE_SEATS seats; the unseated ones are holes from tick 0. */
const { SIEGE_SEATS } = require("./src/plugins/siege/index.js");
const L = require("./server/config/relay-limits.cjs");
const { readPlugins, rulesHexOf } = require("./server/config/plugins.cjs");
const { cidTag, walletErr, feeFor, storeErr } = require("./server/util.cjs");
const { RelayEvents } = require("./server/events.cjs");
const { RoomRegistry } = require("./server/rooms/room-registry.cjs");
const { ArchiveRing } = require("./server/rooms/archive-ring.cjs");
const { RoomTimeline } = require("./server/rooms/room-timeline.cjs");
const { RoomMaps, coreOf } = require("./server/rooms/room-maps.cjs");
const { Seats } = require("./server/rooms/seats.cjs");
const { SnapJudge } = require("./server/rooms/snapshots.cjs");
const { ResumeWindow } = require("./server/rooms/resume-window.cjs");
const { Outcomes } = require("./server/rooms/outcomes.cjs");
const { Lockstep, deadCut } = require("./server/rooms/lockstep.cjs");
const { FrameRelay } = require("./server/rooms/frame-relay.cjs");
const { buildEconomy } = require("./server/compose/economy.cjs");
const { buildEconomySide } = require("./server/compose/economy-side.cjs");
const { RoomSleep, allGone } = require("./server/rooms/room-sleep.cjs");
const { RoomWake } = require("./server/rooms/room-wake.cjs");
const { SeatHandover } = require("./server/rooms/seat-handover.cjs");
const { buildAdminSide } = require("./server/compose/admin-side.cjs");
const { HttpRoutes } = require("./server/http/routes.cjs");
const { refuse, refuseC, sendX } = require("./server/protocol/wire.cjs");
const { MessageRouter } = require("./server/protocol/message-router.cjs");
const { JoinFlow } = require("./server/join/join-flow.cjs");
const { STEPS } = require("./server/join/steps.cjs");
const { Vacancy } = require("./server/world/vacancy.cjs");
const { WorldQueries } = require("./server/world/world-queries.cjs");
const { VIA_HOWS } = require("./server/portal/portal-entry.cjs");
const { trimRecords } = require("./server/world/maze-records.cjs");
const { buildWorldSide } = require("./server/compose/world-side.cjs");
const { messageTable } = require("./server/compose/message-table.cjs");
const { buildAccountSide } = require("./server/compose/account-side.cjs");
const { buildPlayersSide } = require("./server/compose/players-side.cjs"), { dailyBudget } = require("./server/store/daily-budget.cjs");
const { firebaseOf, buildLoginSide } = require("./server/compose/login-side.cjs");
const { loadWorld, storeLabelOf } = require("./server/compose/world-load.cjs");
const { secretOf, idKeyOf, rawIdsOf } = require("./server/config/secrets.cjs");
const { webConfigOf } = require("./server/config/web-config.cjs");
const { realClock } = require("./server/compose/real-clock.cjs");

// read once, when this file loads (ruling R1): the plugin registry
// (PAC_TEST_PLUGINS) first, then the PAC_* settings, as before
const PLUGINS = readPlugins(process.env, __dirname);
/* The relay's numbers come from src/config/numbers.js DEFAULTS; the PAC_*
   env vars below still win (the tests use them). */
const { DEFAULTS } = require("./src/config/numbers.js");   // owner 2026-12-13: ADMIN_NUMS: what the admin page may change
const ADMIN_NUMS = require("./server/compose/admin-numbers.cjs").adminNumbers({ env: process.env, fs, log: console.log }), RN = ADMIN_NUMS.RN;
// Siege Task 18: a seat that left an owned maze is refused there ATTACK_COOL ms
const ATTACK_COOL_MS = RN.attackCoolMs;
/* Siege answers В4: {t:"leave", dead} is cut to DEAD_MAX_MS — DEATH_EXIT_MS (8000, src/app/loop.js) plus
   2000 slack (deadCut, lockstep.cjs). A protocol limit, not a balance number: not in numbers.js. */
const DEAD_MAX_MS = 10000;
// Siege answers В7: an XC a live carrier holds XC_HOLD ms unstamped is dropped
const XC_HOLD_MS = RN.xcHoldMs;
// World-map Task 8 (R12): the transit fee's default (clamped in relay-wallet.cjs)
const TRANSIT_FEE = Number(process.env.PAC_TRANSIT_FEE == null ? DEFAULTS.TRANSIT_FEE
                           : process.env.PAC_TRANSIT_FEE);
const FEE_NUMS = { ...DEFAULTS, TRANSIT_FEE: TRANSIT_FEE };
const feeOf = feeFor(FEE_NUMS);   // sq -> the transit fee of that square
const LOG_MAX = Number(process.env.PAC_LOG || 400);   // кадри на стая
// G5/B4: the review ring (rooms) and its byte cap
const ARCH_MAX = Number(process.env.PAC_ARCH || 100);
const ARCH_BYTES = Number(process.env.PAC_ARCH_BYTES || 4000000);
const MAXN = Number(process.env.PAC_N || 16);  // макс. места на карта (транспортен таван)
// P2 resume: the window for a vanished player's return (0 = instant hole)
const RESUME_MS = RN.resumeMs;
// a square's wait for its away owner before it is freed (0 = never)
const VACATE_MS = Number(process.env.PAC_VACATE_MS == null ? DEFAULTS.VACATE_MS
                              : process.env.PAC_VACATE_MS);
// World-map Task 6: the data file (PAC_DATA; none = memory only), flush period
const DATA_PATH = String(process.env.PAC_DATA || "");
const WORLD_FLUSH_MS = Number(process.env.PAC_WORLD_FLUSH_MS == null ? DEFAULTS.WORLD_FLUSH_MS
                                   : process.env.PAC_WORLD_FLUSH_MS);
// Net §6.7 (siege Task 10): the clock deadline (0 = off) and the away window
const LAG_CUT = RN.lagCut;
// owner 2026-12-05: a hidden tab holds the others at most PAUSE_HOLD, well under the
// clients' own 60 s give-up (lockstep-consts HOLD_MS), so the relay cuts it first
const PAUSE_HOLD = Number(process.env.PAC_PAUSE_HOLD == null ? DEFAULTS.PAUSE_HOLD : process.env.PAC_PAUSE_HOLD);
const AWAY_MS = RN.awayMs;
// Admin page Task 1: the admin password, read once here; empty = login off
const ADMIN_PASS = secretOf(process.env, "PAC_ADMIN_PASS", fs) || "";   // Task 13: or _FILE
// players-admin Task 2: the owner's e-mail — the admin socket's login is their verified Google token
// (the password stays for /export, /debug and /drop); empty = the admin login is off. Never logged.
const ADMIN_EMAIL = String(process.env.PAC_ADMIN_EMAIL || "").trim().toLowerCase();
// containers-login Task 2: the id-ticket key (secret, never logged; secrets.cjs
// idKeyOf) and raw m.id CIDs while there is no Firebase project
const ID_KEY = idKeyOf(process.env, fs, !!process.env.PAC_FIREBASE_PROJECT);
const RAW_IDS = rawIdsOf(process.env);   // PAC_RAW_IDS, else on without Firebase
// Task 8: login (none = auth "off"); the credential file is a secret path,
// the web config is the page's public Firebase config (GET /auth-config)
const FIREBASE = { projectId: String(process.env.PAC_FIREBASE_PROJECT || ""),
                   credentialsPath: String(process.env.PAC_FIREBASE_CREDENTIALS || "") };
const FIREBASE_WEB = webConfigOf(String(process.env.PAC_FIREBASE_WEB || ""));   // M8: a JSON object
const LOBBY_MS = Number(process.env.PAC_LOBBY || 0);   // стартът по подразбиране е веднага
// the handover margin: two LINK_MS trips + 1 (the rationale: relay-limits.cjs TICK_MS)
const LINK_MS = Number(process.env.PAC_LINK_MS == null ? 700
                        : process.env.PAC_LINK_MS);
const MARGIN = Number(process.env.PAC_MARGIN == null
      ? Math.ceil(2 * LINK_MS / L.TICK_MS) + 1   // двата пътя + строгото +1
      : Number(process.env.PAC_MARGIN));        // PAC_MARGIN го отменя право
const STALE_MS = Number(process.env.PAC_STALE_MS == null ? 3000 : process.env.PAC_STALE_MS);

function startServer(port) {
  // Admin Task 2: /debug and /drop need the admin password (Basic auth)
  // unless PAC_DEBUG_OPEN=1; read here so in-process tests can set it first
  const DEBUG_OPEN = Admin.debugOpen(process.env);
  // the routes (HttpRoutes) are the "request" listener, added below
  const srv = http.createServer();
  const wss = new WebSocketServer({ server: srv, path: "/room" });
  // the real clock (server/compose/real-clock.cjs) and the event bus of this relay
  const clock = realClock();
  const events = new RelayEvents();
  // the scene's time line of the seats, the room log, the common pause
  const timeline = new RoomTimeline({ logMax: LOG_MAX, staleMs: STALE_MS,
                                      tickMs: L.TICK_MS, margin: MARGIN });
  // G4 (v9): регистри на ЗАКРИТИТЕ стаи (wipe/killRoom). Стар линк не трябва
  // мълчаливо да вдига НОВ свят върху освободения код: `join` в прозореца
  // ENDED_MS след закриване получава отказ с причина; `create` със същия код
  // прави нова стая както преди. PAC_ENDED_MS=0 връща старото поведение.
  const ENDED_MS = Number(process.env.PAC_ENDED_MS == null ? 60000
                             : process.env.PAC_ENDED_MS);
  const registry = new RoomRegistry({ endedMs: ENDED_MS, clock });
  // World-map Task 6 / Task 9: the store (Firestore with a project, else PAC_DATA, else
  // memory); the balances in memory, each move to the store without waiting
  const fb = firebaseOf({ ...FIREBASE, fs });
  const budget = dailyBudget({ clock, log: console.log });   // players-admin T4: the ONE daily write budget
  const store = openStore({ path: DATA_PATH || undefined, flushMs: WORLD_FLUSH_MS,
                            db: fb && fb.db, documentId: fb && fb.documentId, budget });
  const players = buildPlayersSide({ db: fb && fb.db, documentId: fb && fb.documentId, dataPath: DATA_PATH, fs, clock, budget, events });   // T5: directory, nick
  const wallets = Wallet.createWallets(store, walletErr, (cid) => events.emit("walletMoved", cid));
  // Б4: пръстен с ДВА капачета — брой стаи и общ размер в байове
  const archive = new ArchiveRing({ maxRooms: ARCH_MAX, maxBytes: ARCH_BYTES });
  const account = buildAccountSide({ idKey: ID_KEY || crypto.randomBytes(32), rawIds: RAW_IDS,
                                     clock, idMax: L.ID_MAX,
                                     onEvicted: (ws) => events.emit("seatClose", ws), store, events, nickOf: (id) => players.directory.nickOf(id) });
  const roomMaps = new RoomMaps({ maps: Maps, mazesDir: __dirname + "/mazes", fs,
                                  catchup: Catchup, coreOf });
  // the world-map side (server/compose/world-side.cjs): homes, records,
  // knowledge, SeatQueries, Conquest, Transits, OwnerCommands, Cooldowns,
  // PortalEntry, with their "homeKnown" and "tellCid" subscriptions
  const { homes, hues, records, knowledge, seatQueries, conquests, transits, ownerCommands, cooldowns,
          portal } = buildWorldSide({ events, clock, timeline, registry, store, wallets, roomMaps,
                                      clients: () => wss.clients, profiles: account.profiles,
                                      cfg: { world: WORLD, notAttack: L.NOT_ATTACK,
                                             relayOnly: L.RELAY_ONLY, xcTtl: L.XC_TTL,
                                             cmdMax: L.CMD_MAX, xcHoldMs: XC_HOLD_MS,
                                             coolMs: ATTACK_COOL_MS, feeOf } });
  const netlog = require("./server/telemetry/netlog.cjs").buildNetlog({ env: process.env, fs, clock, timeline, events, tickMs: L.TICK_MS, relayNums: { lagCutMs: LAG_CUT, dly: L.DLY, holdMs: PAUSE_HOLD, awayMs: AWAY_MS } });   // PAC_NETLOG: the network log (off: no-ops, today's protocol)
  // the seat lifecycle; labels go out as "sendNames", the last seat gone as "roomEmpty"; netlog watches its lag
  const seats = new Seats({ registry, timeline, clock, queries: seatQueries, ownerCommands, transits,
                            cooldowns, conquests, events,
                            sendNames: (r) => events.emit("sendNames", r),
                            restRoom: (r) => events.emit("roomEmpty", r), allGone,
                            awayMs: AWAY_MS, lagCut: LAG_CUT, dly: L.DLY, tail: L.TAIL,
                            holdMs: PAUSE_HOLD, lagWatch: netlog.lagWatch });
  // a room's end: sleep, wipe, kill, drop, the owned maze's sleeping room
  const roomSleep = new RoomSleep({ registry, timeline, clock, records, homes, roomMaps, archive,
                                    transits, seats, events, createWorld: NewCore.createWorld,
                                    siegeSeats: SIEGE_SEATS, sleepMax: L.SLEEP_MAX, proto: L.PROTO });
  events.on("roomEmpty", (r) => roomSleep.restRoom(r));
  // VACATING (world-map Task 6, R13): abandoned squares are freed
  const vacancy = new Vacancy({ rooms: registry, homes, records, knowledge, clock,
                                resumeMs: RESUME_MS, vacateMs: VACATE_MS, dropRoom: (r) => roomSleep.dropRoom(r), tagOf: cidTag,
                                clients: () => wss.clients, keeps: (pid) => account.profiles.isAccount(pid),
                                store, onStoreErr: storeErr });   // final fix I2: a guest's doc goes
  // the steward's snaps and the swap guard; siegeNow wakes through "wakeRoom"
  const snapJudge = new SnapJudge({ registry, timeline, clock, queries: seatQueries, records,
                                    ownerCommands, roomMaps, createWorld: NewCore.createWorld, seats,
                                    buildOwnedRoom: (rec, live) => roomSleep.buildOwnedRoom(rec, live),
                                    wakeRoom: (r, ws, nick) => events.emit("wakeRoom", r, ws, nick),
                                    snapMax: L.SNAP_MAX, oWait: L.O_WAIT, hrecMax: L.HREC_MAX,
                                    swapMs: L.SWAP_MS, siegeSeats: SIEGE_SEATS, dly: L.DLY });
  const resumeWindow = new ResumeWindow({ seats, snapJudge, registry, timeline, clock, transits,
                                          restRoom: (r) => events.emit("roomEmpty", r), allGone,
                                          resumeMs: RESUME_MS, lagCut: LAG_CUT,
                                          pauseKeepMs: L.PAUSE_KEEP_MS });
  const outcomes = new Outcomes({ registry, timeline, clock, queries: seatQueries, snapJudge, records,
                                  conquests, killRoom: (r, why) => roomSleep.killRoom(r, why),
                                  oWait: L.O_WAIT, oLag: L.O_LAG, oAhead: L.O_AHEAD,
                                  oPoll: L.O_POLL, cmdMax: L.CMD_MAX });
  const eco = buildEconomySide({ economy: buildEconomy({ registry, outcomes, queries: seatQueries, events,
      store, wallets, timeline, clock, sendX, oPoll: L.O_POLL, homes, oAhead: L.O_AHEAD, cmdMax: L.CMD_MAX,
      knowledge, maps: roomMaps, records, portal }), records, homes, feeOf: (v) => feeOf({ fee: v }), knowledge, clock, registry, events, roomMaps });   // + OwnerFees, tempo
  const { missionReports: reports, kits, missionBook } = eco;   // login T8: a guest's holdings + kit move
  const clanSide = require("./server/compose/clan-side.cjs").buildClanSide({ events, wallets, clock, db: fb && fb.db, dataPath: DATA_PATH, fs, clients: () => wss.clients, kits });   // clans part 1 (+ kits: the store)
  const { accountDesk } = buildLoginSide({ auth: fb && fb.auth, account, clock, homes, records,
                                           knowledge, wallets, vacancy, store, rooms: registry,
                                           clients: () => wss.clients, kits, hues, events, directory: players.directory });   // + events: clans follow a login; T5: nick
  const lockstep = new Lockstep({ registry, timeline, clock, queries: seatQueries, portal, records,
                                  cooldowns, transits, seats, snapJudge, refuse, refuseC, events,
                                  giveSeat: (r, ws, seat, pd, back) => events.emit("giveSeat", r, ws, seat, pd, back),
                                  deadOf: deadCut(DEAD_MAX_MS), relayOnlyKinds: L.RELAY_ONLY, lobbyMs: LOBBY_MS });
  const linkSide = require("./server/link/link-side.cjs").buildLinkSide({ env: process.env, clock, timeline, netlog, deliver: (ws, t) => router.onMessage(ws, t) });   // UDP plan: frame channels (PAC_UDP_PORT; off: the socket)
  const frameRelay = new FrameRelay({ timeline, clock, queries: seatQueries, lockstep, outcomes, reports, seats,
                                      snapJudge, ownerCommands, sendX, cmdMax: L.CMD_MAX, xHorizon: L.X_HORIZON,
                                      xPerTick: L.X_PER_TICK, topJump: L.TOP_JUMP, peerPauseMs: L.PEER_PAUSE_MS, frameOut: linkSide.frameOut });
  const handover = new SeatHandover({ snapJudge, roomMaps, timeline, ownerCommands, outcomes, seats,
                                      queries: seatQueries, lockstep, clock, refuseC, sendX });
  events.on("seatClose", (ws) => resumeWindow.onClose(ws));   // an evicted tab: now
  events.on("giveSeat", (r, ws, seat, pd, back) => handover.giveSeat(r, ws, seat, pd, back));
  // the wake of a sleeping room and the watchers' bundles
  const roomWake = new RoomWake({ snapJudge, queries: seatQueries, roomMaps, lockstep, ownerCommands,
                                  timeline, outcomes, seats, refuseC, xcHoldMs: XC_HOLD_MS, events });
  events.on("wakeRoom", (r, ws, nick) => roomWake.wakeRoom(r, ws, nick));
  // join and create as a chain of steps; PAC_HOT and the random seed stay here
  const joinFlow = new JoinFlow({ steps: STEPS, registry, records, homes, portal, cooldowns, wallets,
                                  transits, roomSleep, roomWake, vacancy, conquests, seats,
                                  queries: seatQueries, handover, ownerCommands, outcomes, lockstep,
                                  timeline, clock, refuse, refuseC, viaHows: VIA_HOWS,
                                  notAttack: L.NOT_ATTACK, proto: L.PROTO, stdIds: PLUGINS.stdIds,
                                  pluginsOf: PLUGINS.pluginsOf,
                                  rulesHexOf, createWorld: NewCore.createWorld, roomMaps, maps: Maps,
                                  worldOptsMax: L.WORLD_OPTS_MAX, siegeSeats: SIEGE_SEATS, maxN: MAXN,
                                  hotDefault: () => (process.env.PAC_HOT === undefined ? true
                                                     : Number(process.env.PAC_HOT) !== 0),
                                  randomSeed: () => crypto.randomBytes(4).readUInt32BE(0),
                                  gameNums: () => ADMIN_NUMS.game.current() });
  const adminFeed = buildAdminSide({ auth: fb && fb.auth, adminEmail: ADMIN_EMAIL, L, std: PLUGINS.stdRulesHex, registry, records, homes,
    relayNums: { ATTACK_COOL_MS, RESUME_MS, AWAY_MS, LAG_CUT, XC_HOLD_MS, ADMIN_LIST_MS: L.ADMIN_LIST_MS },
    knowledge, queries: seatQueries, roomWake, refuseC, clients: () => wss.clients, clock, events,
    store, exit: (code) => process.exit(code), world: WORLD,
    tune: ADMIN_NUMS.tune, game: ADMIN_NUMS.game });   // owner 2026-12-13: the restart / world wipe buttons   // admin socket: login, rooms, world map, watch
  // the relay's timers: the LAG_CUT sweep, the admin room list, the vacating sweep, then the
  // missions' spawn and sweep (economy T12); the server's close clears the list and the missions'
  seats.start(); adminFeed.start(); vacancy.start(); eco.start(); netlog.start();
  srv.on("close", () => { adminFeed.stop(); eco.stop(); clanSide.stop(); linkSide.stop(); netlog.stop(); players.stop(); });
  // the HTTP side: /rooms, /room-map, /debug, /drop, /export and the static files
  const routes = new HttpRoutes({ root: __dirname, debugOpen: DEBUG_OPEN, pass: ADMIN_PASS,
                                  rooms: registry, records, conquests, lockstep, homes, archive,
                                  tagOf: cidTag, mime: L.MIME, fs, clock,
                                  trustProxy: process.env.PAC_TRUST_PROXY === "1",   // Task 13: nginx
                                  idents: account.idents, authWeb: FIREBASE_WEB, store, home: process.env.PAC_HOME_PAGE || undefined, clientLogOn: process.env.PAC_CLIENT_LOG === "1", stamp: process.env.PAC_STAMP !== "0" });
  srv.on("request", (req, res) => routes.handle(req, res));
  // the socket messages, one handler each (MessageRouter: the order)
  const worldQueries = new WorldQueries({ homes, records, knowledge, wallets });
  const router = new MessageRouter({ admin: adminFeed, idMax: L.ID_MAX, identity: account.identity,
                                     ...netlog.tapped(messageTable({ worldQueries, snapJudge, outcomes, ownerCommands,
                                                       portal, transits, joinFlow, lockstep,
                                                       frameRelay, profileQueries: account.profileQueries,
                                                       accountDesk, clanSide: clanSide.side, linkSide, nickDesk: players.nickDesk, ...eco })) });   // economy: K, shop, fee
  const clientKey = routes.clientKey;   // final fix I1/I3: what the limiters count (XFF behind nginx)
  wss.on("connection", (ws, req) => {
    ws.room = null; ws.idx = -1; ws.addr = clientKey(req); netlog.onConnection(ws, req);   // the log's close comes first
    linkSide.attach(ws, (buf) => router.onMessage(ws, buf));   // its messages (UDP plan: counted for the fence)
    ws.on("close", () => { vacancy.cidMaybeGone(ws.cid); events.emit("socketClosed", ws); });   // vacating; a market tab left
    ws.on("close", () => resumeWindow.onClose(ws));   // the swap guard ends, then the seat's resume window
    ws.on("close", () => account.onClose(ws));   // containers-login Task 3/5: session, lastSeen
  });
  // World-map Task 6: load the world before listening (R10: a refused data file rejects)
  return loadWorld({ store, homes, records, knowledge, wallets, profiles: account.profiles, registry,
                     roomSleep, vacancy, clock, pluginsOf: PLUGINS.pluginsOf, std: PLUGINS, kits, hues, missions: missionBook,
                     storeLabel: storeLabelOf({ projectId: FIREBASE.projectId, dataPath: DATA_PATH }) }).then(() => clanSide.start()).then(() => players.start())
    .then(() => new Promise((resolve) => srv.listen(port, "0.0.0.0", () => resolve(srv))));
}

if (require.main === module) {
  const PORT = Number(process.env.PAC_PORT || 8766);
  if (!ID_KEY) console.log("id key: random per start (guest ids reset on restart)");
  startServer(PORT).then(() => {
    console.log("HOST SERVER : http://0.0.0.0:" + PORT +
      " — другата машина отваря http://<IP-na-hosta>:" + PORT);
    console.log("оглед: curl http://127.0.0.1:" + PORT + "/debug  ·  дупка: /drop?room=X&to=1&n=8");
  }, (e) => {
    // R10: an unreadable data file (Task 9: an unreachable or corrupt
    // Firestore) stops the relay; the data stays as it is
    console.error(FIREBASE.projectId ? "store: unreachable, not starting — " + e.message
      : "[свят] релето НЕ тръгва: файлът с данни " + DATA_PATH + " не се чете — " + e.message);
    process.exit(1);
  });
}
module.exports = { startServer, trimRecords };
