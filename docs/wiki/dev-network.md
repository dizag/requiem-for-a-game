# Мрежов модел

← [Поток на данни](dev-data-flow.md) · Следваща: [Машини на състоянията →](dev-state-machines.md)

## Основни идеи
- **Строг lockstep.** Ход се изпълнява само когато са дошли входовете на всички места (`src/adapters/net-relay/lockstep.js:4-15`).
- Ход = 50 ms, 10 подстъпки по 5 ms (`src/core/units.js:8`). Позициите са цели „миликлетки“ (1000 на клетка, `units.js:7`). Случайността е mulberry32 от семето на света (`src/core/sim/rng.js:6-13`).
- **Закъснение на входа D = 3 хода** (150 ms) (`src/adapters/net-relay/lockstep-consts.js:3`; `server/config/relay-limits.cjs:122`). Натискането се записва за ход `execTick + 3` (`lockstep.js:70`).
- Всяко изпращане носи и последните 8 хода (`TAIL=8`), за да се покрият загуби (`lockstep.js:31-39`).
- Нищо не се измисля: на липсващ вход (NACK, `N`) се отговаря само от записа на източника (`lockstep-stream.js:35-41`).
- Отпечатък `H` на всеки 5 хода (`T%5==4`); разлика = `desync` и стаята спира (`relay-pump.js:18-31`).

## Чакане
| Състояние | Кога | Какво става |
|---|---|---|
| `wait` | чака под 300 ms | нищо |
| `stall` | над 300 ms | обща пауза, пращане на NACK `N` (най-много веднъж на 250 ms) |
| `lost` | над 10 s (или над `HOLD_MS` 60 s при обявена пауза) | страницата се опитва да се върне (`comeBack`) |
Код: `src/adapters/net-relay/lockstep-step.js:10-44`.

## Изрязване на изоставащ
Релейът проверява на всеки 10 ms; място, което държи всички назад над `LAG_CUT` (1 s), се изрязва с `{t:"cut"}` и има `AWAY_MS` (= `RESUME_MS`, 15 s) да се върне (`server/rooms/seats.cjs:138-155,203-244`).

## Влизане в стая
```mermaid
sequenceDiagram
  participant P as Страница
  participant R as Relay
  P->>R: WS /room, ident id key tab
  R-->>P: ident k ok
  P->>R: join или create: room, rules, plugins, worldOpts, nick, via
  Note over R: JoinFlow, 24 стъпки
  alt стаята е пълна
    R-->>P: full
  else отказ
    R-->>P: refused key
  else нова или чакаща стая
    R-->>P: welcome seat N seed
    R-->>P: I от другите места
  else стаята върви
    R-->>P: C пакет: snap, tail, hs, cmds
    Note over P: replayBundle до хода C
  end
  loop всеки ход
    P->>R: I tick codes
    R-->>P: I от другите
  end
```
Код: `server/join/join-flow.cjs:54-64`, `server/join/steps.cjs:20-53`, `server/rooms/lockstep.cjs:72-130`, `net-catchup.js:52-419`, `src/adapters/net-relay/catchup-replay.js:13-40`.

### 24-те стъпки на влизане (`server/join/steps.cjs:20-53`)
inRoom, entry, revive, via, cool, fee, ownedCreate, squareEntry, private, proto, rules, map, worldOpts, conquestId, mazeCode, deadRoom, roomRules, codeTaken, moveRecord, ended, newRoom, sleeping, running, seat.

Стъпката `rules` сравнява отпечатъка на правилата на страницата с този на релея; разлика → `refused.rules` (`server/join/steps-envelope.cjs:80-98`).

## Наваксване (catch-up)
Пакетът `C` съдържа снимка в ход `T0`, записаните ходове `[T0..C)` и отпечатъци `hs` за сверка (`net-catchup.js:401-418`).
1. Релейът проверява, че архивът е пълен (`net-catchup.js:118-180`).
2. Изчислява фронта `C` и `T0 = max(baseAt, C − 2000)` (`net-catchup.js:182-201`).
3. Пуска ядрото „на сляпо“ до `T0`, за да направи снимката (`net-catchup.js:261-329`).
4. Страницата пуска `replayBundle`: проверява картата, възстановява снимката, превърта до `C` и сверява `hs` (`src/adapters/net-relay/catchup-replay.js:13-40`).

## Връщане (rejoin / resume)
```mermaid
sequenceDiagram
  participant P as Страница
  participant R as Relay
  Note over P: сокетът падна или беше cut
  P->>R: resume room seat id rules
  alt мястото е в пауза
    R-->>P: C пакет на мястото
  else мястото е away
    R-->>P: C пакет + BACK в бъдещ ход
  else заето
    R-->>P: refused seatTaken
  else няма рунд
    R-->>P: refused noRound
  end
  Note over P: опит отново след 0.6, 1, 2, 5 s
```
- Единственият път обратно е `R.comeBack()` (`src/adapters/net-relay/relay-back.js:1-25`); забавяне `min(0.6·2^n, 5)` s (`config.json:33` `backFirst`, `backMax`).
- Таблица на отговорите: `RESUME_BY_STATE` (`server/rooms/lockstep.cjs:278-295`).
- Ходът на връщане: `max(ceil(оценка)+MARGIN, maxT+25)` (`server/rooms/room-timeline.cjs:21-33`).
- Затворен сокет без изрязване получава пауза `RESUME_MS` = 15 s (`server/rooms/resume-window.cjs:30-130`).

## Команди и резултати
- Команда: `{t:"X", tick, c}`; другите я получават като `{t:"X", tick, seat, c}`. До 4 на място на ход, до 40 хода напред, до 1024 байта (`relay-limits.cjs:18-24`).
- Резултат: `{t:"O", tick, r, h}`. Релейът го приема само ако всички живи места пратят същото (`server/rooms/outcomes.cjs:137-188`).
- Снимка на стюарда: на всеки 600 хода, при резултат или при нужда (`src/app/loop-net.js`, `loop-rules.js` `SNAP_TICKS`); до 65536 байта.

## Лобито
Отделен сокет праща `{t:"home", id}` и остава отворен, за да стигат тревоги, загуби и известия до раздел в лобито (`src/adapters/net-relay/relay-presence.js:1-25`; `src/app/signals.js:59-72`).

## Втори сокет за команди от разстояние
Собственикът може да командва призраците в още един свой лабиринт, без да напуска играта, в която е. Тогава разделът отваря втори, „страничен“ сокет към избрания лабиринт: влиза като наблюдател (`watch: true`, режим `conquest`) и праща командите като командир. Затварянето праща `{t:"leave"}` и сокетът се затваря (`src/app/command/side-command.js:1-97`, отварянето е на ред 47). Кой лабиринт се гледа решава `src/app/command/command-target.js`.

---
← [Поток на данни](dev-data-flow.md) · Следваща: [Машини на състоянията →](dev-state-machines.md)
