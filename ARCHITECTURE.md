# Architecture — Requiem for a Game

This document describes how *Requiem for a Game* is built. It is an original multiplayer maze game
that runs in the browser. Every statement here points at the code that backs it. Paths are relative
to the repository root. The wiki pages in [docs/wiki](docs/wiki) cover some of the same ground, but
they are older than the code in places. Where the two disagree, this document follows the code, and
section 14 lists the gaps it found.

Notes marked **Open question** are things the code does not settle.

---

## 1. Purpose and quality goals

The game is a real-time maze game for several players on a shared world map. Each square of the map
is a maze, called a *room*. Players can play it, capture it, defend it and travel between rooms
through portals. Two programs make up the system:

| Program | Entry point | Runs on |
|---|---|---|
| The game page (and the admin page) | [index.html](index.html), then [src/app/main.js](src/app/main.js); [admin.html](admin.html), then [src/app/admin/main.js](src/app/admin/main.js) | Desktop and phone browsers |
| The relay | [net-server.js](net-server.js) | Node 24, in a container |

These quality goals shape the design, in priority order:

1. **Determinism.** Every page runs the same simulation from the same inputs and must reach the same
   state, bit for bit. The relay never runs the game loop. It only forwards inputs and checks
   hashes. This goal drives the integer-only core, the seeded RNG and the rules hash.
2. **Playable on poor links and phones.** Players are on Wi-Fi and mobile data, with round-trip times
   of hundreds of ms and lost packets. The netcode delays input, sends it more than once, asks again
   for missing ticks (NACK), and lets a player catch up and come back.
3. **Replaceable edges.** The game logic must not depend on how the game is drawn, controlled,
   connected or stored. This is a ports-and-adapters design. The game is drawn in 2D today, and an
   optional 3D city view runs behind a flag.
4. **One place for numbers and texts.** Game numbers live in one config file. Texts for the player live
   in language files, and the core only returns keys.
5. **Small, single-purpose modules.** The relay was split into many small classes. Each is built by
   the composition root and takes its collaborators through its constructor.

---

## 2. Context and containers (C4 L1 and L2)

### 2.1 System context (L1)

```mermaid
C4Context
  title System context — Requiem for a Game
  Person(player, "Player", "Desktop or phone browser")
  Person(owner, "Owner / admin", "Watches rooms, reads numbers")
  System(game, "Requiem for a Game", "Browser game page + Node relay")
  System_Ext(cdn, "jsDelivr CDN", "three.js 0.170.0 ES modules (3D view only)")
  System_Ext(firebase, "Firebase", "Auth (accounts) and Firestore (world, records, players)")
  Rel(player, game, "Plays", "HTTPS + WebSocket")
  Rel(owner, game, "Admin page, /debug, /export", "HTTPS, Basic auth")
  Rel(game, cdn, "Loads three.js through the import map", "HTTPS")
  Rel(game, firebase, "Relay: Admin SDK; page: Auth web SDK", "HTTPS")
```

### 2.2 Containers (L2)

```mermaid
C4Container
  title Containers — production layout (deploy/compose.prod.yml)
  Person(player, "Player")
  System_Boundary(host, "Docker host") {
    Container(nginx, "nginx 1.27", "Reverse proxy, TLS", "Serves static files from the site volume; proxies an allow-list to the relay")
    Container(site, "site (one-shot)", "copies files", "Copies index.html, admin.html, src/, mazes/ into the site volume")
    Container(relay, "relay", "Node 24, ws, firebase-admin", "net-server.js: rooms, lockstep forwarding, join, identity, store")
    ContainerDb(data, "data volume", "JSON file", "PAC_DATA fallback store")
    Container(backup, "backup", "cron-style job", "tools/export-db.cjs nightly")
    Container(certbot, "certbot", "Let's Encrypt", "Certificates")
  }
  System_Ext(fs, "Firestore / Firebase Auth")
  Container_Ext(page, "Game page", "ES modules in the browser", "src/app/main.js: core sim, adapters, UI")
  Rel(player, page, "Uses")
  Rel(page, nginx, "GET static, POST /ident, WS /room", "HTTPS/WSS 443")
  Rel(nginx, relay, "Proxies /room, /ident, /auth-config, /rooms, /room-map", "HTTP 8766")
  Rel(relay, fs, "Admin SDK")
  Rel(relay, data, "Reads/writes when no Firestore")
  Rel(backup, relay, "Exports DB")
```

In development, one relay container on port 8787 serves the static files *and* the WebSocket, next
to the Firebase emulators ([deploy/compose.dev.yml](deploy/compose.dev.yml)). See section 10.

---

## 3. Runtime view

### 3.1 Page load to playing

[src/app/main.js](src/app/main.js) is the page's composition root. It builds the parts below in this
order. The tests use the hooks it publishes on `window.__PAC_APP`.

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant W as warm.js
  participant M as main.js
  participant L as LoadingScreen
  participant R as Relay (net-server.js)
  participant X as Renderer (2D or 3D city)
  B->>W: index.html loads warm.js first
  W->>R: (only for ?room= links) open WebSocket early -> window.__PAC_WARM
  B->>M: module import (import map, stamped names)
  M->>M: setLang(?lang=), plugin ids, RULES_HEX = sessionHash(plugins, DEFAULTS)
  M->>R: POST /ident (IdClient.ensure, guest id)
  M->>R: GET /auth-config (200 -> auth-firebase, 404 -> auth-none)
  M->>R: GET map file (shell.loadMap)
  M->>X: choose renderer (?render=city -> dynamic import render-three-city), mount(cv, miniCv)
  X-->>L: watchModels(progress) -> loading.on("models")
  M->>L: ModelsGate + LoadingScreen, lobby guarded
  Note over L: start screen lists each model (done/all, MB)
  B->>M: player taps ENTER (pick {kind:"maze"})
  M->>L: loading.on("pick")
  L->>L: ModelsGate.pass waits until models are in
  M->>R: WS {t:"ident"}, then join (JoinFlow, 24 steps, rules hex compared)
  R-->>M: welcome (seat, seed, world opts) or C bundle (catch-up)
  M->>M: createWorld, replay bundle, start loop
  loop every frame
    M->>M: whole 50 ms ticks from lockstep inputs
    M->>X: frame(buildView(world), alpha)
  end
