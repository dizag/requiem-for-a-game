# Модули и публични функции

← [HTTP адреси](api-http.md) · Следваща: [Формати на конфигурацията →](api-config-formats.md)

## Ядро (`src/core`)

Ядрото няма DOM. Входна точка: `src/core/index.js`.

| Износ | Какво е | Къде |
|---|---|---|
| `createWorld(opts)` | прави свят | `src/core/index.js:3`, `src/core/sim.js:71` |
| `fnv1a`, `parseLayout` | хеш и четене на карта | `src/core/index.js:3` |
| `SCALE`, `TICK_MS`, `SUB_MS`, `KILL2` | константи (1000 миликлетки, 50 ms, 5 ms) | `src/core/index.js:3` |
| `sessionHash`, `loadPlugins` | хеш и сливане на плъгини | `src/core/index.js:4`, `src/core/plugins.js:149-227` |
| `STD_PLUGINS`, `REGISTRY`, `pluginsFor` | списък плъгини | `src/core/index.js:5`, `src/plugins/index.js:49-51` |

### Методите на света `w`

Задават се в `src/core/sim.js:231-252`.

| Метод | Работа |
|---|---|
| `start()` | от `ready` към `play` |
| `beginTick()`, `stepTick` | начало и стъпка на тик |
| `applyCmd(seat, c)` | команда на играч (диспечер по `c.k`) |
| `applySys(seat, {k})` | системна команда от релето |
| `entrySpot` | място за влизане при обсада |
| `templateOf(kind)` | шаблон на дух |
| `rebase`, `grow` | промени на картата |
| `snapshot`, `serialize`, `restore` | снимка и възстановяване |
| `tickHash`, `wireHash`, `layerChecksums`, `layerSums` | хешове за проверка |
| `mazeId` | id на лабиринта |

Тестов колан (`installHarness`): `setPos`, `ghostSet`, `setWant`, `snap0` (`sim.js:252`).

## Портове на клиента (`src/ports`)

Портовете са само JSDoc типове. Адаптерите са в `src/adapters/*`.

| Порт | Главни методи | Адаптери | Къде |
|---|---|---|---|
| Net | `home`, `open`, `sendCode`, `sendCmd`, `sendCmdAs`, `onCarry`, `onTick`, `onResume`, `sendOutcome`, `sendReport`, `sendSnap`, `shop`, `buy`, `fee`, `pump`, `advance`, `startNow`, `status`, `setHidden`, `hist`, `leave`, `dropSocket` | `net-relay` | `src/ports/net.js:140-200` (по `@property` реда), типове `:8-75` |
| Input | `onIntent`, `dispose`, `poll`. Intent: turn, dir, cmd, start | `input-keys`, `input-touch`, `input-bot` | `src/ports/input.js:16-24` |
| Render | `draw2d` за плъгини, `t`, `seatTint`, `ownerTint` | `render-canvas2d` | `src/ports/render.js:14-46` |
| Hud | `update`, `dispose`, `onIntent` | `hud-dom` | `src/ports/hud.js:16-20` |
| Assets | `get(name)` | `assets-pixelnight` | `src/ports/assets.js:11-16` |
| Auth | `signInGoogle`, `signInEmail`, `signUpEmail`, `resetPassword`, `resendConfirm`, `signOut` | `auth-firebase`, `auth-none` | `src/ports/auth.js:13-26` |

Неясно: `NetStatus` споменава `setDrop(true)` (`src/ports/net.js:112`), но `setDrop` го няма в списъка с методи на порта.

## Цикъл на играта (`src/app`)

- `createLoop(o)` в `src/app/loop.js:79`. Опциите са описани в `loop.js:60-78` (core, net, render, hud, inputs, seed, room, makeWorld, replay, now, hooks).
- Цикълът се сглобява от части: `installClock` (`loop-clock.js:5`), `installInput` (`loop-input.js:7`), `installNet` (`loop-net.js:7`), `installFrame` (`loop-frame.js:10`), `installOpen` (`loop-open.js:6`), `installWin` (`loop-win.js:20`).
- Правила на цикъла: `src/app/loop-rules.js:6-49` (TICK 50, DBL_MS 350, WIN_MENU_MS 2500, SNAP_TICKS 600, SNAP_MAX 64 KiB, `otherWin`, `myWin`, `ownerFell`, `exitPick`). `defendPick` вече го няма: бутонът DEFEND е махнат.
- Корен на сглобяването: `src/app/main.js`. Админ страницата: `src/app/admin/main.js`.

### Команди от разстояние (`src/app/command`)

