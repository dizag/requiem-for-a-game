// relay-limits.cjs — the relay's fixed protocol limits and timings (no env:
// the PAC_* settings are read in net-server.js). Not game rules: kept out
// of numbers.js, whose keys enter the rules hash.
/* SOLID split Task 14: these were module constants of net-server.js; the
   values and their comments are as they were. */
"use strict";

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
// siegeNow, waiting for the new lock's preload I (ws.swapFrom; the guard is
// SnapJudge.swapDrops)
const SWAP_MS = 5000;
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

const MIME = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",   // layout-картите (mazes/*.txt)
});
/* the static files (server/http/static-file.cjs; owner 2026-12-12: the phone downloaded everything
   again on every visit, the 20 MB models too): these kinds go gzipped at this level */
const STATIC_GZIP = Object.freeze({ exts: Object.freeze([".html", ".js", ".json", ".txt", ".css", ".svg", ".glb"]), level: 6 });
/* Owner 2026-12-12: "different checksums in the file names, to get past the cache". Every file
   under these folders goes out as name.<hash>.ext (hash: the first `len` hex of its sha256); the
   browser keeps it maxAgeS and never asks again. The pages (.html) are asked anew each time and
   carry the list (server/http/stamps.cjs). */
const STATIC_STAMP = Object.freeze({ dirs: Object.freeze(["src", "media/city", "media/start"]),
  exts: Object.freeze([".js", ".json", ".glb", ".gltf", ".bin", ".png", ".jpg", ".webp", ".ktx2", ".css", ".svg"]),
  len: 10, maxAgeS: 31536000 });
const PAUSE_KEEP_MS = 2000;   // keepalive-ът държи LS-pause жива (LS чака 60 s)
/* Admin page Task 1: a wrong admin password makes the same socket wait
   ADMIN_WAIT_MS before its next try (why:"wait"); the ADMIN_TRIES-th wrong
   one closes it. Protocol limits, not game numbers. */
const ADMIN_WAIT_MS = 2000;
const ADMIN_TRIES = 5;
/* Task 3: a logged-in admin socket outside a room hears {t:"adminRooms"}
   right after login and every ADMIN_LIST_MS. */
const ADMIN_LIST_MS = 1000;
/* players-admin Task 11: the admin page asks the Players list again every
   ADMIN_PLAYERS_MS (it is a history view, not a live one); the REFRESH
   button and the relay's push after a stop or a lift come at once. */
const ADMIN_PLAYERS_MS = 15000;
/* owner 2026-12-13: the admin's restart / world wipe: the answer goes out,
   then the relay waits ADMIN_DOWN_MS (the answer leaves) and exits; Docker
   starts it again (restart: unless-stopped) */
const ADMIN_DOWN_MS = 300;
// owner 2026-12-13: at most this many squares the admin adds with one press
const ADMIN_ADD_MAX = 50;
const HOLD_MS = 60000;        // lockstep.js HOLD_MS: the longest common pause
const PEER_PAUSE_MS = 4000;   // lockstep.js: one `p` holds the peers this long
/* ---------- КЪДЕ Е ВСЕКОЕ ТАБЛО: релето СМЯТА, вместо да гадае ----------
   И двете места, които затваряха дупка, смятаха от `r.maxT + 25`. При
   1250 ms път обявяването кацаше В МИНАЛОТО на таблото, а неговото правило
   тогава е да ОТКАЖЕ (src/adapters/net-relay/lockstep-seats.js, BACK `back > ls.execTick`), а не да кърпи — и трите табла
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
/* SOLID split Task 14: LINK_MS and MARGIN (PAC_LINK_MS, PAC_MARGIN) are
   read in net-server.js; the numbers above are theirs. */
const TICK_MS = 50;   // един тик = 50 ms реално време (TICK в страницата)
const DLY = 3;        // D = закъснение на входа (src/adapters/net-relay/lockstep-consts.js)
const TAIL = 8;       // B = пълният прозорец от кодове в един кадър
/* World-map Task 8 (R3): the commands only the relay stamps — the
   entrant's portalIn (Lockstep.relayCmd, server/rooms/lockstep.cjs). A
   client never sends one: Lockstep/FrameRelay and OwnerCommands drop it.
   Economy Task 5: the mission's pkgPlace / pkgDrop / pkgClear / carry and
   the shop's kit / give. Maze tempo Task 5: the maze's tempo (TempoSync).
   The same list as relay-net.js RELAY_ONLY. */
const RELAY_ONLY = new Set(["portalIn", "pkgPlace", "pkgDrop", "pkgClear", "carry", "kit", "give", "tempo", "baitSet", "baitClear", "packTake"]);
/* World-map Task 8: the entry modes that are no attack — no alert, not
   counted, no ATTACK_COOL (in or out). A seat with no mode is an attack,
   as before the modes. */
const NOT_ATTACK = new Set(["transit", "enter", "own"]);
// Самоличност per-tab: a socket's CID is its first id, cut to this many characters
const ID_MAX = 40;
/* Portals in pairs (portal-pair.cjs): a ship near a portal is forgotten this
   long after its last {t:"near"} (the page repeats it each second); a
   "near" sooner than the gap after the last one is dropped. */
const NEAR_KEEP_MS = 3000;
const NEAR_GAP_MS = 100;
/* owner 2027-01-02: GET /stats counts the world again at most this often. */
const STATS_KEEP_MS = 2000;

module.exports = Object.freeze({
  PROTO, WORLD_OPTS_MAX, CMD_MAX, X_HORIZON, X_PER_TICK, TOP_JUMP, SNAP_MAX, XC_TTL, O_WAIT,
  SWAP_MS, O_LAG, O_AHEAD, O_POLL, HREC_MAX, SLEEP_MAX, MIME, STATIC_GZIP, STATIC_STAMP, PAUSE_KEEP_MS, ADMIN_WAIT_MS,
  ADMIN_TRIES, ADMIN_LIST_MS, ADMIN_PLAYERS_MS, ADMIN_DOWN_MS, ADMIN_ADD_MAX, HOLD_MS, PEER_PAUSE_MS, TICK_MS, DLY, TAIL, RELAY_ONLY, NOT_ATTACK,
  ID_MAX, NEAR_KEEP_MS, NEAR_GAP_MS, STATS_KEEP_MS,
});