```

The 2D renderer has no models to load. With it, the gate opens at once.

### 3.2 Picking or switching a maze

`SessionOpener.play(pick)` in [src/app/session/session-opener.js](src/app/session/session-opener.js)
handles every way into a room: ENTER (my maze), a portal, a code typed in the lobby, watching, and a
`?room=` link. Only one session is open at a time. Each pick gets a generation number. If a newer
pick starts while an older one is still waiting, the older one closes its own socket and stops.

```mermaid
sequenceDiagram
  autonumber
  participant U as Player
  participant O as SessionOpener
  participant N as Net (net-relay)
  participant R as Relay
  participant P as Loop
  U->>O: play(pick)  (gen = ++gen)
  O->>O: leave(): stayEnd, saveOwned (steward's last snap), loop.stop, net.close({dead})
  O->>N: dial (adopt warm socket if any)
  alt pick.kind == "maze"
    O->>R: net.home() -> my home square {code, map}
  else by code
    O->>R: GET /room-map?code (shell.fetchRoomMap)
  end
  O->>O: stale()? -> close socket, return
  O->>O: shell.loadMap(square map or URL map)
  O->>P: LoopMaker.room(net, room{code, opts})
  P->>R: join {create?, watch?, mode, worldOpts, resumeSeat?, via?, nick, map}
  alt refused
    R-->>P: {t:"C", refused:key}
    O->>O: afterRefusal: reopen my maze, or lobby shows reason
  else accepted
    R-->>P: welcome / C bundle
    P->>P: started = true
  end
```

In the world map, a map pick goes either to `play` or to the command panel's target picker
(`WorldMapWiring`, set up in main.js).

---

## 4. Module and layer map

### 4.1 Layers

```mermaid
flowchart TB
  subgraph Page["Browser page"]
    app["src/app — composition root, session, loop, UI wiring"]
    adapters["src/adapters — render-canvas2d, render-three-city, hud-dom, input-keys/touch/bot, net-relay, audio-webaudio, auth-firebase/none, assets-pixelnight"]
    ports["src/ports — JSDoc contracts only (export {})"]
    lang["src/lang — en, bg"]
  end
  subgraph Shared["Shared by page and relay"]
    core["src/core — deterministic sim, machine, layers, view"]
    plugins["src/plugins — game features as plugins"]
    config["src/config — config.json, numbers table, maps legend, layers JSON"]
  end
  subgraph Relay["Node relay"]
    root["net-server.js — composition root"]
    server["server/** — rooms, join, protocol, http, identity, store, world, ..."]
  end
  app --> adapters --> ports
  app --> core
  app --> lang
  adapters --> core
  core --> config
  core --> plugins
  plugins --> config
  root --> server --> core
  server --> config
```

### 4.2 Dependency rules

| Rule | Where it is enforced or stated |
|---|---|
| The core imports only `src/config` and the plugin list [src/plugins/index.js](src/plugins/index.js). It never uses the DOM, `Date.now`, `Math.random` or floats for state. | Header of [src/core/units.js](src/core/units.js), [src/core/sim.js](src/core/sim.js); [test-b0/boundary.test.mjs](test-b0/boundary.test.mjs) checks that the core imports nothing from adapters or ports, that controllers import no tables, layers or machine, and keeps the plugin hook list fixed |
| Ports are contracts only. Adapters implement them, and only the app picks adapters. | [src/ports](src/ports) (8 files: assets, audio, auth, hud, input, net, render, settings) |
| The relay uses the same ES-module core through `require(esm)`. [src/package.json](src/package.json) sets `"type":"module"`, and the root package is CommonJS. | [package.json](package.json), [server/config/plugins.cjs](server/config/plugins.cjs) |
| On the relay, lower modules never call higher ones directly. They emit on `RelayEvents` ([server/events.cjs](server/events.cjs)), and the composition root wires those events to the higher module. | Headers of [server/rooms/seats.cjs](server/rooms/seats.cjs), [server/rooms/lockstep.cjs](server/rooms/lockstep.cjs), [server/rooms/room-sleep.cjs](server/rooms/room-sleep.cjs) |
| Dispatch goes through tables, not if-chains: WebSocket messages through [server/compose/message-table.cjs](server/compose/message-table.cjs) and [server/protocol/message-router.cjs](server/protocol/message-router.cjs); HTTP through [server/http/routes.cjs](server/http/routes.cjs); loading states through `STEPS` in [src/app/wait/loading-screen.js](src/app/wait/loading-screen.js); input sets through `INPUT_SETS` in main.js. | Code style |
| JavaScript does not build HTML. Markup lives in `<template>` elements in [index.html](index.html), and the code clones and fills them (for example [src/app/preloader.js](src/app/preloader.js)). | Code style |

### 4.3 Relay modules (server/**)

| Folder | Role |
|---|---|
| [server/rooms](server/rooms) | `RoomRegistry`, `RoomTimeline`, `Seats`, `SeatQueries`, `ResumeWindow`, `SeatHandover`, `Lockstep`, `FrameRelay`, `Outcomes`, `SnapJudge`, `RoomSleep`, `RoomWake`, `RoomMaps`, archive ring |
| [server/join](server/join) | `JoinFlow`: the join as a list of steps ([steps.cjs](server/join/steps.cjs)) |
| [server/protocol](server/protocol) | Message router, wire helpers (`refuse`, `refuseC`, `sendX`) |
| [server/http](server/http) | Routes, static files, gzip, content stamps, client log |
| [server/identity](server/identity), [server/auth](server/auth) | Guest ids and tickets, account desk; Firebase or fake auth |
| [server/store](server/store) | Store port, data checks, Firestore layout, write budget |
| [server/world](server/world), [server/portal](server/portal), [server/transit](server/transit), [server/owner](server/owner), [server/mission](server/mission), [server/market](server/market), [server/clans](server/clans), [server/profile](server/profile), [server/admin](server/admin) | World map squares and vacancy, portals and transits, owner commands, missions, market, clans, profiles, admin feed |
| [server/config](server/config) | Relay limits, plugin set and rules hash |

---

## 5. Deterministic simulation and netcode

### 5.1 The core

- Time: `TICK_MS = 50` (20 Hz), split into 10 substeps of `SUB_MS = 5`. Distances are integers with
  `SCALE = 1000` per cell. There are at most 16 ghosts (`GHOSTS_MAX`). Source: [src/core/units.js](src/core/units.js).
- Randomness: mulberry32 with a draw counter, part of the world state
  ([src/core/sim/rng.js](src/core/sim/rng.js)).
- `createWorld` ([src/core/sim.js](src/core/sim.js)) installs the parts in [src/core/sim](src/core/sim)
  in a fixed order. State lives in layers ([src/core/layers](src/core/layers)), and behaviour comes from
  rule tables run by the machine ([src/core/machine](src/core/machine)). The rule tables are JSON in
  [src/config/layers](src/config/layers), plus each plugin's `tables.json`.
- Input is one small code per seat per tick: none, left, right, back, use, next (0–5).
- The view: [src/core/view.js](src/core/view.js) `buildView` builds one plain View object per frame for
  the renderer and the HUD. The core itself has no notion of real time. Camera easing happens in the
  app.

### 5.2 Rules identity

`RULES_HEX = sessionHash(loadPlugins(set), DEFAULTS)` ([src/core/plugins.js](src/core/plugins.js))
hashes the machine's tables, the canonical numbers, the plugin ids and the command keys. The page
([src/app/rules.js](src/app/rules.js)) and the relay ([server/config/plugins.cjs](server/config/plugins.cjs))
compute it the same way. One join step refuses a page whose hash differs. Because the hash covers the
numbers, any edit to [src/config/config.json](src/config/config.json) needs the relay and every page
to update together.

### 5.3 Lockstep on the page

Client side: [src/adapters/net-relay](src/adapters/net-relay).

| Item | Value / behaviour | Source |
|---|---|---|
| Input delay | D = 3 ticks | [lockstep-consts.js](src/adapters/net-relay/lockstep-consts.js) |
| Redundancy | every batch repeats the last B = 8 ticks: `[T-B+1 .. T+D]` | lockstep-consts.js |
| Waiting for a peer | `wait` < 300 ms, `stall` > 300 ms (NACK `N` at most every 250 ms), `lost` after 10 s (or `HOLD_MS` 60 s while a peer has declared a pause) | [lockstep-step.js](src/adapters/net-relay/lockstep-step.js) |
| NACK answers | only from the page's own or archived records; it never makes up an input | lockstep.js |
| Desync check | hash `H` every 5 ticks (`T % 5 == 4`); a mismatch ends the session with `net.desyncTick` | [relay-pump.js](src/adapters/net-relay/relay-pump.js) |
| `lost` | not a death: it calls `comeBack()` | [relay-back.js](src/adapters/net-relay/relay-back.js) |

### 5.4 Lockstep on the relay

The relay forwards frames `I`, `N`, `F`, `H` and `p` ([server/rooms/frame-relay.cjs](server/rooms/frame-relay.cjs))
and commands `X`. It does not run the simulation during play. It does build worlds for snapshots,
owned rooms and catch-up bundles. Limits ([server/config/relay-limits.cjs](server/config/relay-limits.cjs)):

- `PROTO = 1`, `CMD_MAX = 1024` bytes, `SNAP_MAX = 65536`, `WORLD_OPTS_MAX = 1024`.
- Commands: `X_HORIZON = 40` ticks ahead, `X_PER_TICK = 4`.
- Some command kinds only the relay may stamp (`RELAY_ONLY`): portalIn, pkgPlace, pkgDrop, pkgClear,
  carry, kit, give, tempo, baitSet, baitClear, packTake.
- Outcome `O` (for example a conquest win) is accepted only when all live seats report the same value
  ([server/rooms/outcomes.cjs](server/rooms/outcomes.cjs)). More than one value means a desync.
- Snapshots: the steward (one chosen seat) sends a world snap every 600 ticks. The relay checks it
  against the other seats' hashes before accepting it as the room's base
  ([server/rooms/snapshots.cjs](server/rooms/snapshots.cjs), [src/app/loop-rules.js](src/app/loop-rules.js)).

### 5.5 Seats, lag and loss

- **Lag cut.** If one seat holds the room back for longer than `LAG_CUT` (1 s, config `relay.lagCut`),
  the relay cuts it with `{t:"cut"}` ([server/rooms/seats.cjs](server/rooms/seats.cjs)).
- **Closed socket.** [server/rooms/resume-window.cjs](server/rooms/resume-window.cjs) handles it. A
  watcher just leaves. A leaver, a cut seat or a room that has not started gets a hole at once.
  Otherwise the relay holds a `RESUME_MS` window (15 s) with a common pause, and after that the seat
  becomes a hole.
- **Hidden tab.** The page tells the relay (`net.setHidden` on `visibilitychange`), and the others
  pause for up to 10 s.
- **Holes.** The relay forwards zero input for a seat in a hole (`RoomTimeline.zeroInHole`).
  Abandoned squares are freed by [server/world/vacancy.cjs](server/world/vacancy.cjs).

### 5.6 Catch-up and reseat

- **Coming back** has one path: `comeBack()` ([relay-back.js](src/adapters/net-relay/relay-back.js)),
  with backoff `min(0.6 · 2^n, 5)` s (config `relay.backFirst`, `relay.backMax`).
- **The C bundle** ([net-catchup.js](net-catchup.js)) holds a snapshot at `T0`, the ticks `[T0..C)`
  and their hashes, where `T0 = max(baseAt, C − 2000)`. The page replays it
  ([catchup.js](src/adapters/net-relay/catchup.js), [catchup-replay.js](src/adapters/net-relay/catchup-replay.js))
  and checks the hashes.
- **Reseat.** `SeatHandover.giveSeat` ([server/rooms/seat-handover.cjs](server/rooms/seat-handover.cjs))
  hands a seat over in the middle of a round. This covers a player coming back to their own seat and
  a new player taking a declared hole. The world comes from the archive (snapshot plus tail). If the
  archive cannot make a bundle, the relay refuses with a real reason. It never fills the gap with
  zeros. The revival happens on a *common* tick:
  - For a seat with a recorded input stream, `RoomTimeline.revivalTick` gives `max(measured, maxT + 25)`.
    Here `measured` is the highest estimated live frontier plus `MARGIN = ceil(2·LINK_MS/TICK_MS) + 1`
    (29 ticks with the default `LINK_MS = 700`).
  - For a seat without a stream, the revival waits for the taker's first input (the BACK tick).

```mermaid
stateDiagram-v2
  [*] --> live
  live --> paused: socket closed (RESUME_MS window) / tab hidden
  paused --> live: same socket back (resume)
  paused --> hole: window ends
  live --> cut: holds room > LAG_CUT
  cut --> hole
  hole --> live: giveSeat (archive bundle) on common revival tick
  live --> [*]: leave / room ends
```

### 5.7 Room lifecycle

When the last seat leaves, a room that has an accepted snap *sleeps* on it. Otherwise it is forgotten
([server/rooms/room-sleep.cjs](server/rooms/room-sleep.cjs)). A sleeping room wakes when a player
enters ([server/rooms/room-wake.cjs](server/rooms/room-wake.cjs)). When the owner wins, the room
becomes an *owned maze*, saved as a record.

---

## 6. Plugin model

Game features are plugins. The standard list, in fixed order, is in [src/plugins/index.js](src/plugins/index.js):
coreCmds, towers, siege, ghostMods, ghostPatrol, ghostRoute, ghostHunt, ghostOrders, ghostAmbush,
ghostPosition, ghostSpread, artifacts, portals, mission, spawnShield, tempo. Test-only plugins
(probe, siegewin) load only through `?plugins=` on the page or `PAC_TEST_PLUGINS` on the relay.

A plugin is a plain object (loader: [src/core/plugins.js](src/core/plugins.js)):

| Key | Meaning |
|---|---|
| `id`, `version` | Identity. Part of the rules hash. |
| `layers` | State layers. Each one must declare `checksum` (or `checksum: null`). |
| `kinds`, `templates`, `mods` | Entity kinds and templates |
| `tables` | Rule tables for the machine (`tables.json`) |
| `cmds` | `{key: {check, apply}}`. A duplicate key throws unless it is marked `shared`. |
| `hooks` | Fixed set that never decides game outcomes: onCreate, onReset, legacyHash, onOwned, onEnterOwned, onHeroDie, onEnd, upgradeSnap, onTplSet |
| `methods`, `checks` | Helpers and load-time checks |
| `view` | Adapter-side module, loaded lazily by main.js; never imported by the core |

The old keys `rules`, `dims`, `actions` and `guards` throw on load. `registryWith` and `pluginsFor`
build a set from ids. The plugin set takes part in the rules hash, so the page and the relay must load
the same set.

> **Open question.** [src/plugins/market](src/plugins/market) (cargo.js, price.js) has no `index.js`
> and is not in the standard list. It works as a helper library, not as a plugin.

---

## 7. Rendering pipelines and asset loading

### 7.1 Render port

The Render port ([src/ports/render.js](src/ports/render.js)) has `mount(el, layer)`,
`frame(view, alpha, extras{away, calm})`, `dispose`, `toScreen`, `setCamera("follow-rotate" | "fixed-north")`
and `camera`. The app calls `frame` once per animation frame with the View from `buildView`.

| Pipeline | Adapter | Selected by |
|---|---|---|
| 2D canvas ("Pixel Night") | [src/adapters/render-canvas2d](src/adapters/render-canvas2d), assets from [assets-pixelnight](src/adapters/assets-pixelnight) | Default |
| 3D city | [src/adapters/render-three-city](src/adapters/render-three-city) | `?render=city` (dynamic `import()` in main.js) |

### 7.2 3D city

- three.js 0.170.0 comes from jsDelivr through the import map in [index.html](index.html).
- Scene parts: Stage, MazeMesh, Quarters/KitQuarters, DotsMesh, Heroes, Ghosts, GroundDecal (it reuses
  the 2D drawing code as a texture), CameraRig, HudLayer, Skyline, Fx, Props3D. The minimap stays a
  2D canvas (`#miniCv`).
- Config: [src/config/city-3d.js](src/config/city-3d.js) and looks in [src/config/city-looks.js](src/config/city-looks.js)
  (`neon` as the fallback, `neon-city`, `buildings`). [src/app/city-look.js](src/app/city-look.js)
  applies the chosen look and then a phone override: no antialias, max DPR 2, 1024 px shadow map and a
  lighter ghost model.
- GPU care: [gpu-loss.js](src/adapters/render-three-city/gpu-loss.js) asks the browser to restore a
  lost WebGL context. If it is not back within `lostReloadS` (4 s), the page reloads. `gpu-warm`
  uploads textures and shaders to the GPU before play.
- Models are `.glb` files under [docs/research/city-maze/assets](docs/research/city-maze/assets).

### 7.3 Model loading and the loading screen

```mermaid
flowchart LR
  ML["model-loads.js<br/>GLTFLoader + LoadingManager<br/>URL -> stamped name"] -->|"{done, all, items[{name, done, all, mb}]}"| LS
  LS["LoadingScreen<br/>src/app/wait/loading-screen.js<br/>STEPS: models, pick, shown, stopped, capped"] --> PRE["preloader.js<br/>#preload start screen"]
  LS --> SPIN["#stageWait spinner"]
  LS --> MG["ModelsGate<br/>holds last pick"]
  MG -->|"pass(() => opener.play(pick))"| SO["SessionOpener"]
```

- [model-loads.js](src/adapters/render-three-city/model-loads.js) loads each named model and reports
  progress. If a model stalls for `stallMs` (15 s), it asks again with `?try=n`, up to 3 tries. A model
  that still fails counts as done, so the game is never blocked forever.
- [src/app/wait/loading-screen.js](src/app/wait/loading-screen.js) is one state object driven by a
  `STEPS` dispatch table. It paints the start screen ([preloader.js](src/app/preloader.js): one row per
  model with count and MB, plus a bar) and the in-game spinner. Other code subscribes with `watch(fn)`,
  and `guard(lobby)` wraps the lobby. By commit history, the start screen offers PLAY NOW after 8 s and
  goes away on its own after 60 s.
- [src/app/models-gate.js](src/app/models-gate.js) keeps the last pick and runs it once the models are in.

### 7.4 Static files and caching

- With stamping on (the default unless `PAC_STAMP=0`), [server/http/stamps.cjs](server/http/stamps.cjs)
  (`SiteStamps`) hashes every file under `src` and `docs/research/city-maze/assets` with sha256,
  shortened to 10 characters. Files are then served as `name.<hash>.ext` with
  `Cache-Control: public, max-age=31536000, immutable`.
- HTML pages get the stamped names merged into their import map. They are served `no-cache` with a
  sha256 ETag. Old stamps still resolve to the current file.
- [server/http/static-file.cjs](server/http/static-file.cjs) gzips text types at level 6 and sends an
  ETag built from size and mtime.

---

## 8. Configuration and i18n

- **Numbers.** Every game number is in [src/config/config.json](src/config/config.json). Its sections
  include base, hero, ghosts, energizers, spawn, bombs, score, conquest, siege, relay, world, wallet,
  transit, mission, shop, market, worldMap, eventLog, audio, keys, wait, desktop, tempo and commands.
  - [src/config/numbers-table.js](src/config/numbers-table.js) declares each row as
    `N(at, conv, min, max, unit, note)`.
  - [src/config/numbers.js](src/config/numbers.js) converts the rows into `DEFAULTS` and merges in
    `artifacts.json`.
  - A world can override numbers through `worldOpts.numbers`.
- **Protocol limits** stay outside config.json on purpose, because they are not game rules:
  [server/config/relay-limits.cjs](server/config/relay-limits.cjs) and [src/config/relay-numbers.cjs](src/config/relay-numbers.cjs).
- **Relay process settings** come from `PAC_*` environment variables read in [net-server.js](net-server.js).
  Examples: `PAC_STALE_MS` (3000), ended rooms 60 s, `PAC_MAXN` (16), archive 100 rooms / 4 MB,
  `PAC_DATA`, `PAC_STAMP`, `PAC_CLIENT_LOG`, `PAC_TRUST_PROXY`, `PAC_RAW_IDS`, `PAC_DEBUG_OPEN`,
  `PAC_RESUME_MS`, `PAC_LAG_CUT`.
- **Mazes** are text files in [mazes](mazes). The legend is in [src/config/maps.json](src/config/maps.json),
  and the relay reads them with [tools/maps.cjs](tools/maps.cjs). Mazes come only from these files and
  are never generated.
- **Admin page.** It shows the numbers read-only. Editing numbers from the page is still a TODO in the
  README.
- **i18n.** [src/lang/index.js](src/lang/index.js) provides `setLang(?lang=)` and `t(key, args)`. English
  is the default, and Bulgarian also exists. The core and the relay deal only in keys (for example the
  refusal `refused.archive`, the end reason `net.desyncTick`). Texts are filled in on the page, also
  for templates through `data-t` attributes.

---

## 9. Persistence

### 9.1 Relay

[relay-store.cjs](relay-store.cjs) `openStore` picks one adapter behind the port `makeStore`
([server/store/store-port.cjs](server/store/store-port.cjs)):

| Adapter | When | Notes |
|---|---|---|
| Firestore | a database handle is given | Collections `squares/{x},{y}`, `records/{code}`, `players/{pid}`, `missions/{id}` ([firestore-layout.cjs](server/store/firestore-layout.cjs)). Firestore cannot store nested arrays, so they are wrapped as `{"$a": [...]}`. `WriteBudget` ([write-budget.cjs](server/store/write-budget.cjs)) caps writes per day (20,000, with 25% kept for accounts). |
| JSON file | `PAC_DATA` is set | Flushed every 2 s: write `.tmp`, fsync, rename |
| Memory | otherwise | Lost on restart |

The data shape and its checks are in [server/store/store-data.cjs](server/store/store-data.cjs).
[deploy/firestore.rules](deploy/firestore.rules) denies all direct client access, so only the relay
(Admin SDK) touches the database. [tools/export-db.cjs](tools/export-db.cjs) and
[tools/import-db.cjs](tools/import-db.cjs) move data in and out.

### 9.2 Page

- Settings are in `localStorage` under `pac.settings` (settings port).
- `IdBook` keeps the guest id in local and session storage. The session copy keeps two tabs apart.
- Mission state is in `localStorage`. The clans page keeps its data through
  [src/clans/store](src/clans/store) (local or memory).

### 9.3 Identity

Every socket first sends `{t:"ident"}`. Guest ids come from `POST /ident`
([server/identity](server/identity)). Accounts use Firebase Auth when `GET /auth-config` returns the
public web config. When it returns 404, the page uses the auth-none adapter.

---

## 10. Deployment topology

```mermaid
flowchart LR
  subgraph Dev["Development (deploy/dev-up.sh + compose.dev.yml)"]
    dr["relay :8787<br/>static + WS + client log"] --- emu["Firebase emulators<br/>auth 9099, firestore 8080 (host 127.0.0.1:8180)<br/>project demo-pacman"]
  end
  subgraph Prod["Production (compose.prod.yml)"]
    ng["nginx :443 TLS"] -->|allow-list| pr["relay :8766 (internal)"]
    ng --> vol[("site volume")]
    st["site (one-shot copy)"] --> vol
    pr --> dv[("data volume")]
    bk["backup (export-db)"] --> pr
    cb["certbot"] --> ng
  end
  pr --> fsx["Firestore (service account secret)"]
```

- **Image.** [deploy/Dockerfile.relay](deploy/Dockerfile.relay): `node:24-slim`, `npm ci --omit=dev`,
  runs as `USER node`, starts `node net-server.js`. [.dockerignore](.dockerignore) leaves out the
  tests, most of `docs` (it keeps the 3D model folder) and the secrets.
- **Secrets** are Docker secret files: the admin password, the Firebase service account and the id
  key. [deploy/dev-up.sh](deploy/dev-up.sh) creates the dev env file once. The values are not part of
  this document.
- **nginx** ([deploy/nginx/site.conf.template](deploy/nginx/site.conf.template)):
  - Request rate limits for HTTP and for `/ident`.
  - Security headers: HSTS, nosniff, `X-Frame-Options DENY` and a CSP.
  - It proxies only `/room` (WebSocket), `/ident`, `/auth-config`, `/rooms` and `/room-map`.
    `/export`, `/drop` and `/debug` are never proxied.
  - Static files are served from the site volume. Documents and plain names revalidate on every load
    (`expires epoch`); content-stamped names (`name.<10 hex>.ext`) get a one-year `max-age`, and a
    stamp from a previous deploy falls back to the current plain file via the `@old_stamp` location.
  - The CSP `script-src` carries `$csp_inline`: one `sha256` source per inline import map, generated
    at deploy time (below), plus `cdn.jsdelivr.net` for three.js. `connect-src` admits `blob:`/`data:`
    for GLTF embedded textures.
- **Site export.** The one-shot `site` service copies the three pages (`index.html`, `admin.html`,
  `clans.html`), `src/`, `mazes/` and the 3D asset tree into `/site/www`, then runs
  [tools/export-site.cjs](tools/export-site.cjs) ([server/http/site-export.cjs](server/http/site-export.cjs)).
  That step applies the same `SiteStamps` scheme the relay uses in dev: it hard-links each stamped name,
  rewrites each page's import map, and writes `/site/conf/csp.conf`, an nginx include outside the
  document root.
- **Redeploying the relay** drops every live room socket. Pages come back through `comeBack()`, but
  the round in progress is interrupted.

---

## 11. Testing strategy

- **Unit and module tests.** [test-b0](test-b0) holds about 336 `*.test.mjs` files for `node:test`.
  Run them one file at a time with Node 24, for example `node --test test-b0/lang.test.mjs`.
  [package.json](package.json) has no working `test` script. Fixtures are in
  [test-b0/fixtures](test-b0/fixtures).
- **Architecture guards.** [test-b0/boundary.test.mjs](test-b0/boundary.test.mjs) checks the import borders
  (the core imports nothing from adapters or ports; controllers import no tables, layers or machine)
  and keeps the plugin hook list fixed.
- **Browser and multi-tab gates.** There are 11 Python scripts in test-b0, for example
  [test-siege.py](test-b0/test-siege.py), [test-admin.py](test-b0/test-admin.py) and
  [siege_walk.py](test-b0/siege_walk.py). They drive real pages through the `window.__PAC_APP` hooks.
- **Smoke.** [tools/dev-smoke.cjs](tools/dev-smoke.cjs) runs against a dev relay. [tools/golden](tools/golden)
  holds golden scenario runs (`run.cjs`, `scenarios.cjs`).
- **Policy.** Unit tests come with every change. The full browser gates run only for large, breaking
  changes. See [docs/wiki/ops-tests.md](docs/wiki/ops-tests.md).

---

## 12. Cross-cutting concerns

- **Errors.**
  - A refused join carries a key (`{t:"C", refused}`). The page either reopens the player's own maze
    or shows the reason in the lobby (`afterRefusal`).
  - A desync ends the session with a key instead of continuing with a wrong world.
  - A model that fails to load counts as done, and a lost GPU context reloads the page.
- **Client log to the relay.** [src/app/client-log.js](src/app/client-log.js) sends errors, unhandled
  rejections, `pagehide`, WebGL context loss and restore, and maze-pick timings with `sendBeacon` to
  `POST /client-log` ([server/http/client-log.cjs](server/http/client-log.cjs)). It is on only with
  `PAC_CLIENT_LOG=1` (the dev compose), and each body is capped at 4096 bytes and 300 characters per
  line. nginx does not proxy this path.
- **Phone performance.**
  - The phone look override and the lighter ghost model.
  - Smaller textures (JPEG instead of PNG, Sacré-Cœur cut from 41.7 MB to 19.8 MB).
  - Textures and shaders uploaded to the GPU up front, and content-stamped immutable caching.
  - Early WebSocket warm-up for `?room=` links.
  - The loop caps a frame's dt at 250 ms and uses a 40 ms watchdog when rAF stalls.
- **Security.**
  - All game authority sits in the lockstep agreement (hashes, outcomes that all seats must agree on).
    Commands that change ownership, money or travel are `RELAY_ONLY`.
  - Message sizes and command rates are capped.
  - Admin endpoints use Basic auth with a 2 s delay between tries and 5 tries. `/export` is always
    guarded.
  - The `/debug` dump hides socket ids (as sha256 tags) and private maze seeds.
  - Paths that contain a backslash or `%5C` return 400.
  - Firestore rules deny all client access.
  - Behind nginx: `PAC_TRUST_PROXY=1`, `PAC_RAW_IDS=0`.

---

## 13. Architecture decision records

### ADR-1 Deterministic lockstep with a relay, not an authoritative server
- **Context.** Many rooms run at once on one small host, with players on phones and bad links.
- **Decision.** Every page runs the full simulation. The relay forwards inputs, checks hashes and
  outcomes, keeps snapshots, and does not step the world during play.
- **Consequences.** Relay CPU cost is low. Any non-deterministic code (floats, `Date.now`, a different
  plugin set) shows up as a desync. Hidden state is not secret from the client. A slow seat holds back
  the room, so the relay needs `LAG_CUT`, pauses and holes.

### ADR-2 Ports and adapters on the page
- **Context.** The look (2D now, 3D city next), input (keys, touch, bot), network and auth all have to
  be replaceable.
- **Decision.** JSDoc-only ports in [src/ports](src/ports), adapters in [src/adapters](src/adapters),
  and main.js as the only place that picks them.
- **Consequences.** The 3D city was added without changing the core. Ports are not type-checked, so a
  missing method is found only at run time (see the `setDrop` note in section 14).

### ADR-3 Features as plugins with a fixed hook set
- **Context.** Siege, artifacts, portals, missions and ghost behaviours kept growing.
- **Decision.** Each feature is a plugin in a fixed order. Its rules live in tables, and its hooks never
  decide outcomes.
- **Consequences.** Features stay local. The plugin set is part of the rules hash, and the page and the
  relay must agree on it.

### ADR-4 Numbers are part of the rules identity
- **Context.** Changing one number on one side would silently desync rooms.
- **Decision.** `sessionHash` covers the canonical numbers, and the join refuses on a mismatch.
- **Consequences.** It is safe, but a change of numbers forces the relay and all pages to update
  together. Live editing from the admin page needs a versioning plan first.

### ADR-5 One composition root per program, events upward
- **Context.** `net-server.js` was one very large file.
- **Decision.** Split it into many single-purpose classes under [server](server). The root builds them in
  dependency order. Lower classes reach higher ones only through `RelayEvents`.
- **Consequences.** Each file is small and testable. The build order in `net-server.js` is load-bearing,
  and reading a flow means following events.

### ADR-6 Content-stamped file names
- **Context.** Phones cached stale modules and models, and a reload mixed old and new code.
- **Decision.** The relay serves `name.<hash>.ext` with an immutable cache and rewrites the HTML import
  map. HTML is served `no-cache`.
- **Consequences.** Caching is correct and fast when the relay serves the files. Production nginx serves
  static files itself, so this does not apply there yet (section 14).

### ADR-7 Store behind a port; Firestore with a JSON fallback
- **Context.** Local development and tests need no cloud, and production needs durable storage.
- **Decision.** Use `makeStore` with Firestore, JSON-file and memory adapters, and add a write budget.
- **Consequences.** The same relay code runs everywhere. The Firestore document shape is limited (the
  `$a` wrapping).

---

## 14. Known risks and technical debt

| # | Risk / debt | Evidence |
|---|---|---|
| 1 | ~~**The CSP in production likely blocks the page.**~~ **Resolved:** the inline-script hashes are generated at deploy time by the site export and injected through an nginx include; `cdn.jsdelivr.net` is allowed. Verified against nginx 1.27 with the real template: zero CSP violations with the 3D renderer. | [deploy/nginx/site.conf.template](deploy/nginx/site.conf.template), [server/http/site-export.cjs](server/http/site-export.cjs) |
| 2 | ~~**Production does not ship everything the page needs.**~~ **Resolved:** the `site` service now also copies `clans.html` and the 3D asset tree. | [deploy/compose.prod.yml](deploy/compose.prod.yml) |
| 3 | ~~**No content stamps in production.**~~ **Resolved:** the site export stamps the files once at deploy, and nginx serves the stamped names with a one-year `max-age`. | site.conf.template, [server/http/stamps.cjs](server/http/stamps.cjs) |
| 4 | **Build-context hygiene (downgraded from "slow start").** Profiled: stamping 673 files takes about 0.6 s on a warm cache. The 1.3 GB on disk is about 1.2 GB of *untracked* research models that only exist in a local workspace. They still get into a locally built image, because `.dockerignore` keeps the whole asset tree. An image built from a clean checkout hashes about 95 MB. Mitigation: build production images from a clean checkout, or allow-list the shipped models. | stamps.cjs, [.dockerignore](.dockerignore) |
| 5 | **Model size on phones.** Single models are 11–20 MB, and the 3D plan aims for 20–50 MB in total. iOS takes the GPU context away under memory pressure, and the page then reloads. | [docs/city-3d-plan.md](docs/city-3d-plan.md), gpu-loss.js |
| 6 | **Model licensing.** The 3D plan says models stay out of git until licensing is clear, yet 79 `.glb` files are tracked in a public repository. | `git ls-files '*.glb'` |
| 7 | **Changing numbers needs a lockstep deploy** (ADR-4). The admin page is read-only. | [src/app/rules.js](src/app/rules.js) |
| 8 | **Layer leak.** App and relay code import `SIEGE_SEATS` from the siege plugin. | [src/app/loop-open.js](src/app/loop-open.js), net-server.js |
| 9 | **Port drift.** The net adapter exposes `setDrop`, which the net port does not document. | [src/adapters/net-relay/relay-api.js](src/adapters/net-relay/relay-api.js), [src/ports/net.js](src/ports/net.js) |
| 10 | **No single test command.** `npm test` fails by design, and tests run one file at a time. | [package.json](package.json) |
| 11 | **Legacy files at the root.** [pacman-core.js](pacman-core.js) (the old UMD core) and [net-catchup.js](net-catchup.js) sit outside `src/` and `server/`. | repository root |
| 12 | **`/client-log` has no authentication** and logs client IPs when it is on. It is on only in dev and is not proxied in production. | [server/http/client-log.cjs](server/http/client-log.cjs) |
| 13 | **A redeploy interrupts live rounds.** | section 10 |
| 14 | **Mixed-language comments** (English and Bulgarian) in core relay files such as seat-handover.cjs and room-timeline.cjs. | |
| 15 | **No compile-time contract checks** for ports and plugin shapes beyond load-time throws. | [src/core/plugins.js](src/core/plugins.js) |

### Where docs and code disagree

- [docs/wiki/dev-architecture.md](docs/wiki/dev-architecture.md) lists 6 ports and 9 adapters. The code
  has 8 ports (it adds audio and settings) and 11 adapters (it adds render-three-city and audio-webaudio).
- [src/ports/render.js](src/ports/render.js) calls the three.js city "planned". It exists behind
  `?render=city`.
- [README.md](README.md) TODO lists the isometric 3D city as future work. It exists behind the flag,
  and the default view is still the 2D one.
- [docs/city-3d-plan.md](docs/city-3d-plan.md) says models stay out of git, but 79 `.glb` files are
  tracked.
- ~~The CSP hash in the nginx template does not match index.html (risk 1).~~ Resolved; the hash is now generated.

---

## 15. Glossary

| Term | Meaning |
|---|---|
| **Room** | One running maze with up to 16 seats, identified by a code. Each world-map square has one. |
| **Seat** | A player's slot in a room's lockstep. It has an index, an input stream and a frontier. |
| **Hole** | A seat whose player is gone. The relay forwards zero input for it until someone takes it. |
| **Steward** | The seat chosen to send world snapshots and the final save. |
| **Tick** | One 50 ms step of the simulation. |
| **Frontier** | The last tick for which a seat has sent input. |
| **D / B** | Input delay (3 ticks) and redundancy tail (8 ticks) of the lockstep. |
| **NACK (`N`)** | A page asking for inputs it is missing. |
| **`H`** | A world hash sent every 5 ticks for desync detection. |
| **`O`** | An outcome report (for example a win). All live seats must agree. |
| **`X`** | A command stamped on a future tick (owner, market, portal, and so on). |
| **C bundle** | Catch-up data: snapshot, ticks and hashes for a page that joins or comes back mid-round. |
| **comeBack** | The page's single reconnect path, with backoff. |
| **Reseat / giveSeat** | Handing a seat to a returning or new player in the middle of a round. |
| **BACK tick** | The common tick on which a reseated player comes back to life. |
| **LAG_CUT** | The time a seat may hold back the room before it is cut (1 s). |
| **RULES_HEX** | The hash of plugins, tables and numbers that page and relay must share. |
| **Owned maze** | A room conquered by a player and saved as a record. |
| **Sleep / wake** | A room with no seats kept on its last snapshot, and restored when someone enters. |
| **Stamp** | The 10-character content hash in a served file name. |
| **Look** | A named 3D city style in city-looks.js. |
| **Pixel Night** | The 2D look and its asset adapter. |
