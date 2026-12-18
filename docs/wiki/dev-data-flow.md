# Поток на данни

← [Папки](dev-folders.md) · Следваща: [Мрежов модел →](dev-network.md)

## Един кадър в страницата
1. Адаптер за вход (`keys`, `touch`, `bot`) вика `onIntent` (`src/app/loop-input.js:62-66`).
2. Сам: намерението влиза в опашка (`pending`, `wantQ`, `cmdQ`). В мрежа: `net.sendCode(code)` или `net.sendCmd(c)`.
3. `frame(dt)` (`src/app/loop-frame.js:74-107`) пуска мрежовата или самостоятелната стъпка.
4. `buildView(world, me, extras)` прави замразен изглед (`src/core/view.js:127-203`).
5. Рисуване по контролни точки (`src/app/loop-draw.js` → `src/app/draw/`, порт `src/ports/track.js`), после `render.frame(view, alpha, {away})` и `hud.update(view, info)` (`loop-frame.js:98-105`).

## Един ход в мрежа
```mermaid
sequenceDiagram
  participant In as Вход
  participant L as Цикъл loop
  participant N as net-relay
  participant R as Relay
  participant W as Свят core
  In->>L: onIntent turn
  L->>N: sendCode code
  N->>R: I tick codes
  R-->>N: I от другите места
  N->>L: onTick tick codes cmds stage needHash
  L->>W: beginTick, applySys, applyCmd, stepTick
  W-->>L: out, reports, wireHash
  L->>N: sendOutcome O, sendReport K, sendSnap
  N->>R: H hash на всеки 5 хода
```
Код: `src/app/loop-net.js:27-58`, `src/adapters/net-relay/relay-pump.js`.

## Сам (без мрежа)
`runSolo` (`src/app/loop-input.js:71-98`) на всеки 50 ms: `beginTick` → ботове → намерения → команди → код → `stepTick`.

## Събития в релея
Долните части излъчват, горните слушат (`server/events.cjs`):

| Събитие | Излъчва | Слуша |
|---|---|---|
| `seatClose` | AccountSessions при изгонване (`net-server.js:166`) | ResumeWindow.onClose (`:229`) |
| `roomEmpty` | Seats / ResumeWindow (`:185,206`) | RoomSleep.restRoom (`:192`) |
| `wakeRoom` | SnapJudge (`:202`) | RoomWake.wakeRoom (`:234`) |
| `giveSeat` | Lockstep (`:222`) | SeatHandover.giveSeat (`:230`) |
| `sendNames` | Seats (`:184`) | AdminFeed.sendNames (`:255`) |
| `joined` | Lockstep, RoomWake, стъпка seat (`server/events.cjs:28`) | TempoSync, KitBook, MissionCarry |
| `homeKnown` | HomeSquares (`server/compose/world-side.cjs:51`) | MapKnowledge (`:65`) |
| `tellCid` | Conquest, MissionCarry | Transits.toCid (`world-side.cjs:78`) |
| `seatOut` | Seats, Lockstep (`server/rooms/seats.cjs:192`, `lockstep.cjs:266`) | Conquests.noteOut, ProfileStats, MissionCarry |
| `roomWiped` | RoomSleep (`room-sleep.cjs:46`) | MissionCarry |
| `defended`, `mazeWon`, `mazeLost` | Conquest (`server/world/conquest.cjs:63,132-135,173-174`) | ProfileStats; `defended` и OwnerAlerts (`server/world/owner-alerts.cjs:13`) |
| `transitPaid` | Transits (`transits.cjs:64`) | ProfileStats |
| `transitEnded` | Transits (`:89`) | OwnerCommands (`owner-commands.cjs:35`) |
| `report` | MissionReports (`mission-reports.cjs:100`) | KitBook, MissionCarry |

## Тревога за нападнат лабиринт
Кой мой лабиринт е нападнат, страницата знае от две места:
1. Когато нападател влезе, релеят праща на собственика `{t:"alert", code, n}` (`server/transit/transits.cjs:105-112`) и му праща нова карта.
2. Когато последният нападател излезе или падне, Conquest излъчва `defended`. OwnerAlerts го чува и праща `{t:"alert", code, n:0}` и нова карта (`server/world/owner-alerts.cjs:15-18`).
3. В картата `{t:"map"}` всеки **мой** квадрат носи `code` и `attackers` (`server/world/map-knowledge.cjs:149-157`). Така и презаредена страница вижда кой е нападнат.

В страницата `SignalRouter` записва тревогата в `AttackBook` (`src/app/signals.js:110-119`), а картата я записва чрез `AttackBook.fromMap` (`src/app/main.js`, `onMap`). Промяна в книгата прерисува световната карта (червената рамка) и пали или гаси бутона ТРЕВОГА (F).

```mermaid
sequenceDiagram
  participant R as Relay
  participant S as SignalRouter
  participant B as AttackBook
  participant M as Световна карта
  participant P as Панел и лента
  R-->>S: alert code n
  S->>B: note code n
  R-->>B: map squares code attackers (fromMap)
  B-->>M: onChange, redraw
  B-->>P: onChange, refresh ТРЕВОГА
```

## Таймери в релея
Seats на 10 ms (изрязване на изоставащи, `seats.cjs:238-239`); Vacancy (`vacancy.cjs:50`); AdminFeed на 1 s; MissionSpawn на 60 s; MissionSweep на 1 s; запис във Firestore (`firestore-store.cjs:83`).

---
← [Папки](dev-folders.md) · Следваща: [Мрежов модел →](dev-network.md)
