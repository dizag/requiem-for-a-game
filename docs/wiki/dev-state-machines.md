# Машини на състоянията

← [Мрежа и lockstep](dev-network.md) · Следваща: [Модел на данните →](dev-data-model.md)

Тук са състоянията на стаята, на мястото (seat), на изхода от играта, на героя, на духа и на света. Диаграмите са опростени. Точните преходи са в посочените редове.

## 1. Стая (relay)

Стаята живее в релето. Тя започва в чакане, тръгва при `start`, може да заспи, когато е празна, и свършва при победа, при desync или когато я изтрием.

```mermaid
stateDiagram-v2
    [*] --> Waiting: create
    Waiting --> Running: start
    Running --> Sleeping: no live seats and canSleep
    Sleeping --> Running: wake on join
    Running --> Ended: outcome done
    Running --> Ended: desync kill
    Ended --> [*]: wipe after ENDED_MS
```

| Преход | Къде |
|---|---|
| start (doStart) | `server/rooms/lockstep.cjs:72-130` |
| canSleep | `server/rooms/room-sleep.cjs:90-94` |
| wipe | `server/rooms/room-sleep.cjs:125` |
| kill (desync и други) | `server/rooms/room-sleep.cjs:48-83` (`killRoom`) |
| стая на собственик от запис (buildOwnedRoom) | `server/rooms/room-sleep.cjs:162-203` |
| събуждане | `server/rooms/room-wake.cjs:64-129` |
| ENDED_MS (60000 по подразбиране) | `net-server.js` (таблицата в [Пускане локално](ops-local.md#променливи-на-средата)) |

## 2. Място (seat)

Мястото е „столът“ на играча в стаята. Ако връзката падне, мястото не се губи веднага. Има прозорец, в който играчът може да се върне (resume).

```mermaid
stateDiagram-v2
    [*] --> Free
    Free --> Play: join
    Play --> Paused: pause
    Paused --> Play: unpause
    Play --> Pending_cut: lag over LAG_CUT
    Pending_cut --> Away: cut
    Play --> Away: socket closed
    Away --> Play: resume in time
    Away --> Taker: another socket takes the seat
    Taker --> Handover: BACK tick known
    Handover --> Play
    Away --> Out: RESUME_MS over
    Out --> Free: vacate
```

| Част | Къде |
|---|---|
| Заявки за състоянието на мястото | `server/rooms/seat-queries.cjs:19-30` |
| Прозорец за връщане | `server/rooms/resume-window.cjs:30-130` |
| Места: заемане, освобождаване, cut | `server/rooms/seats.cjs:64-244` |
| Таблица RESUME_BY_STATE | `server/rooms/lockstep.cjs:278-295` |
| Предаване на мястото | `server/rooms/seat-handover.cjs` |

Неясно: имената `Pending_cut`, `Taker` и `Handover` са мои обобщения. В кода са флагове и проверки, не едно поле „state“. Гледах `seat-queries.cjs` и `seats.cjs`.

## 3. Изход от играта (outcome)

Всеки клиент изпраща `O` (какво е видял). Релето брои гласовете и обявява резултат само при съгласие.

```mermaid
stateDiagram-v2
    [*] --> Open
    Open --> Dissent: votes differ
    Dissent --> Open: votes agree again
    Open --> Done: all live seats agree
    Done --> WinGrey: grey maze taken
    Done --> WinOwned: owned maze taken
```

Къде: `server/rooms/outcomes.cjs:137-188`.

## 4. Свят (клиентска симулация)

Светът има поле `state`. Стойностите са `ready`, `play`, `win`, `over`, `cool` и `owned`.

```mermaid
stateDiagram-v2
    [*] --> ready: createWorld
    ready --> play: start
    play --> win: goal reached
    play --> over: no lives
    play --> cool: conquest attempt lost
    cool --> ready: cool down over and reset
    win --> owned: own command
    play --> owned: own command
    over --> [*]
```

| Част | Къде |
|---|---|
| `w.start` (само от `ready`) | `src/core/sim.js:231-235` |
| Методи на жизнения цикъл | `src/core/machine/lifecycle.js:68-162` |
| Таблица на жизнения цикъл (данни) | `src/config/layers/lifecycle.json:1-14` |
| `world.enterOwned` = командата own | `src/config/layers/lifecycle.json:2-4` |

Неясно: точният ред `cool → ready` минава през `resetAttempt`. Не потвърдих дали има състояние между тях. Гледах `lifecycle.json` и `lifecycle.js`.

## 5. Герой

Героят е жив или мъртъв. Докато е жив, той върви или стои. Решенията за завой са в таблицата `lifecycle.json`.

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Moving: resume
    Moving --> Moving: turning at centre
    Moving --> Idle: walled at centre
    Moving --> Dead: hero.die
    Moving --> Moving: hero.spare (rescue)
    Dead --> Idle: reset of the attempt
```

| Ред в таблицата | Значение | Къде |
|---|---|---|
| `turning` | в центъра на клетката, желаната посока е свободна, обръща | `lifecycle.json:5` |
| `walled` | пред него е стена, спира | `lifecycle.json:6` |
| `resumeTurn/Head/Ahead` | тръгва отново | `lifecycle.json:7-9` |
| `hero.die` по подразбиране | `setAlive false`, `setMoving false`, `deadTo` | `lifecycle.json:3` |
| `hero.spare` | плъгин може да спаси героя (мисия: rescue) | `lifecycle.json:2` (коментарът) |

## 6. Дух

Състоянията на духа не са поле. Те се изчисляват от условия (predicates) в `src/config/layers/states.json`. Примери: `resting`, `reviving`, `panicOn`, `coolOver`, `nestOpen` (`states.json:36-44`). Кодът, който ги смята: `src/core/machine/states.js:56-70`.

```mermaid
stateDiagram-v2
    [*] --> Nest
    Nest --> Roam: nest open
    Roam --> Panic: hero powered and not conquest
    Panic --> Roam: power over
    Panic --> Eyes: eaten
    Eyes --> Resting: back in nest
    Resting --> Roam: rest over
    Roam --> Obey: owner orders and all flags are the owner's
    Obey --> Roam: a flag lost
```

- В завоевание духовете никога не се ядат. Ударът убива героя и пуска cool-down, дори при сила (`src/config/layers/interaction.json:21-24`).
- Духовете слушат собственика само докато всички флагове са негови (`src/core/machine/util.js:53-55`).

Неясно: `Obey` е мое име за режима „заповед“. В кода това е проверката `ghostsObey` плюс плъгина `ghostOrders`.

← [Мрежа и lockstep](dev-network.md) · Следваща: [Модел на данните →](dev-data-model.md)