| Модул | Какво прави | Къде |
|---|---|---|
| `AttackBook` | моите нападнати лабиринти: `note(code, n)`, `drop(code)`, `codes()`, `attacked(code)`, `last()`, `onChange`, `fromMap(msg)` | `src/app/command/attack-book.js:5-41` |
| `SideCommand` | втори сокет, който гледа избрания лабиринт като командир; `SIDE_RENDER` не рисува нищо; `sideLoopMaker` прави цикъла му | `src/app/command/side-command.js:17,26,92` |
| `CommandTarget` | кой цикъл захранва командния панел: `mainUpdate`, `sideUpdate`, `pick`, `want`, `jumpAlert`, `viewing`, `gone`, `closed`; отваря панела сам | `src/app/command/command-target.js:18-106` |
| `IntentInput` | вход (порт Input), подаван отвън с `emit(intent)` | `src/app/command/intent-input.js:7` |
| `CommandWiring` | сглобява горните три, за да ги раздаде `main.js` | `src/app/command/wiring.js:20` |

### Карта на света (`src/app/worldmap`)

| Модул | Какво прави | Къде |
|---|---|---|
| `mapModel(msg, goal, marks)`, `cellAt` | модел на картата с `code`, `attacked`, `viewing` за всеки квадрат; пиксел → квадрат | `src/app/worldmap/model.js:77` |
| `createWorldMapController` | отваря/затваря, `pick` (щракване върху мой лабиринт), `open` | `src/app/worldmap/controller.js:48` |
| `createWorldMapView` | рисува, приема щракване, движи пулса | `src/app/worldmap/view.js:55` |
| `createPulse` | пулсът на червената рамка, докато има нападнат лабиринт | `src/app/worldmap/pulse.js:24` |
| `WorldMapWiring` | сглобява изгледа и контролера; `startOpen`, `marks`, `onPick`, `book` | `src/app/worldmap/wiring.js:17` |

Други нови: `createCarryHud` (иконата на носената пратка, `src/adapters/hud-dom/carry.js:41`), `KEYS` и `resolveAlertKey` (`src/config/keys.js:11,16`).

## Реле (`server/`)

Коренът е `net-server.js` (`startServer`, редове 136-288).

| Папка | Главни класове |
|---|---|
| `server/protocol` | MessageRouter, wire (`refuse`, `refuseC`, `sendX`) |
| `server/join` | JoinFlow и стъпките му |
| `server/rooms` | Lockstep, FrameRelay, Outcomes, Seats, ResumeWindow, RoomSleep, RoomWake, Snapshots, SeatHandover, архив |
| `server/identity` | IdTickets, IdentityGate, AccountDesk, AccountSessions, PlayerMove, GuestId |
| `server/store` | `makeStore`, Firestore адаптер, WriteBudget, store-data |
| `server/world` | MazeRecords, HomeSquares, Conquest, MapKnowledge, OwnerFees, OwnerTempo, OwnerAlerts, HueBook, Vacancy |
| `server/transit`, `server/portal` | Transits, Cooldowns, PortalEntry |
| `server/mission` | MissionBook, KitBook, MissionCarry, Shop |
| `server/profile` | ProfileBook, ProfileQueries, ProfileStats |
| `server/owner` | OwnerCommands (XC/XR) |
| `server/admin` | AdminFeed, AdminGuard |
| `server/http` | HttpRoutes, RateLimiter, client-key |
| `server/compose` | сглобяване: message-table, world/economy/account/login side |
| корен | `relay-store.cjs`, `relay-world.cjs`, `relay-wallet.cjs`, `relay-xc.cjs`, `relay-admin.cjs`, `relay-roommap.cjs`, `net-catchup.js`, `pacman-core.js` |

## Инструменти (`tools/`)

| Файл | Работа | Аргументи |
|---|---|---|
| `tools/dev-smoke.cjs` | бърза проверка на пуснато реле | `--url`, `--auth`, `--project`; изход 0, 1 или 3 |
| `tools/export-db.cjs` | износ на базата през `/export` | `--url`, `--out`; `PAC_ADMIN_PASS` |
| `tools/import-db.cjs` | внос в Firestore | `--in`, `--confirm`; `PAC_FIREBASE_PROJECT` |
| `tools/maps.cjs` | работа с картите | неясно (не прочетох аргументите) |
| `tools/golden/*.cjs` | записани сценарии: record, run, scenarios | — |

← [HTTP адреси](api-http.md) · Следваща: [Формати на конфигурацията →](api-config-formats.md)
