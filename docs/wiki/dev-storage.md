# Съхранение

← [Модел на данните](dev-data-model.md) · Следваща: [Самоличност и вход →](dev-identity.md)

Релето пише и чете само през един порт. Днес има три адаптера: памет, JSON файл и Firestore. Така по-късно базата може да се смени, без да се пипа играта.

## Как се избира адаптерът

```mermaid
flowchart TD
    A["openStore()"] --> B{"има db (Firestore)?"}
    B -- да --> F["firestoreStore"]
    B -- не --> C{"има PAC_DATA?"}
    C -- да --> J["fileStore (JSON файл)"]
    C -- не --> M["memoryStore (губи се при спиране)"]
```

Къде: `relay-store.cjs:145-158`.

## Методи на порта

Портът е `makeStore` в `server/store/store-port.cjs:116`.

| Метод | Какво прави | Ред |
|---|---|---|
| `loadAll` | чете квадрати, записи и играчи | `:129` |
| `putSquare` / `putRecord` / `dropRecord` | пише или трие квадрат и запис | `:137` / `:142` / `:147` |
| `getKnown` / `putKnown` | видените клетки на играча | `:152` / `:153` |
| `getWallet` | портфейл | `:158` |
| `addPoints` | добавя точки | `:161` |
| `getLedger` | история на точките | `:167` |
| `loadProfiles` / `getProfile` | профили | `:168` / `:169` |
| `loadKits` / `loadHues` / `loadMissions` | раници, цветове, мисии | `:172-174` |
| `putProfile` | пише профил | `:175` |
| `commit(ops)` | пише няколко неща наведнъж | `:182` |
| `exportPage` | страница за износ (за админа) | `:191` |
| `flush` / `close` | записва и затваря | `:197` / `:198` |

Видове операции в `commit`: square, record, dropRecord, known, points, dropPlayer, wallet, profile, kit, hue, mission, dropMission. Проверката им е `checkOp` в `server/store/store-data.cjs:103` (таблицата `OP_CHECKS`, `:85-101`).

## Firestore: къде какво стои

| Колекция | Документ | Съдържание | Къде |
|---|---|---|---|
| `squares` | `{x},{y}` | квадрат | `server/store/firestore-layout.cjs:3`, `:28` |
| `records` | код | запис на лабиринт | `firestore-layout.cjs:3`, `:29` |
| `players` | id на играча | known, wallet, profile, kit, hue | `firestore-layout.cjs:4`, `:30` |
| `missions` | id | мисия | `firestore-layout.cjs:7`, `:31` |

`loadAll` чете само `squares`, `records` и `players`. Мисиите се четат отделно (`firestore-layout.cjs:21-23`).

Правилата на Firestore забраняват всеки достъп от клиента. Пише само релето със служебен акаунт (`firestore.rules` в корена).

## Бюджет за записи

Безплатният план на Firestore има таван на записите на ден. Релето брои записите.

| Число | Стойност | Къде |
|---|---|---|
| `FS_DAILY_WRITES` | 20000 на ден (UTC) | `src/config/relay-numbers.cjs:29` |
| `FS_ACCOUNT_RESERVE_PCT` | 25 %, само за акаунти | `src/config/relay-numbers.cjs:31` |
| Таван за гости | 20000 − 25 % = 15000 | `server/store/write-budget.cjs:23` |

## Файл (PAC_DATA)

Файловият адаптер пише на всеки `WORLD_FLUSH_MS` (2 s по подразбиране, `relay-store.cjs:150`). Ако файлът е развален или с друга версия, релето спира (виж [Отстраняване на проблеми](ops-troubleshooting.md)).

← [Модел на данните](dev-data-model.md) · Следваща: [Самоличност и вход →](dev-identity.md)
