# Architecture — Requiem for a Game

*Requiem for a Game* is an original, real-time, multiplayer maze game for the browser. Players
capture and defend mazes on a shared world map. This document is the solution architecture of the
**current shipped state** of the repository. Every statement is traceable to source; links are
relative to the repository root.

Conventions:

- **Open question** marks a point the code does not settle.
- *Not exposed in the UI* marks a capability that exists in the rules but has no player-facing control.
- The wiki in [docs/wiki](docs/wiki) predates parts of the code. Where they differ, this document
  follows the code and records the difference in [§V.4](#v4-documentation-vs-code-discrepancies).

## Contents

- [Part I — Technology overview](#part-i--technology-overview)
- [Part II — Server architecture](#part-ii--server-architecture)
- [Part III — Client architecture](#part-iii--client-architecture)
- [Part IV — Client internal architecture](#part-iv--client-internal-architecture)
- [Part V — Cross-cutting concerns and governance](#part-v--cross-cutting-concerns-and-governance)

---

# Part I — Technology overview

## I.1 System in one paragraph

The system has two deployable units:

- **Browser client.** A static, bundler-free ES-module application. It runs the full deterministic
  game simulation locally.
- **Relay.** A Node.js WebSocket server ([net-server.js](net-server.js)). It sequences and forwards
  player inputs between clients (deterministic lockstep), arbitrates outcomes by consensus, and owns
  the persistent world state: map squares, maze records, wallets, missions and clans.

Both units execute the **same simulation core** ([src/core](src/core)). The relay loads it through
Node's `require(esm)`, so it can verify snapshots and build catch-up bundles without a second
implementation.

## I.2 Technology stack

| Layer | Technology | Version | Role | Rationale |
|---|---|---|---|---|
| Client runtime | Native ES modules, import map, no bundler | Evergreen browsers | Application code is loaded directly from `src/` | No build step. The same modules run in the browser, in Node tests and on the relay. Cache efficiency comes from content-addressed URLs ([§III.2](#iii2-module-graph-loading-and-cache-policy)), not bundling. |
| Server runtime | Node.js | 24 (`node:24-slim`, [deploy/Dockerfile.relay](deploy/Dockerfile.relay)) | Relay process | `require(esm)` lets the CommonJS relay import the ESM core ([src/package.json](src/package.json) sets `"type":"module"`). It also ships `node:test`. |
| Transport | WebSocket (`ws`) | `^8.22.1` ([package.json](package.json)) | Full-duplex, ordered, message-oriented channel at `/room` | Lockstep needs low-latency bidirectional frames. TCP ordering simplifies the input stream; loss shows up as latency, which redundancy and NACK absorb. |
| Transport | HTTP/1.1 (Node `http`) | — | Lobby list, room map, identity tickets, auth config, admin export, static files (dev) | Plain request/response endpoints for non-realtime data. |
| Rendering (default) | Canvas 2D | — | "Pixel Night" 2D renderer | Zero dependencies, low memory, predictable on low-end phones. |
| Rendering (optional) | Three.js | r170 (`three@0.170.0` from jsDelivr, import map in [index.html](index.html)) | Isometric 3D city renderer behind `?render=city` | A mature WebGL scene graph with `GLTFLoader`. The CDN import map avoids vendoring or bundling. |
| 3D assets | glTF 2.0 binary (`.glb`) | — | Buildings, landmarks, vehicles, ghosts | One self-contained file per model, with embedded textures. |
| Audio | Web Audio API | — | Fully synthesized SFX, riffs and music ([src/adapters/audio-webaudio](src/adapters/audio-webaudio)) | No audio assets to download. |
| Persistence | Cloud Firestore through the Firebase Admin SDK | `firebase-admin` 14.5.1 | Durable world store | Managed document store with server-only access ([deploy/firestore.rules](deploy/firestore.rules) denies all clients). |
| Persistence (fallback) | JSON file / in-memory | — | Single-host and test store | Same port, no cloud dependency ([relay-store.cjs](relay-store.cjs)). |
| Identity | Firebase Authentication (web SDK) | 13.2.0 ([firebase-auth.js](src/adapters/auth-firebase/firebase-auth.js)) | Optional accounts (Google, email and password) | Delegates credential handling to the identity provider. The relay verifies ID tokens. Guests use relay-issued HMAC tickets. |
| Infrastructure | Docker Compose | — | Dev ([compose.dev.yml](deploy/compose.dev.yml)) and prod ([compose.prod.yml](deploy/compose.prod.yml)) topologies | Reproducible single-host deployment. |
| Edge | nginx | 1.27 | TLS termination, static tier, reverse proxy allow-list, rate limiting, security headers | A proven edge proxy with no application code. |
| Certificates | certbot (Let's Encrypt) | — | ACME issuance and renewal | Automated TLS. |
| Dev backing services | Firebase Emulator Suite (Auth, Firestore) | — | Local stand-in for Firebase, project `demo-pacman` | Development never touches the cloud project. |
| Testing | `node:test` + Python browser drivers | Node 24 | Unit, module and multi-tab end-to-end gates ([test-b0](test-b0)) | No third-party test runner. |

The relay has two runtime dependencies (`ws`, `firebase-admin`). The client has one external runtime
dependency: Three.js, loaded only for the 3D renderer. The Firebase web SDK is loaded on demand from
`www.gstatic.com` when `/auth-config` is served.

---

# Part II — Server architecture

Scope: [net-server.js](net-server.js), [server/**](server), the `relay-*.cjs` modules at the root
([relay-store.cjs](relay-store.cjs), [relay-world.cjs](relay-world.cjs), [relay-wallet.cjs](relay-wallet.cjs),
[relay-xc.cjs](relay-xc.cjs), [relay-roommap.cjs](relay-roommap.cjs), [relay-admin.cjs](relay-admin.cjs)),
[net-catchup.js](net-catchup.js), and the deployment descriptors in [deploy](deploy).

## II.1 Architectural style

- **Modular monolith.** One Node process holds every server-side bounded context
  ([§II.7](#ii7-server-side-bounded-contexts)).
- **Composition root with constructor injection.** [net-server.js](net-server.js) instantiates every
  component in dependency order and passes collaborators, clocks and limits through constructors.
  Sub-assemblies are built by the factories in [server/compose](server/compose): `world-side`,
  `economy-side`, `account-side`, `login-side`, `admin-side`, `clan-side`, `world-load`.
- **Layered components with upward events.** A lower component never calls a higher one directly. It
  publishes on the in-process event bus `RelayEvents` ([server/events.cjs](server/events.cjs)), and the
  composition root subscribes the higher component. Examples: `roomEmpty` → `RoomSleep.restRoom`,
  `giveSeat` → `SeatHandover.giveSeat`, `transitEnded`, `roomWiped`.
- **Table-driven dispatch.**
  - WebSocket messages: a `{type: handler}` table ([server/compose/message-table.cjs](server/compose/message-table.cjs))
    executed by `MessageRouter` ([server/protocol/message-router.cjs](server/protocol/message-router.cjs)).
  - HTTP: a `{path: handler}` table (`HttpRoutes`, [server/http/routes.cjs](server/http/routes.cjs)).
  - Joins: a *chain of responsibility* of named steps (`JoinFlow`, [server/join](server/join)).
- **Pure functional cores.** Root modules such as `relay-world.cjs` (world grid), `relay-xc.cjs`
  (command targeting) and `relay-roommap.cjs` have no I/O, no time and no ambient randomness. Entropy
  is injected (`crypto.randomInt`).

### C4 Level 2 — containers

```mermaid
C4Container
  title Containers — production (deploy/compose.prod.yml)
  Person(player, "Player", "Desktop or phone browser")
  Person(admin, "Operator", "admin.html")
  System_Boundary(host, "Docker host") {
    Container(nginx, "Edge", "nginx 1.27", "TLS, static tier, reverse-proxy allow-list, rate limits, CSP")
    Container(site, "Site export", "one-shot, Node", "Copies pages, src/, mazes/, 3D assets; stamps names; emits CSP include")
    Container(relay, "Relay", "Node 24, ws, firebase-admin", "Lockstep relay, join, world, economy, clans, identity, admin")
    ContainerDb(data, "Data volume", "JSON file", "Fallback store (PAC_DATA)")
    Container(backup, "Backup", "Node job", "Nightly export through /export (internal network)")
    Container(certbot, "certbot", "ACME client", "Certificate issuance and renewal")
  }
  System_Ext(firebase, "Firebase", "Firestore + Authentication")
  System_Ext(cdn, "jsDelivr / gstatic", "Three.js r170; Firebase web SDK")
  Rel(player, nginx, "HTTPS, WSS", "443")
  Rel(admin, nginx, "HTTPS, WSS", "443")
  Rel(nginx, relay, "/room, /ident, /auth-config, /rooms, /room-map", "HTTP 8766")
  Rel(site, nginx, "Static volume + csp.conf")
  Rel(relay, firebase, "Admin SDK (service account)")
  Rel(relay, data, "Reads/writes")
  Rel(backup, relay, "GET /export (Basic auth)")
  Rel(player, cdn, "ES modules")
```

### C4 Level 3 — relay components

```mermaid
C4Component
  title Relay components (net-server.js composition root)
  Container_Boundary(relay, "Relay") {
    Component(http, "HttpRoutes", "server/http", "Path table, static files, stamps, gzip, client log")
    Component(router, "MessageRouter", "server/protocol", "Parse, admin, identity, swap guard, type table")
    Component(ident, "IdentityGate / IdTickets / AccountDesk", "server/identity, server/auth", "Guest and account identity")
    Component(join, "JoinFlow", "server/join", "Join/create as a chain of steps")
    Component(lock, "Lockstep + FrameRelay", "server/rooms", "Round start, resume, leave; I/N/F/H/p and X forwarding")
    Component(seats, "Seats / ResumeWindow / SeatHandover", "server/rooms", "Seat lifecycle, lag cut, resume window, reseat")
    Component(judge, "SnapJudge / Outcomes", "server/rooms", "Snapshot acceptance, outcome consensus")
    Component(arch, "Archive + RoomMaps", "server/rooms, net-catchup.js", "Snapshot + tick ring; catch-up bundles")
    Component(sleep, "RoomSleep / RoomWake", "server/rooms", "Dormant rooms and rehydration")
    Component(world, "World", "server/world, relay-world.cjs", "Grid, homes, conquest, records, vacancy, owner settings")
    Component(econ, "Economy", "server/mission, server/market, server/transit, relay-wallet.cjs", "Wallets, shop, missions, market, couriers, transit fees")
    Component(clans, "ClanSide", "server/clans", "Clan desk on relay wallets and identities")
    Component(adminc, "AdminFeed / AdminGuard", "server/admin", "Operator socket, login backoff, room watch")
    Component(store, "Store port", "server/store, relay-store.cjs", "Firestore / JSON / memory adapters, write budget")
    Component(bus, "RelayEvents", "server/events.cjs", "In-process event bus (upward calls)")
  }
  Rel(router, ident, "ident, auth, logout")
  Rel(router, join, "join, create")
  Rel(router, lock, "start, resume, leave, X, I, N, F, H, p")
  Rel(router, judge, "snap, O")
  Rel(router, econ, "K, shop, buy, market*, mission*, courier*, fee, earned, wallet")
  Rel(router, world, "home, map, beyond, tempo, bait")
  Rel(router, clans, "clan* types")
  Rel(join, seats, "seat assignment")
  Rel(seats, bus, "roomEmpty, giveSeat")
  Rel(bus, sleep, "restRoom")
  Rel(judge, world, "conquest wins")
  Rel(world, store, "squares, records")
  Rel(econ, store, "players, missions")
```

## II.2 Process model and concurrency

- **One process, single-threaded event loop.** No worker threads or clustering. All room state lives
  in process memory (`RoomRegistry`, [server/rooms/room-registry.cjs](server/rooms/room-registry.cjs)).
- **Run-to-completion message handling gives atomicity.** A message handler runs to completion
  without interleaving. `relay-wallet.cjs` relies on this: balances are held in memory and moved
  synchronously, so a payment and the seat it buys commit in one turn, and double-spend across
  concurrent joins is impossible. Store writes are asynchronous and happen afterwards (write-behind).
- **Timers instead of a game loop.** The relay does not tick the simulation. Its timers cover the lag
  sweep, resume windows, outcome polling, owner-command TTLs, sleep, mission spawn and the store
  flush. Time comes from an injected clock ([server/compose/real-clock.cjs](server/compose/real-clock.cjs)),
  which makes the components testable with fake clocks.
- **Scaling model.** Vertical only. Every room of the world lives in one process. Horizontal scaling
  would need room-to-process affinity and a shared world store. **Open question:** no partitioning
  design exists in the code.

## II.3 External interfaces

This section is the overview. The complete reference, with every route, message type, field,
reply, refusal and limit, is [API.md](API.md).

### II.3.1 HTTP surface

`HttpRoutes.handle` rejects any path containing `\` or `%5C` (400), then dispatches by exact path, and
otherwise serves a static file.

| Path | Method | Auth | Purpose | Exposed by nginx |
|---|---|---|---|---|
| `/rooms` | GET | none | Lobby list of rooms | yes |
| `/room-map?code=` | GET | none | Map name of a room or square; never a CID, owner or seed ([relay-roommap.cjs](relay-roommap.cjs)) | yes |
| `/ident` | POST | `IDENT_PER_MIN` (30) per address, shared with keyless socket idents | Issue a new guest ticket only; renewal and account tickets go over the socket (`ident`, `auth`). Registered only when identity is configured | yes (+ nginx `ident` zone) |
| `/auth-config` | GET | none | Public Firebase web config; 404 means no accounts on this relay | yes |
| `/debug`, `/drop` | any (no method check) | Basic (admin) unless `PAC_DEBUG_OPEN=1` | Inspection dump with CIDs hashed and private seeds removed; inject frame loss (test tool) | **no** |
| `/export?section=&after=&limit=` | GET | Basic (admin), always | Paged database export (served from the Firestore adapter's mirror: zero reads). 405 on anything but GET; `PAC_DEBUG_OPEN` does not open it | **no** (internal, used by backup) |
| `/client-log` | POST | none | Client telemetry beacon; enabled only with `PAC_CLIENT_LOG=1` (404 when off, 413 above 4,096 bytes) | **no** |
| any other path | GET/HEAD | none | Static files with content stamps and gzip (dev only; production uses nginx) | n/a |

### II.3.2 WebSocket protocol

- **Endpoint and framing.** One endpoint, `/room` (`new WebSocketServer({server, path:"/room"})`,
  net-server.js). Text frames each carry one JSON object discriminated by `t`. Malformed JSON is
  dropped silently. Size limits per message family: `CMD_MAX` 1024 bytes for commands, outcomes, `XC` and `K`,
  `SNAP_MAX` 65,536 characters of `JSON.stringify(data)` for snapshots, `WORLD_OPTS_MAX` 1024 bytes for world options
  ([server/config/relay-limits.cjs](server/config/relay-limits.cjs)).
- **Pipeline** (`MessageRouter.onMessage`):
  1. parse;
  2. admin login (`{t:"admin"}`);
  3. admin-socket messages;
  4. identity (`{t:"ident", id, key, tab, side?}` → `IdentityGate`); with `PAC_RAW_IDS` a raw-id step
     applies to non-ident messages;
  5. *side sockets* (the clans page) may send only `clan*` types;
  6. `before` table (`home`);
  7. swap guard (drops a stale lock's frames after a siege handover);
  8. main table.

  Lookups use `Object.hasOwn`, so prototype keys can never resolve to a handler.
- **Message families** (client → relay):

| Family | Types | Handler |
|---|---|---|
| Session and identity | `ident`, `auth`, `logout`, `profile` | IdentityGate, AccountDesk, ProfileQueries |
| Admin | `admin` (routed before the table). On an admin socket `join` becomes a watch, `create` / `resume` get `refused.admin`, and `start leave X XC O snap` are dropped | AdminFeed |
| Room membership | `join`, `create`, `start`, `resume`, `leave` | JoinFlow, Lockstep |
| Lockstep frames | `I` (inputs), `N` (NACK), `F` (fill), `H` (hash), `p` (pause) | FrameRelay |
| Stamped commands | `X` (seat command), `XC` (owner command, carried by a seat) | FrameRelay, OwnerCommands |
| Arbitration | `snap` (steward snapshot), `O` (outcome), `K` (mission report) | SnapJudge, Outcomes, MissionReports |
| World map | `home` (in the `before` table), `map`, `wallet`, `beyond`, `earned` (`earned` and `K` get no reply) | WorldQueries; `beyond` Portal; `earned` Transits |
| Owner settings | `fee`, `tempo`, `bait` | OwnerFees, OwnerTempo, OwnerBait |
| Economy | `shop`, `buy`, `marketIn`, `market`, `swap`, `sellMission`, `unsellMission`, `buyMission`, `postCourier`, `takeCourier` | Shop, MarketDesk, MissionSale, Courier |
| Clans | `clanHello`, `clanFind` and 25 actions (spread from `ClanSide.table`; `clanFee`, `clanMove` are relay-only). All but `clanHello` need a prior `clanHello` (else `clan.noHello`) and a CID | ClanSide |

  Relay → client: 52 message types; the full list with shapes is in [API.md §4](API.md). By group:
  join and catch-up (`welcome`, `C`, `refused`, `full`, `seat`, `roomGone`); lockstep and seat status
  (forwarded frames, `X`, `V`, `BACK`, `steward`, `XR`, `XC` with `ok:false`, `snapRefused`, `desync`,
  `cut`, `nick`, `names`); siege (`transit`, `transitOff`, `transitEnd`); identity (`ident`, `auth`,
  `profile`); world (`home`, `map`, `wallet`, `beyond`, `owned`, `lost`, `alert`); owner settings (`fee`,
  `tempo`, `bait`); economy (`shop`, `market`, `mission`, `courier`); admin (`adminRooms`, `adminMap`);
  clans (`clanYou`, `clanMe`, `clanLog`, `clanList`, `clanEvent`, `clanChat`, `clanNo`).
  Refusals carry **i18n keys**, never prose ([server/protocol/wire.cjs](server/protocol/wire.cjs)).
- **Versioning.** Compatibility is enforced at join, with two gates:
  1. `proto` must equal `PROTO = 1` (`steps-envelope.cjs`, refusal `refused.proto`). A wrong `proto` is
     always refused; a missing one is accepted only for classic rooms with no rules, plugins or worldOpts.
  2. The client's **rules hash** must equal the relay's (`rules` step).

  There is no in-band protocol negotiation. A mismatch is a hard refusal.

## II.4 Room lifecycle and authority model

### II.4.1 Authority model

The game uses **client-side deterministic lockstep with a relay-as-arbiter**. Clients are
authoritative for *simulation*: each one steps its own world. The relay is authoritative for
*sequencing, membership, consensus and persistent state*.

| Concern | Authority | Mechanism |
|---|---|---|
| World simulation | Every client (replicated) | Same inputs + same core + same rules hash ⇒ same state |
| Input order and timing | Relay | Forwards per-seat frames; stamps commands to future ticks (`X_HORIZON` 40, `X_PER_TICK` 4) |
| Who may play | Relay | `JoinFlow` steps: envelope shape, proto, rules hash, map, private-room checks, seat availability |
| Privileged commands | Relay only | `RELAY_ONLY` kinds (portalIn, pkgPlace, pkgDrop, pkgClear, carry, kit, give, tempo, baitSet, baitClear, packTake) cannot be sent by a client |
| Outcomes (win, mission delivery) | Relay, by **consensus** | `O` and `K` accepted only when every live seat reports the same value ([outcomes.cjs](server/rooms/outcomes.cjs)); disagreement = desync |
| Snapshots | Relay, by **cross-check** | A steward snapshot is accepted as the room base only when it matches the other live seats' hashes ([snapshots.cjs](server/rooms/snapshots.cjs)) |
| Ownership, wallets, missions, market, clans | Relay | Server-side state; clients only request |

**What the relay trusts.** The per-tick input codes of a seat (any legal code from that seat's
socket), and the hashes the clients report. **What it does not trust.** A single client's claim of an
outcome or a snapshot, world options it cannot validate (`isPlainOpts`: plain JSON only; keys
`__proto__`, `constructor` and `prototype` are rejected at any depth), and identities without a
valid ticket.

**Consequence.** Lockstep has no hidden information: every client holds the full world. A modified
client cannot forge outcomes alone, but it can read state it is not meant to display.

### II.4.2 Room states

```mermaid
stateDiagram-v2
  [*] --> Open: create / join (JoinFlow)
  Open --> Running: start (Lockstep.doStart)
  Running --> Running: seats join, resume, are cut or reseated
  Running --> Owned: conquest win (Outcomes → Conquest, SnapJudge.siegeNow)
  Running --> Sleeping: last seat gone, accepted snapshot exists (RoomSleep)
  Running --> Forgotten: last seat gone, no snapshot (wipeRoom)
  Sleeping --> Running: entrant wakes the room (RoomWake)
  Owned --> Sleeping
  Running --> Killed: killRoom(reason) e.g. desync
  Forgotten --> [*]
  Killed --> [*]
```

## II.5 Lockstep relay internals

### II.5.1 Seats and input buffering

- **Seat.** A slot in a room (at most `PAC_MAXN` 16). Each seat has a socket, a frontier (`notePos`)
  and a state. Managed by `Seats` ([seats.cjs](server/rooms/seats.cjs)) and `SeatQueries`.
- **Client-side input buffer.** Input delay D = 3 ticks. Every `I` frame repeats the last B = 8 ticks,
  `[T−B+1 .. T+D]` ([src/adapters/net-relay/lockstep-consts.js](src/adapters/net-relay/lockstep-consts.js)).
  This forward error correction tolerates frame loss on reconnecting links without a retransmission
  round trip. Missing ticks are requested with `N` (NACK). Answers come only from recorded inputs,
  never synthesized ones.
- **Relay-side forwarding.** `FrameRelay` validates the seat, records the frame in the archive,
  advances the seat's frontier and forwards it to the other seats and to watchers. For a seat in a
  hole it substitutes zero input (`RoomTimeline.zeroInHole`).
- **Flow control.**
  - A seat that holds the room back longer than `LAG_CUT` (1 s, config `relay.lagCut`) is cut
    (`{t:"cut"}`).
  - A hidden tab declares a pause (`p`); peers hold for up to 10 s (`PAUSE_HOLD`), or 60 s
    (`HOLD_MS`) while keepalives arrive.

### II.5.2 Integrity checks

- **Desync detection.** Every client sends `H` (world hash) when `T % 5 == 4`
  ([relay-pump.js](src/adapters/net-relay/relay-pump.js)). A mismatch terminates the session with
  `net.desyncTick`.
- **Rules identity.** `RULES_HEX = sessionHash(plugins, DEFAULTS)` covers machine tables, canonical
  numbers, plugin ids and command keys ([src/core/plugins.js](src/core/plugins.js)). The relay
  computes it in [server/config/plugins.cjs](server/config/plugins.cjs).

### II.5.3 Archive and catch-up

- **Archive.** Each room keeps a snapshot base and a tick ring ([archive-ring.cjs](server/rooms/archive-ring.cjs),
  [archive-dense.cjs](server/rooms/archive-dense.cjs)). Bounded per relay to 100 rooms and 4 MB
  (`PAC_ARCH`, `PAC_ARCH_BYTES`). The steward submits a snapshot every 600 ticks
  ([src/app/loop-rules.js](src/app/loop-rules.js)).
- **Catch-up bundle `C`.** A snapshot at `T0`, the inputs `[T0..C)` and their hashes, where
  `T0 = max(baseAt, C − 2000)` ([net-catchup.js](net-catchup.js)). The client replays it and checks
  every hash ([catchup.js](src/adapters/net-relay/catchup.js), [catchup-replay.js](src/adapters/net-relay/catchup-replay.js)).

### II.5.4 Resume window and reseat

- **Resume window.** When a seat socket closes, `ResumeWindow` ([resume-window.cjs](server/rooms/resume-window.cjs))
  holds `RESUME_MS` (15 s) with a common pause. A leaver, a cut seat or an unstarted room releases the
  seat immediately; otherwise the seat becomes a *hole* when the window ends.
- **Reseat.** `SeatHandover.giveSeat` ([seat-handover.cjs](server/rooms/seat-handover.cjs)) is the
  single path for both a returning player and a new taker of a hole. It builds the world from the
  archive and revives the seat on a **common revival tick**:
  - Seat with a recorded stream: `max(measured, maxT + 25)`, where `measured` = the highest estimated
    live frontier + `MARGIN = ceil(2·LINK_MS/TICK_MS) + 1` (29 ticks at `LINK_MS` 700)
    ([room-timeline.cjs](server/rooms/room-timeline.cjs) `revivalTick`).
  - Streamless seat: revival waits for the taker's first input (the BACK tick).

  If the archive cannot produce a bundle, the relay refuses with `refused.archive` and never
  substitutes a fabricated world.

```mermaid
stateDiagram-v2
  [*] --> Live
  Live --> Paused: socket closed (RESUME_MS) / tab hidden
  Paused --> Live: resume on same seat
  Paused --> Hole: window expires
  Live --> Cut: exceeds LAG_CUT
  Cut --> Hole
  Hole --> Live: giveSeat (archive bundle, common revival tick)
  Live --> [*]: leave / room ends
```

### II.5.5 Sleep and wake

`RoomSleep` ([room-sleep.cjs](server/rooms/room-sleep.cjs)) parks a room that has an accepted snapshot
when its last seat leaves (dormancy); otherwise it wipes the room. `RoomWake` ([room-wake.cjs](server/rooms/room-wake.cjs))
rehydrates it for the next entrant. Conquered mazes are persisted as *records* and revived as owned
rooms (`buildOwnedRoom`, `reviveOwned`). Abandoned squares are reclaimed by [server/world/vacancy.cjs](server/world/vacancy.cjs).

## II.6 Join pipeline

`JoinFlow` ([join-flow.cjs](server/join/join-flow.cjs)) runs an ordered list of named steps
([steps.cjs](server/join/steps.cjs), grouped in `steps-envelope`, `steps-entry`, `steps-room`,
`steps-new-room`, `steps-seat`). Each step is `{name, kind, run(ctx, deps)}` and receives only the
dependencies it declares (`NEEDS`). A `check` step can refuse with an i18n key; the room log records
the reason. This *chain of responsibility* is the relay's main input-validation boundary.

## II.7 Server-side bounded contexts

| Context | Modules | Responsibility |
|---|---|---|
| **Realtime rooms** | [server/rooms](server/rooms), [server/join](server/join), [net-catchup.js](net-catchup.js) | Lockstep relay, seats, arbitration, archive, sleep and wake |
| **World map** | [relay-world.cjs](relay-world.cjs), [server/world](server/world) (`home-squares`, `world-queries`, `map-knowledge`, `maze-records`, `vacancy`, `hue-book`), [server/portal](server/portal) | Squares on a square spiral around (0,0); codes `MAZE-<fnv1a>`; home squares; portals and what lies beyond |
| **Siege and conquest** | [server/world/conquest.cjs](server/world/conquest.cjs), `SnapJudge.siegeNow`, plugin [src/plugins/siege](src/plugins/siege) | Two win paths (grey maze won; owned maze taken), attacker seats, ghost pinning, loser's new starter square |
| **Owner control** | [server/owner/owner-commands.cjs](server/owner/owner-commands.cjs), [relay-xc.cjs](relay-xc.cjs), `owner-fees`, `owner-tempo`, `owner-bait`, `owner-alerts` | Owner commands (`XC`) carried by a live seat or stamped by the relay; transit fee; tempo slider; bait; attack alerts |
| **Economy** | [relay-wallet.cjs](relay-wallet.cjs), [server/transit](server/transit), [server/mission](server/mission) (shop, kit book, missions, reports, spawn, sweep) | Point wallets, transit fees and settlement, shop purchases, paid kits, package missions with consensus delivery reports (`K`) |
| **Market** | [server/market](server/market) (`market-desk`, `market-listings`, `market-stays`, `mission-sale`, `courier`, `courier-settle`) | Market squares, artifact swaps, mission sale, courier missions |
| **Clans** | [server/clans](server/clans) | `ClanSide` runs the same clan desk as the clans page ([src/clans/host/clan-desk.js](src/clans/host/clan-desk.js)) on relay wallets; players appear only as pseudonyms ([clan-ids.cjs](server/clans/clan-ids.cjs)) |
| **Identity and accounts** | [server/identity](server/identity), [server/auth](server/auth), [server/profile](server/profile) | Tickets, sessions, login over socket, profile stats |
| **Operations** | [server/admin](server/admin), [server/http](server/http) | Admin feed and guard, HTTP routes, export |

**Shared kernel.** [src/core](src/core), [src/config](src/config), and ESM modules such as
[src/config/tempo.js](src/config/tempo.js) and [src/clans/logic](src/clans/logic) are imported by both
client and relay.

## II.8 Persistence

[relay-store.cjs](relay-store.cjs) `openStore` selects one adapter behind the **store port**
([server/store/store-port.cjs](server/store/store-port.cjs)). Data shape and invariants are in
[store-data.cjs](server/store/store-data.cjs).

| Adapter | Selected when | Characteristics |
|---|---|---|
| Firestore ([firestore-store.cjs](server/store/firestore-store.cjs)) | a Firestore handle is supplied | Collections `squares/{x},{y}`, `records/{code}`, `players/{pid}`, `missions/{id}` ([firestore-layout.cjs](server/store/firestore-layout.cjs)). Nested arrays encoded as `{"$a": [...]}`. In-memory mirror serves reads and export. |
| JSON file | `PAC_DATA` set | Write-behind flush every 2 s with atomic replace (`.tmp` → fsync → rename) |
| Memory | otherwise | Volatile (tests) |

- **Write budget.** `WriteBudget` ([write-budget.cjs](server/store/write-budget.cjs)) caps Firestore
  writes at 20,000 per day and reserves 25% for account operations. This protects the free-tier quota
  against write amplification from gameplay.
- **Backup and migration.** [tools/export-db.cjs](tools/export-db.cjs) (nightly, [deploy/backup.sh](deploy/backup.sh))
  and [tools/import-db.cjs](tools/import-db.cjs).

## II.9 Identity and authentication

- **Guest identity.** `POST /ident` issues a ticket
  `key = exp + "." + base64url(HMAC-SHA256(secret, id + "|" + exp))`
  ([id-tickets.cjs](server/identity/id-tickets.cjs)). Guest ids are `g-` + random bytes; guest tickets
  do not expire. MACs are compared in constant time (`timingSafeEqual`). The secret (`PAC_ID_KEY`) is a
  deployment secret and is never logged.
- **Socket binding.** `{t:"ident", id, key, tab}` binds a CID to the socket (`IdentityGate`,
  [identity-gate.cjs](server/identity/identity-gate.cjs)). An invalid or missing ticket yields a fresh
  guest, never the requested id. With `PAC_RAW_IDS=0` (production), raw ids are not accepted.
- **Accounts.** The client authenticates with Firebase Authentication. Passwords go only to the
  identity provider. The client sends the ID token as `{t:"auth", token, tab}`; the relay verifies it
  through the Admin SDK ([firebase-auth.cjs](server/auth/firebase-auth.cjs); test double
  [fake-auth.cjs](server/auth/fake-auth.cjs)) and issues an account ticket with a TTL.
- **Operator.** Admin login over the socket (`{t:"admin"}`), password compared as hashed digests in
  constant time ([relay-admin.cjs](relay-admin.cjs)). Brute force is throttled by `AdminGuard`
  ([admin-guard.cjs](server/admin/admin-guard.cjs)): per-client exponential backoff after free tries,
  plus a global lockout on a burst of failures. HTTP admin endpoints use Basic auth with the same
  password.

## II.10 Security controls

| Control | Implementation |
|---|---|
| Transport security | TLS 1.2/1.3 at nginx; HSTS (`max-age` 31,536,000) |
| Network exposure | The relay listens only on the internal network (8766). nginx proxies an explicit allow-list: `/room`, `/ident`, `/auth-config`, `/rooms`, `/room-map`. `/debug`, `/drop`, `/export` and `/client-log` are unreachable from the internet. |
| Rate limiting | nginx `limit_req` zones: `http` 10 r/s (burst 40) on proxied paths; `ident` 30 r/min (burst 10) ([deploy/limits.env](deploy/limits.env)); relay-side ident limiter keyed by client address (`X-Forwarded-For` first hop when `PAC_TRUST_PROXY=1`) |
| Input validation | Message size caps; command horizon and rate; `RELAY_ONLY` kinds; plain-JSON world options with prototype-key rejection; own-key dispatch; path traversal guard (`\`, `%5C`) |
| Content Security Policy | `default-src 'self'`; `script-src 'self' $csp_inline` + jsDelivr + gstatic + apis.google; `object-src 'none'`; `frame-ancestors 'none'`. `$csp_inline` is generated per deploy (one `sha256` source per inline script) by [server/http/site-export.cjs](server/http/site-export.cjs) and included from `/site/conf/csp.conf`, outside the document root. |
| Other headers | `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` |
| Data access | Firestore rules deny all client access; only the relay's service account reads and writes |
| Secrets | Docker secrets (files) for the admin password, the Firebase service account and the ticket key; `*_FILE` variants read by `secretOf` in net-server.js. Values are not documented here. |
| Least privilege | Relay container runs as `USER node`, production dependencies only (`npm ci --omit=dev`) |
| Privacy | `/debug` replaces CIDs with sha256 tags and omits private maze seeds; clans see pseudonyms; `/room-map` returns only map names |

## II.11 Deployment topology

```mermaid
flowchart LR
  subgraph Dev["Development — deploy/dev-up.sh + compose.dev.yml"]
    dr["relay :8787<br/>static (stamped) + WS + /client-log"] --- emu["Firebase Emulator Suite<br/>auth 9099, firestore 8080<br/>project demo-pacman"]
  end
  subgraph Prod["Production — compose.prod.yml"]
    ng["nginx :443"] -->|allow-list| pr["relay :8766 (internal)"]
    st["site (one-shot)<br/>tools/export-site.cjs"] --> vol[("site volume<br/>www/ + conf/csp.conf")]
    ng --> vol
    pr --> dv[("data volume")]
    bk["backup"] -->|"/export"| pr
    cb["certbot"] --> ng
  end
  pr --> fsx["Firestore"]
```

- **Image.** [deploy/Dockerfile.relay](deploy/Dockerfile.relay): `node:24-slim`, `npm ci --omit=dev`,
  `USER node`, `node net-server.js`. [.dockerignore](.dockerignore) excludes tests, most of `docs`
  (keeping the 3D asset tree) and secrets.
- **Production static tier.** On each start, the one-shot `site` service:
  1. copies `index.html`, `admin.html`, `clans.html`, `src/`, `mazes/` and the 3D asset tree into
     `/site/www`;
  2. runs [tools/export-site.cjs](tools/export-site.cjs), which calls `exportSite` in
     [server/http/site-export.cjs](server/http/site-export.cjs). This applies the relay's
     `SiteStamps` scheme ([stamps.cjs](server/http/stamps.cjs)) once:
     - hard-links each `name.<10-hex sha256>.ext`;
     - rewrites every page's import map;
     - writes the CSP include.

  nginx then serves:
  - documents and plain names with `expires epoch` (revalidate on every load);
  - stamped names with `expires 1y`;
  - a stamp from a previous deploy through the `@old_stamp` fallback to the current plain file;
  - gzip at level 6, including `model/gltf-binary`.
- **Development.** The relay serves static files itself, stamping per request (on unless
  `PAC_STAMP=0`). Stamped responses get `Cache-Control: public, max-age=31536000, immutable`; HTML
  gets `no-cache` with a sha256 ETag.
- **Operational characteristic.** Redeploying the relay closes all room sockets. Clients reconnect
  through `comeBack()`, but the rounds in progress are interrupted.

---

# Part III — Client architecture

## III.1 Page set

| Page | Entry module | Purpose |
|---|---|---|
| [index.html](index.html) | [src/app/main.js](src/app/main.js) | The game: lobby, maze, world map, market, shop, missions, owner panels |
| [clans.html](clans.html) | [src/clans/page/main.js](src/clans/page/main.js) | Clans. *Live* mode uses the game's identity ticket over a side socket ([src/clans/link/relay-link.js](src/clans/link/relay-link.js)); *sandbox* mode (`?sandbox=1`, or no ticket) runs on fakes ([src/clans/sandbox](src/clans/sandbox)) and local storage |
| [admin.html](admin.html) | [src/app/admin/main.js](src/app/admin/main.js) | Operator console in MVC: numbers (read-only), maps, live room list, room watch over a dedicated admin socket ([admin-socket.js](src/adapters/net-relay/admin-socket.js)) |

## III.2 Module graph, loading and cache policy

- **Loading.** Each page loads one entry module. Bare specifiers resolve through an inline
  `<script type="importmap">`: `three` and `three/addons/` point to jsDelivr r170. The relay (dev) or
  the site export (prod) also writes every stamped file name into the import map. As a result:
  - every module and model URL is **content-addressed** (`name.<hash>.ext`);
  - stamped URLs are cached for a year;
  - HTML always revalidates, so the newest import map selects the new hashes.

  This gives atomic client upgrades without a bundler.
- **Lazy loading.** These modules are loaded with dynamic `import()`:
  - the 3D renderer (`?render=city`);
  - plugin view modules;
  - the Firebase SDK (only when `/auth-config` returns 200).
- **Preconnect.** [src/app/warm.js](src/app/warm.js) is deferred: the first paint does not wait for it, and it runs before the app module. For `?room=` links it
  opens the WebSocket early and exposes it as `window.__PAC_WARM` for adoption.

## III.3 Component view

```mermaid
C4Component
  title Game client (index.html) components
  Container_Boundary(page, "Browser page") {
    Component(main, "Composition root", "src/app/main.js", "Builds and wires everything")
    Component(session, "Session", "src/app/session", "SessionOpener, LoopMaker, RelayDialer, RoomExit")
    Component(loop, "Game loop", "src/app/loop*.js", "Fixed-step 50 ms ticks, input, net pump, frame")
    Component(core, "Deterministic core", "src/core + src/plugins", "World, machine, layers, controllers, View")
    Component(net, "Net adapter", "src/adapters/net-relay", "Lockstep, catch-up, comeBack, ident")
    Component(render, "Renderer", "render-canvas2d | render-three-city", "Draws one View per frame")
    Component(hud, "HUD + panels", "src/adapters/hud-dom, src/app/*", "HUD, command panel, settings, lobby, world map, market, shop, mission")
    Component(input, "Input", "input-keys | input-touch | input-bot", "Device → intents")
    Component(audio, "Audio", "src/app/audio + audio-webaudio", "View diff → cues")
    Component(wait, "Loading", "src/app/wait, models-gate.js, preloader.js", "Model progress, gated picks")
    Component(auth, "Auth", "auth-firebase | auth-none", "Accounts")
  }
  System_Ext(relay, "Relay")
  Rel(main, session, "play(pick)")
  Rel(session, loop, "creates")
  Rel(loop, core, "stepTick, buildView")
  Rel(loop, net, "inputs ↔ ticks")
  Rel(loop, render, "frame(view, alpha)")
  Rel(loop, hud, "update(view)")
  Rel(input, loop, "intents")
  Rel(render, wait, "watchModels")
  Rel(net, relay, "WSS /room")
  Rel(auth, relay, "{t:auth, token}")
```

## III.4 Boot sequence

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant W as warm.js
  participant M as main.js
  participant R as Relay
  participant X as Renderer
  participant L as LoadingScreen
  B->>W: parse index.html (import map, templates)
  W->>R: (?room= only) open WSS /room early
  B->>M: import entry module (stamped URLs)
  M->>M: setLang(?lang=); plugin ids; RULES_HEX
  M->>R: POST /ident (IdClient.ensure, IdBook)
  M->>R: GET /auth-config → auth-firebase or auth-none
  M->>R: GET map file (shell.loadMap)
  M->>X: select renderer; mount(cv, miniCv)
  X-->>L: watchModels → on("models") (3D only)
  M->>L: ModelsGate + LoadingScreen guard the lobby
  M->>M: HUD, settings, audio, command panel, wirings (portal, market, world map, shop, fee, tempo, bait, mission, account)
  M->>M: startPage(params): ?dev=visit | ?room= | lobby
```

## III.5 Connection to the relay

The net adapter ([src/adapters/net-relay/relay-net.js](src/adapters/net-relay/relay-net.js),
`createRelayNet`) implements the Net port. It owns the socket and never touches the world. It
delivers ticks (input codes, commands, scene events) to the loop, which steps the world itself.

- **Handshake.** `ident` → (optional `auth`) → `join` / `create` with `proto`, `rules` hex, plugin
  ids, map, nick and world options → `welcome` or a `C` bundle.
- **Peer wait states** ([lockstep-step.js](src/adapters/net-relay/lockstep-step.js)):
  - `wait` (< 300 ms);
  - `stall` (> 300 ms; NACK at most every 250 ms);
  - `lost` (> 10 s, or > 60 s under a declared pause).
- **Reconnection.** `lost` is not a death. The single recovery path is `comeBack()`
  ([relay-back.js](src/adapters/net-relay/relay-back.js)), with exponential backoff
  `min(0.6·2ⁿ, 5)` s (config `relay.backFirst`, `relay.backMax`).
- **Lobby line.** A separate socket carries signals that are not tied to a room (home, owned, lost,
  alerts, transits, economy), dispatched by `SignalRouter` ([src/app/signals.js](src/app/signals.js)).

## III.6 The deterministic simulation in the client

The client hosts the authoritative-by-replication simulation. `Loop` ([src/app/loop.js](src/app/loop.js)
and `loop-*.js`):

- converts wall time into whole 50 ms ticks (fixed timestep with accumulator; frame `dt` capped at
  250 ms; a 40 ms watchdog when `requestAnimationFrame` stalls);
- for each tick: stages input codes → applies stamped commands → `stepTick`;
- sends `O` outcomes and `K` reports after a step, a snapshot every 600 ticks when this seat is
  steward, and `H` every 5 ticks;
- builds one immutable **View** per frame ([src/core/view.js](src/core/view.js)) for renderer, HUD
  and audio.

**The drawing is separate from the simulation**, joined by one port:
[ports/track.js](src/ports/track.js). The world's side ([track/feed.js](src/app/track/feed.js))
writes, after every tick, a control point per actor (place, heading, alive, jump) — read-only
copies. The drawing's side ([src/app/draw](src/app/draw)) owns the drawn actors: a clock that runs
behind the newest tick and on past it when ticks are late ([clock.js](src/app/draw/clock.js),
[lateness.js](src/app/draw/lateness.js)), one follower per actor that leads it along the corridors
towards its control points ([follower.js](src/app/draw/follower.js),
[corridor.js](src/app/draw/corridor.js), [fold.js](src/app/draw/fold.js)) and a camera that turns
behind the drawn hero only ([camera.js](src/app/draw/camera.js)). The loop joins the two in
[loop-draw.js](src/app/loop-draw.js). Its numbers are in
[src/config/draw.js](src/config/draw.js), which is not part of the rules hash.

**A press is judged against the world, never against the drawing.** The flow is one way: the input
reads the world, the world steps, the drawing follows the world. A side press online names the
junction it means from the world's hero at the latest tick run on this page
([seen-cell.js](src/app/seen-cell.js), windows in [src/config/steer.js](src/config/steer.js), not
part of the rules hash); the code carries that cell and the core turns there
(`hero.seenTurn` covers the hero's run during the input delay only). The input tells the drawing
which code really went out ([ports/steer.js](src/ports/steer.js) `SentTurn`); nothing goes back.
A drawing that lags the world is the drawing's own problem and is not compensated in the input or
the core.

## III.7 Screens and flows

| Screen / flow | Templates ([index.html](index.html)) | Controller |
|---|---|---|
| Start screen (preloader) | `#preload`, `#preloadItemTpl` | [preloader.js](src/app/preloader.js), [loading-screen.js](src/app/wait/loading-screen.js) |
| Lobby (my maze, room list, nick, account) | `lobbyPanelTpl`, `lobbyPickTpl`, `lobbyWaitTpl`, `account*Tpl` | [src/app/lobby](src/app/lobby), [src/app/account](src/app/account) |
| Maze (play) | canvas `#cv`, minimap `#miniCv`, HUD, `tpl-pack-slot`, `tpl-heart`, `tpl-toast`, `tpl-evlog-line` | loop, [hud-dom](src/adapters/hud-dom), [src/app/eventlog](src/app/eventlog) |
| Ghost command panel (owner) | `cmdPanelTpl`, `cmdPackItemTpl` | [command-panel.js](src/adapters/hud-dom/command-panel.js), [command-orders.js](src/adapters/hud-dom/command-orders.js) |
| World map | `tpl-worldmap` | [src/app/worldmap](src/app/worldmap) |
| Portal (attack / transit / pay) | `tpl-portal`, `tpl-portal-pay`, `tpl-transit-note` | [src/app/portal](src/app/portal) |
| Market | `tpl-market*` | [src/app/market](src/app/market) |
| Shop | `tpl-shop*` | [src/app/shop](src/app/shop) |
| Owner fee / tempo | `tpl-fee`, `tpl-tempo` | [src/app/fee](src/app/fee), [src/app/tempo](src/app/tempo) |
| Mission | `tpl-mission` | [src/app/mission](src/app/mission) |
| Siege alert | `alertBarTpl` | alert bar in main.js wiring |
| Settings (volumes, key bindings) | `settingsTpl`, `settingsVolTpl`, `settingsKeyTpl` | [src/app/settings](src/app/settings), hud-dom settings panels |
| Leave confirmation | `exitConfirmTpl` (native `<dialog>`) | [exit-confirm.js](src/app/view-mode/exit-confirm.js) |
| Clans | [clans.html](clans.html) | [src/clans/page](src/clans/page) |

**Ghost command panel — what is shipped.** The panel offers three order types: **POSITION**,
**PATROL** and **AMBUSH** (`cmdPanelTpl`). Their mapping to rule templates is in
[command-panel-rules.js](src/adapters/hud-dom/command-panel-rules.js):

- POSITION → `ghost.position`;
- PATROL → `ghost.patrol` (a circular area around the tapped cell);
- AMBUSH → no template (`tplClear` plus a bait, sprung by the ghost-ambush radar).

The following rule capabilities are **not exposed in the UI**:

- the `ghost.route` template (waypoint route, plugin `ghostRoute`);
- the `ghost.hunt` template (plugin `ghostHunt`);
- ghost modifiers `stealth` / `rush` (plugin `ghostMods`). The `MODS` table exists, but the template
  has no `data-mod` controls.

### III.7.1 Maze pick and switch

`SessionOpener.play(pick)` ([session-opener.js](src/app/session/session-opener.js)) is the single
entry for every session kind: `maze` (my home square), `join` (portal, code), `watch`, plus `solo` and
`create` for harnesses. Concurrent picks are resolved with a **generation counter**: the newest pick
wins, and an older pick that resumes after an `await` closes its own socket and returns.

```mermaid
sequenceDiagram
  autonumber
  participant U as Player
  participant G as ModelsGate / LoadingScreen
  participant O as SessionOpener
  participant N as Net adapter
  participant R as Relay
  participant P as Loop
  U->>G: pick (lobby, portal, world map, alert bar)
  G->>G: on("pick"); hold until models are in
  G->>O: play(pick)  gen = ++gen
  O->>O: leave(): stay points, steward's last snapshot, loop.stop, net.close({dead})
  O->>N: dial (adopt warm socket if any)
  alt kind = maze
    O->>R: home → {code, map}
  else by code
    O->>R: GET /room-map?code
  end
  O->>O: if stale(): close socket, return
  O->>O: shell.loadMap(square map | URL map)
  O->>P: LoopMaker.room(net, {code, opts})
  P->>R: join {create?, watch?, mode, worldOpts, resumeSeat?, via?, nick, map, proto, rules}
  alt refused
    R-->>P: {t:"C", refused: key}
    O->>O: afterRefusal → reopen my maze, or lobby shows the key
  else accepted
    R-->>P: welcome | C bundle → replay → running
  end
```

---

# Part IV — Client internal architecture

## IV.1 Hexagonal model

The client follows **ports and adapters**. Ports ([src/ports](src/ports)) are contract modules: JSDoc
typedefs with `export {}` and no code. Adapters ([src/adapters](src/adapters)) implement them. Only
the composition root selects an adapter.

| Port | Contract (summary) | Adapters | Selection |
|---|---|---|---|
| [render.js](src/ports/render.js) | `mount(el, layer)`, `frame(view, alpha, extras)`, `dispose`, `toScreen`, `setCamera("follow-rotate"\|"fixed-north")`, `camera` | [render-canvas2d](src/adapters/render-canvas2d), [render-three-city](src/adapters/render-three-city) | `?render=city` → 3D (dynamic import); default 2D |
| [assets.js](src/ports/assets.js) | Named colours, sprites, models | [assets-pixelnight](src/adapters/assets-pixelnight) | fixed |
| [hud.js](src/ports/hud.js) | Per-frame HUD from View + `HudInfo` | [hud-dom](src/adapters/hud-dom) | fixed |
| [input.js](src/ports/input.js) | Device → `Intent` (`turn`, `dir`, `cmd`, `start`, `use`, `next`, `pick`) | [input-keys](src/adapters/input-keys), [input-touch](src/adapters/input-touch), [input-bot](src/adapters/input-bot) | `INPUT_SETS {mobile, desktop}` by view mode; bot for harnesses |
| [net.js](src/ports/net.js) | Home, join, ticks, commands, status, close | [net-relay](src/adapters/net-relay) | fixed (solo sessions use no Net) |
| [auth.js](src/ports/auth.js) | Provider sign-in, ID token | [auth-firebase](src/adapters/auth-firebase), [auth-none](src/adapters/auth-none) | `/auth-config` 200 vs 404 |
| [audio.js](src/ports/audio.js) | `unlock`, `cue(name)`, music, volumes, enable | [audio-webaudio](src/adapters/audio-webaudio) | fixed |
| [settings.js](src/ports/settings.js) | Key bindings, volumes (read by input and audio adapters) | [src/app/settings/store.js](src/app/settings/store.js) | fixed |

## IV.2 Composition root and dependency direction

[src/app/main.js](src/app/main.js) is the only place that knows the concrete adapters. It wires
session, loop, renderer, HUD, input sets, audio, panels and wirings, then publishes test hooks on
`window.__PAC_APP`. Collaborators receive their dependencies through constructors or factory
arguments. `requireDeps` ([require-deps.js](src/app/session/require-deps.js)) validates them at
construction time (fail-fast).

```mermaid
flowchart TB
  app["Application layer<br/>src/app (composition root, session, loop, wirings, MVC controllers)"]
  adp["Adapters<br/>src/adapters/*"]
  ports["Ports<br/>src/ports/* (contracts)"]
  core["Domain core<br/>src/core (sim, machine, layers, controllers, view)"]
  plug["Plugins<br/>src/plugins/* (rules, tables, cmds, hooks)"]
  pview["Plugin views<br/>plugin.view (adapter side, lazy)"]
  cfg["Configuration<br/>src/config"]
  lang["i18n<br/>src/lang"]
  app --> adp
  app --> ports
  app --> core
  app --> lang
  app --> cfg
  adp -. implements .-> ports
  adp --> core
  adp --> cfg
  adp --> pview
  core --> plug
  core --> cfg
  plug --> cfg
```

Allowed directions follow the arrows. **Forbidden:**

- `src/core` → adapters, ports, app, DOM or time;
- controllers → tables, layers or the machine;
- plugins → adapters (a plugin's `view` module is loaded only by the app).

These rules are enforced by [test-b0/boundary.test.mjs](test-b0/boundary.test.mjs). A known violation
is listed in [§V.3](#v3-risk-and-technical-debt-register) (risk 8).

## IV.3 Deterministic core

[src/core](src/core) is a pure, deterministic domain model, executed identically in browser and Node.

- **Numeric model.** `TICK_MS` 50 (20 Hz) split into 10 substeps of `SUB_MS` 5. Fixed-point
  positions with `SCALE` 1000 milli-cells per cell. At most 16 ghosts
  ([units.js](src/core/units.js)). No floating point in state, no `Date.now`, no `Math.random`.
- **PRNG.** mulberry32 with a draw counter that is part of the world state
  ([sim/rng.js](src/core/sim/rng.js)).
- **World construction.** `createWorld` ([sim.js](src/core/sim.js)) installs the parts in
  [src/core/sim](src/core/sim) (layout, walls, actors, commands, deaths, snap, step, …) in a fixed
  order.
- **Layers** ([src/core/layers](src/core/layers)): terrain, actors, pickups, effects, ownership, plus
  plugin layers. Each declares whether and how it contributes to the world checksum.
- **Rule machine** ([src/core/machine](src/core/machine)): a table-driven state machine (states,
  intents, timers, goals, lifecycle, spawn, nest, lookup). Rows come from JSON in
  [src/config/layers](src/config/layers) and each plugin's `tables.json`; the loader validates them
  ([loader-checks.js](src/core/machine/loader-checks.js)).
- **Controllers** ([src/core/controllers](src/core/controllers)): movement and steering mechanisms
  (`move`, `hero-move`, `ghost-move`, `ghost-steer`, `early-turn`, `late-turn`). They emit events
  (`atCenter`, `enterCell`, `hitWall`); listeners in the machine decide. The early and late turn
  controllers compensate for perceived input latency within the deterministic model.
- **Input.** One code per seat per tick: `none, left, right, back, use, next` (0–5).
- **View.** `buildView` produces a frozen, structured-cloneable snapshot: plain arrays and objects,
  positions in cells.

### IV.3.1 Plugin system

Features are **plugins**, registered in a fixed order in [src/plugins/index.js](src/plugins/index.js):

coreCmds, towers, siege, ghostMods, ghostPatrol, ghostRoute, ghostHunt, ghostOrders, ghostAmbush,
ghostPosition, ghostSpread, artifacts, portals, mission, spawnShield, tempo.

Test-only plugins (`probe`, `siegewin`) load only through `?plugins=` / `PAC_TEST_PLUGINS`.

| Key | Contract |
|---|---|
| `id`, `version` | Identity; part of the rules hash |
| `layers` | State layers; each must declare `checksum` (or `checksum: null`) |
| `kinds`, `templates`, `mods` | Entity kinds and templates |
| `tables` | Machine rows |
| `cmds` | `{key: {check, apply}}`; duplicate keys throw unless `shared` |
| `hooks` | Closed set that never decides outcomes: `onCreate`, `onReset`, `legacyHash`, `onOwned`, `onEnterOwned`, `onHeroDie`, `onEnd`, `upgradeSnap`, `onTplSet` |
| `methods`, `checks` | Helpers; load-time assertions |
| `view` | Presentation module, adapter side, lazily imported by main.js |

The keys `rules`, `dims`, `actions` and `guards` are retired and throw on load. Registry helpers are
`REGISTRY`, `registryWith` and `pluginsFor`.

**Rules hash.** `sessionHash(loadPlugins(set), DEFAULTS)` covers the machine hash, canonical numbers,
plugin ids and command keys. The client computes it in [src/app/rules.js](src/app/rules.js) and the
relay in [server/config/plugins.cjs](server/config/plugins.cjs). It is the compatibility contract
between client builds and the relay.

**UI exposure.** Several plugins are rules-only or only partly surfaced: `ghostRoute`, `ghostHunt` and
`ghostMods` are *not exposed in the UI* (see [§III.7](#iii7-screens-and-flows)). `ghostSpread` and
`spawnShield` are automatic rules with no control by design.

> **Open question.** [src/plugins/market](src/plugins/market) (`cargo.js`, `price.js`) has no
> `index.js` and is not registered. It acts as a shared helper library rather than a plugin.

## IV.4 Presentation layer

- **Renderers** draw only from the View (plus `extras`). They never read the world, the net or page
  globals.
  - **2D:** [render-canvas2d](src/adapters/render-canvas2d), with the theme from
    [assets-pixelnight](src/adapters/assets-pixelnight).
  - **3D city:** [render-three-city](src/adapters/render-three-city), composed of scene components
    (Stage, MazeMesh, Quarters/KitQuarters, DotsMesh, Heroes, Ghosts, GroundDecal, CameraRig,
    HudLayer, Skyline, Fx, Props3D). GroundDecal reuses the 2D drawing functions as a texture; the
    minimap stays a 2D overlay canvas.
- **3D configuration.**
  - [src/config/city-3d.js](src/config/city-3d.js) and look presets in
    [city-looks.js](src/config/city-looks.js): `neon` (fallback), `neon-city`, `buildings`.
  - [src/app/city-look.js](src/app/city-look.js) applies the look, then a **mobile profile**: no MSAA,
    DPR capped at 2, 1024 px shadow map, and a reduced ghost model `veh-ghost5-phone.glb`.
- **MVC split.** Panels are model / view / controller triples. Examples: the admin page
  (`model.js`, `view.js`, `main.js` in [src/app/admin](src/app/admin)), the clans page
  ([src/clans/page](src/clans/page)), view mode ([src/app/view-mode](src/app/view-mode)), and the
  settings store as model. Rules without DOM sit in separate modules (`command-orders.js`,
  `command-panel-rules.js`) and are unit-testable.
- **Markup in HTML only.** Every UI fragment is a `<template>` in the page. JavaScript clones it and
  fills `textContent` and attributes; it never builds HTML strings. Texts are bound through
  `data-t`, `data-t-placeholder` and `data-t-aria` attributes.
- **View modes.** `ViewModel` and `ViewController` ([src/app/view-mode](src/app/view-mode)) switch
  between *mobile* and *desktop* presentation. The switch changes the input set, camera, canvas
  backing store (`ResizeObserver` × DPR) and hotkeys. The Esc key walks a closer chain
  ([esc-chain.js](src/app/view-mode/esc-chain.js)).

## IV.5 Input pipeline

```mermaid
flowchart LR
  dev["Device<br/>keys (layout-independent codes) / touch buttons / bot policy"] --> ad["Input adapter<br/>→ Intent"]
  ad --> li["loop-input.js<br/>double-tap → back (3); use (4); next (5); solo queue ≤ 8"]
  li -->|solo| sim["stepTick"]
  li -->|net| ns["net-steer.js<br/>one code per seat per tick; queued to next free tick"]
  ns --> ls["Lockstep (D=3, B=8)"] --> relay["Relay"] --> sim
```

- Keyboard ([keys.js](src/adapters/input-keys/keys.js)): arrows or A/D turn, Space = use, E = next,
  1–9 = pack slot, Enter or R = start. Bindings come from the settings port and are resolved by
  physical key position, so they work on non-Latin layouts. Desktop hotkeys are in
  [src/config/keys.js](src/config/keys.js).
- Touch ([touch.js](src/adapters/input-touch/touch.js)): left and right turn buttons, a middle *use*
  button, tap-to-start.
- Commands (`{k:"cmd"}`) from the command panel travel as stamped `X` commands, not as tick codes.

## IV.6 State management and event flow

- **Single source of truth per concern.**
  - The world is owned by the loop.
  - Page session state: `PageState` ([page-state.js](src/app/session/page-state.js)).
  - Settings: an immutable store with subscribers ([settings/store.js](src/app/settings/store.js)).
  - Loading: `LoadingScreen`.
- **Observer pattern.**
  - `LoadingScreen` ([loading-screen.js](src/app/wait/loading-screen.js)) is one state object driven
    by a `STEPS` dispatch table (`models`, `pick`, `shown`, `stopped`, `capped`). Observers register
    with `watch(fn)`; `guard(lobby)` decorates the lobby.
  - The renderer publishes model progress through `watchModels`.
  - The audio toggle and the settings master mute share one observable source.
- **Dispatch tables instead of conditionals.** Examples: `SignalRouter` (relay signals), the audio
  `cue-map`, `INPUT_SETS`, `STEPS`, the command panel's `KINDS` / `MODS`, the join steps on the
  relay.
- **Decorator / tap.** [audio/taps.js](src/app/audio/taps.js) wraps the event log and the command
  panel to observe calls without changing behaviour.

## IV.7 Configuration and i18n

- **Rule numbers.** [src/config/config.json](src/config/config.json) holds every number. Sections
  include base, hero, ghosts, energizers, spawn, bombs, score, conquest, siege, relay, world, wallet,
  transit, mission, shop, market, worldMap, eventLog, audio, keys, wait, desktop, tempo and commands.
  - [numbers-table.js](src/config/numbers-table.js) declares about 150 typed rows,
    `N(at, conv, min, max, unit, note)`.
  - [numbers.js](src/config/numbers.js) converts and range-checks them into `DEFAULTS` and merges
    `artifacts.json`.
  - A world may override them through `worldOpts.numbers`.
- **Rules versus presentation.** Only `DEFAULTS` enters the rules hash. Presentation-only settings
  are kept out deliberately:
  - [desktop.js](src/config/desktop.js), [audio.js](src/config/audio.js) and [keys.js](src/config/keys.js)
    read `config.json` sections that are not in the numbers table;
  - [draw.js](src/config/draw.js), [steer.js](src/config/steer.js), [mobile.js](src/config/mobile.js), [city-3d.js](src/config/city-3d.js) and
    [city-looks.js](src/config/city-looks.js) are standalone modules.
- **Protocol limits** are kept outside game config: [server/config/relay-limits.cjs](server/config/relay-limits.cjs),
  [src/config/relay-numbers.cjs](src/config/relay-numbers.cjs). Process settings are `PAC_*`
  environment variables read in net-server.js.
- **Maps.** Mazes are text files in [mazes](mazes) with a legend in [src/config/maps.json](src/config/maps.json).
  They are authored data, never procedurally generated. The relay reads them with
  [tools/maps.cjs](tools/maps.cjs).
- **i18n.** [src/lang/index.js](src/lang/index.js) provides `setLang(?lang=)` and `t(key, args)`.
  Locales are English (default) and Bulgarian. The core and the relay emit **message keys only**
  (`refused.*`, `net.desyncTick`); localization happens at the presentation edge.

## IV.8 Audio

- **Port and adapter.** [audio-webaudio](src/adapters/audio-webaudio) is fully procedural: cue,
  voice and riff tables, a blues sequencer and a guitar synth. The signal graph is
  sound groups (music, riffDanger, riffLog, sfx, ui) → master → player volume → soft limiter. The
  `AudioContext` is created on the first user gesture (autoplay policy) and suspended in hidden tabs.
- **Event derivation.** [src/app/audio](src/app/audio) diffs consecutive Views
  ([view-events.js](src/app/audio/view-events.js)) and maps event names to cues through a dispatch
  table ([cue-map.js](src/app/audio/cue-map.js)). It adds a danger detector with hysteresis
  ([danger.js](src/app/audio/danger.js)) and per-kind cooldowns ([riff-gate.js](src/app/audio/riff-gate.js)).
  The core never sees audio.

## IV.9 Error handling and resilience

| Failure | Tactic | Where |
|---|---|---|
| WebGL context loss (iOS memory pressure) | `preventDefault` to request restoration; reload the page if it is not restored within `lostReloadS` (4 s) | [gpu-loss.js](src/adapters/render-three-city/gpu-loss.js) |
| GPU first-use stalls | Pre-upload textures and compile shaders before play | `gpu-warm` in render-three-city |
| Heavy city on a weak machine | The four landmark models and the ghost are 1.6 M of the city's 1.8 M triangles: on quality levels 1–3 they are thinned as they load (`detailM` 0.5 / 0.8 / 1 m; level 0 untouched; applies on the next page load). Houses and lawns that share a material within a `tileM` square, and the 43 parts of a boat, are merged into single meshes on every level. The quality monitor steps down above a 21 ms mean frame gap (was 25) | [mesh-thin.js](src/adapters/render-three-city/mesh-thin.js), [model-thin.js](src/adapters/render-three-city/model-thin.js), [static-plan.js](src/adapters/render-three-city/static-plan.js), [static-batch.js](src/adapters/render-three-city/static-batch.js), [quality.js](src/config/quality.js) |
| Model download stall | Retry with `?try=n` after `stallMs` (15 s), up to 3 tries; a final failure counts as done (graceful degradation) | [model-loads.js](src/adapters/render-three-city/model-loads.js) |
| Endless loading screen | A model that keeps failing counts as done, so the start screen always ends; the wait for a picked maze is capped (`wait.maxMs`) | [loading-screen.js](src/app/wait/loading-screen.js) |
| Overlapping picks | Generation counter; stale picks self-cancel | [session-opener.js](src/app/session/session-opener.js) |
| Peer slow or lost | wait → stall/NACK → lost → `comeBack()` with backoff | net-relay |
| Desync | Fail-stop with `net.desyncTick` | relay-pump.js |
| Join refused | i18n key; reopen own maze or show in lobby | `afterRefusal` |
| Page close | Last snapshot sent on `pagehide` (`bindPageClose`) | [page-close.js](src/app/page-close.js) |
| Telemetry | Errors, rejections, `pagehide`, context loss and restore, maze-pick timings sent by `sendBeacon` to `/client-log` (dev, ≤ 4096 bytes, ≤ 300 chars per line) | [client-log.js](src/app/client-log.js), [client-log.cjs](server/http/client-log.cjs) |

## IV.10 Key design patterns

| Pattern | Where |
|---|---|
| Ports and adapters (hexagonal) | [src/ports](src/ports), [src/adapters](src/adapters) |
| Composition root / dependency injection | [src/app/main.js](src/app/main.js), [net-server.js](net-server.js), [server/compose](server/compose) |
| Deterministic lockstep | [src/adapters/net-relay](src/adapters/net-relay), [server/rooms](server/rooms) |
| Fixed timestep with interpolation | [src/app/loop.js](src/app/loop.js), [src/app/draw](src/app/draw) |
| Table-driven state machine | [src/core/machine](src/core/machine), [src/config/layers](src/config/layers) |
| Plugin / microkernel | [src/core/plugins.js](src/core/plugins.js), [src/plugins](src/plugins) |
| Command (stamped, validated `{check, apply}`) | plugin `cmds`, `X` / `XC` |
| Chain of responsibility | [server/join](server/join), `MessageRouter` pipeline |
| Dispatch table (instead of conditional chains) | message table, HTTP routes, `STEPS`, `SignalRouter`, `cue-map`, `INPUT_SETS` |
| Observer / publish–subscribe | `RelayEvents`, `LoadingScreen.watch`, settings store, mute source |
| Model–View–Controller | admin page, clans page, view mode, panels |
| Repository / store port | [server/store/store-port.cjs](server/store/store-port.cjs) |
| Strategy | renderer selection, auth adapter, store adapter, input sets |
| Decorator | audio taps, `LoadingScreen.guard(lobby)` |
| Memento (snapshot + replay) | steward snapshots, catch-up bundle |
| Content-addressed assets | [stamps.cjs](server/http/stamps.cjs), [site-export.cjs](server/http/site-export.cjs) |
| Template view | `<template>` elements in the pages |

---

# Part V — Cross-cutting concerns and governance

## V.1 Quality attributes and tactics

| Attribute | Scenario | Tactics |
|---|---|---|
| **Determinism / consistency** | Two clients with the same inputs reach the same state | Integer fixed-point math; seeded counted PRNG; fixed plugin order; rules hash at join; periodic state hashes; consensus outcomes; cross-checked snapshots |
| **Performance (mobile)** | Playable on mid-range phones over mobile data (200–360 ms RTT) | Input delay + redundancy; NACK; adaptive interpolation; Canvas 2D default; mobile 3D profile; JPEG textures in models; GPU pre-warm; gzip incl. glTF; content-addressed immutable caching; WebSocket preconnect |
| **Availability / resilience** | A player loses connectivity for seconds | Resume window; reseat on a common tick; catch-up bundles; `comeBack` backoff; room dormancy; write-behind with atomic file replace |
| **Security** | Hostile client or internet scanner | Edge allow-list; rate limits; CSP with per-deploy hashes; HMAC tickets; relay-only commands; consensus arbitration; server-only database access; constant-time secret comparison; least-privilege container |
| **Maintainability / modifiability** | Add a feature, a renderer or a storage backend | Plugins with a closed hook set; ports and adapters; constructor injection; small single-purpose modules; boundary tests; dispatch tables |
| **Testability** | Verify rules without a browser | Pure core runs in Node; injected clocks and entropy; bot input adapter; `window.__PAC_APP` hooks for browser drivers |
| **Cost efficiency** | Stay within free-tier quotas | Firestore write budget; served-from-mirror export; single-process relay |

## V.2 Architecture decision log

### ADR-1 Deterministic lockstep with a relay arbiter
- **Context.** Many concurrent rooms on one small host; clients on phones and lossy links.
- **Decision.** Clients run the full simulation. The relay sequences inputs, verifies hashes,
  arbitrates outcomes by consensus and stores snapshots; it does not step worlds during play.
- **Consequences.**
  - (+) Low server CPU and bandwidth.
  - (−) Any non-determinism becomes a desync.
  - (−) No hidden information.
  - (−) The slowest seat gates the room, which requires lag cut, pauses, holes and reseat.

### ADR-2 Hexagonal client
- **Context.** Rendering, input, network, auth and audio must be replaceable.
- **Decision.** Contract-only ports, adapters selected only in the composition root.
- **Consequences.**
  - (+) The 3D renderer was added without changing the core.
  - (−) Contracts are not type-checked, so drift is found at run time (risk 9).

### ADR-3 Features as plugins with a closed hook set
- **Context.** Siege, artifacts, portals, missions and ghost behaviours grow independently.
- **Decision.** Each feature is a plugin in a fixed order; rules live in tables; hooks never decide
  outcomes.
- **Consequences.**
  - (+) Locality of change.
  - (−) The plugin set is part of the rules identity, so client and relay must ship together.

### ADR-4 Numbers are part of the rules identity
- **Context.** A one-sided number change would silently desync rooms.
- **Decision.** `sessionHash` covers canonical `DEFAULTS`; joins refuse on a mismatch.
- **Consequences.**
  - (+) Safety.
  - (−) Tuning requires a coordinated deploy.
  - (−) Live editing from the admin page needs a rules-versioning design first.

### ADR-5 Modular monolith relay with upward events
- **Context.** `net-server.js` had grown into one very large file.
- **Decision.** Single-responsibility classes in `server/**`, built in dependency order; lower
  components reach higher ones only through `RelayEvents`.
- **Consequences.**
  - (+) Small, testable units.
  - (−) Build order is load-bearing.
  - (−) Control flow is followed through events.

### ADR-6 Bundler-free ES modules with content-addressed URLs
- **Context.** Phones cached stale modules and models; mixed old and new code after deploys.
- **Decision.** No bundler. Files get content-hash names and long-lived caching; HTML revalidates and
  carries the import map. Production computes the stamps once at deploy (site export); development
  stamps per request.
- **Consequences.**
  - (+) Atomic upgrades and efficient caching.
  - (−) Inline import maps change every deploy, so the CSP hashes must be generated (done by the site
    export).

### ADR-7 Store behind a port; Firestore with a JSON fallback
- **Context.** Development and tests need no cloud; production needs durability.
- **Decision.** `makeStore` with Firestore, JSON-file and memory adapters, plus a write budget.
- **Consequences.**
  - (+) Same relay code everywhere.
  - (−) Firestore document-shape limits (the `$a` encoding).
  - (−) The in-memory mirror must fit in RAM.

### ADR-8 Relay-issued tickets for guests, delegated authentication for accounts
- **Context.** Players must be able to play without an account; accounts must not expose passwords
  to the relay.
- **Decision.** HMAC-signed guest tickets from `/ident`. Firebase Authentication for accounts; the
  relay verifies ID tokens.
- **Consequences.**
  - (+) No credential storage on the relay.
  - (−) The ticket key is a critical secret.
  - (−) Two identity paths to maintain.

### ADR-9 Generated CSP for the production static tier
- **Context.** The import map is inline and changes with every deploy; a fixed CSP hash went stale.
- **Decision.** The site export computes one `sha256` source per inline script and writes an nginx
  include read by the CSP header.
- **Consequences.**
  - (+) A strict `script-src` without `'unsafe-inline'`.
  - (−) The CSP depends on the export step having run.

## V.3 Risk and technical-debt register

| # | Risk / debt | Status | Evidence |
|---|---|---|---|
| 1 | CSP blocked the page in production (stale fixed hash; jsDelivr not allowed). | **Resolved.** Inline-script hashes are generated at deploy time by the site export and injected through an nginx include; `cdn.jsdelivr.net` is allowed. Verified against nginx 1.27 with the real template: zero CSP violations with the 3D renderer. | [site.conf.template](deploy/nginx/site.conf.template), [site-export.cjs](server/http/site-export.cjs) |
| 2 | Production did not ship `clans.html` or the 3D asset tree. | **Resolved.** The `site` service copies both. | [compose.prod.yml](deploy/compose.prod.yml) |
| 3 | No content stamps in production. | **Resolved.** The site export stamps once at deploy; nginx caches stamped names for one year. | site.conf.template, [stamps.cjs](server/http/stamps.cjs) |
| 4 | Build-context hygiene (downgraded from "slow start"). Stamping 673 files takes about 0.6 s on a warm cache. About 1.2 GB of *untracked* research models in a local workspace still enter a locally built image, because `.dockerignore` keeps the whole asset tree. A clean checkout hashes about 95 MB. | Open. Mitigation: build from a clean checkout or allow-list the shipped models. | [.dockerignore](.dockerignore) |
| 5 | Model payload on phones. Single models are 11–20 MB; the 3D plan targets 20–50 MB in total. iOS revokes the GPU context under memory pressure, and the page reloads. | Open | [docs/city-3d-plan.md](docs/city-3d-plan.md), gpu-loss.js |
| 6 | Model licensing. The plan says models stay out of git until licensing is clear, yet 79 `.glb` files are tracked in a public repository. | Open | `git ls-files '*.glb'` |
| 7 | Tuning requires a coordinated deploy (ADR-4). The admin page is read-only. | Accepted | [src/app/rules.js](src/app/rules.js) |
| 8 | Layer leak: app and relay import `SIEGE_SEATS` from the siege plugin. | Open | [loop-open.js](src/app/loop-open.js), net-server.js |
| 9 | Port drift: the net adapter exposes `setDrop`, which the Net port does not document. | Open | [relay-api.js](src/adapters/net-relay/relay-api.js), [net.js](src/ports/net.js) |
| 10 | No aggregate test command: `npm test` fails by design; tests run per file. | Open | [package.json](package.json) |
| 11 | Legacy modules at the root: [legacy-core.js](legacy-core.js) (old UMD core) and [net-catchup.js](net-catchup.js) sit outside `src/` and `server/`. | Open | repository root |
| 12 | `/client-log` is unauthenticated and logs client IPs when enabled. | Mitigated: dev-only and not proxied in production | [client-log.cjs](server/http/client-log.cjs) |
| 13 | A relay redeploy interrupts live rounds (single process, in-memory rooms). | Accepted | [§II.11](#ii11-deployment-topology) |
| 14 | Mixed-language source comments (English and Bulgarian), e.g. seat-handover.cjs, room-timeline.cjs. | Open | — |
| 15 | No static type or contract checking for ports and plugin shapes beyond load-time assertions. | Open | [src/core/plugins.js](src/core/plugins.js) |
| 16 | Third-party code without Subresource Integrity: Three.js (jsDelivr) and the Firebase SDK (gstatic) load from CDNs with no `integrity` metadata, so a CDN compromise would execute in the page. | Open | [index.html](index.html) import map, [firebase-auth.js](src/adapters/auth-firebase/firebase-auth.js) |
| 17 | `style-src 'unsafe-inline'` in the CSP. | Accepted (inline styles in pages) | site.conf.template |
| 18 | Vertical-only scaling: every room lives in one process. | Accepted | [§II.2](#ii2-process-model-and-concurrency) |
| 19 | No hidden information under lockstep: a modified client can read the full world state. | Accepted by design (ADR-1) | [§II.4.1](#ii41-authority-model) |

## V.4 Documentation vs code discrepancies

| Document | Claim | Code |
|---|---|---|
| [docs/wiki/dev-architecture.md](docs/wiki/dev-architecture.md) | 6 ports, 9 adapters | 8 ports (adds audio, settings) and 11 adapters (adds render-three-city, audio-webaudio) |
| [src/ports/render.js](src/ports/render.js) header | The Three.js city is "planned" | Implemented behind `?render=city` |
| [src/ports/assets.js](src/ports/assets.js) header | A Meshy `.glb` manifest will "later" fill the asset names | The 3D renderer loads its models itself ([model-loads.js](src/adapters/render-three-city/model-loads.js)), not through the Assets port |
| [src/core/view.js](src/core/view.js) header | "an isometric Three.js city later" | Implemented |
| [README.md](README.md) TODO | The isometric 3D city is future work | Implemented behind a flag; 2D remains the default |
| [docs/city-3d-plan.md](docs/city-3d-plan.md) | Models stay out of git | 79 `.glb` files are tracked |
| [src/plugins/ghost-route/index.js](src/plugins/ghost-route/index.js) header | Calls itself "PATROL" | The panel's PATROL sends `ghost.patrol` (circular area); `ghost.route` is not reachable from the UI |
| [index.html](index.html) comment above `cmdPanelTpl` | Mentions `data-mod` presses | The template has no `data-mod` controls; modifiers are not exposed |
| nginx template (before the site export) | Fixed CSP hash | **Resolved**; now generated |

## V.5 Glossary

| Term | Definition |
|---|---|
| **Arbiter** | The relay's role: it sequences and validates but does not simulate |
| **BACK tick** | The common tick on which a reseated player is revived |
| **B / D** | Redundancy window (8 ticks) and input delay (3 ticks) of the lockstep |
| **C bundle** | Catch-up payload: snapshot at `T0`, inputs `[T0..C)`, hashes |
| **CID** | Client identity bound to a socket by a ticket |
| **comeBack** | The client's single reconnection path with exponential backoff |
| **Consensus outcome (`O`, `K`)** | A result accepted only when every live seat reports the same value |
| **Content stamp** | 10-hex sha256 prefix in a served file name (`name.<hash>.ext`) |
| **Frontier** | The last tick for which a seat has sent input |
| **`H`** | World hash, sent every 5 ticks for desync detection |
| **Hole** | A seat without a player; the relay forwards zero input for it |
| **LAG_CUT** | Maximum time (1 s) a seat may hold back a room before it is cut |
| **Look** | A named 3D style preset ([city-looks.js](src/config/city-looks.js)) |
| **NACK (`N`)** | A request for missing inputs |
| **Owned maze** | A conquered room persisted as a record and revived for its owner |
| **Pixel Night** | The 2D look and its asset adapter |
| **Reseat (`giveSeat`)** | Handing a seat to a returning or new player mid-round |
| **RELAY_ONLY** | Command kinds that only the relay may stamp |
| **Room** | A running maze instance with up to 16 seats, identified by a code |
| **RULES_HEX** | The hash of plugins, tables, numbers and command keys shared by client and relay |
| **Seat** | A player slot in a room's lockstep |
| **Side socket** | A socket of the clans page, restricted to `clan*` messages |
| **Sleep / wake** | Dormancy of an empty room on its last accepted snapshot, and its rehydration |
| **Square** | A cell of the world map; each holds one maze |
| **Steward** | The seat that submits snapshots and the final save |
| **Tick** | One 50 ms simulation step |
| **View** | The frozen per-frame snapshot of the world that presentation code reads |
| **`X` / `XC`** | A command stamped on a future tick / an owner command carried by a seat |
