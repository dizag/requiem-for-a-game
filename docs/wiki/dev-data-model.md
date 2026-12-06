# Модел на данните

← [Машини на състоянията](dev-state-machines.md) · Следваща: [Съхранение →](dev-storage.md)

Това са нещата, които релето пази между игрите: квадрати на картата, записи на лабиринти, портфейли, раници (kit), профили и мисии. Всички се пишат през порта за съхранение (виж [Съхранение](dev-storage.md)).

## Връзки (ER)

```mermaid
erDiagram
    PLAYER ||--o| WALLET : has
    PLAYER ||--o| PROFILE : has
    PLAYER ||--o| KIT : has
    PLAYER ||--o{ KNOWN_CELL : knows
    PLAYER ||--o{ SQUARE : owns
    SQUARE ||--o| MAZE_RECORD : "code"
    PLAYER ||--o{ MISSION : carries
    MISSION }o--|| SQUARE : "dest"
```

## Класове

```mermaid
classDiagram
    class Square {
        int x
        int y
        string code
        string form
        string owner
        int seed
        int gen
        int idx
        number placed
        int fee
        number tempo
    }
    class MazeRecord {
        string code
        string cid
        int ownerSeat
        int seed
        number ownedAt
        int ownedHash
        object snap
        string rules
        array plugins
        object baseOpts
        array ghosts
        string map
        string label
        int x
        int y
    }
    class Wallet {
        int points
        array ledger
    }
    class Kit {
        array pack
        int hp
        int rescue
    }
    class Profile {
        number lastSeen
        object stats
        array history
        array achievements
    }
    class Mission {
        string id
        string from
        string dest
        int dist
        int reward
        number until
        string where
        string code
        int cell
        string hint
        string cid
        int seat
        number handUntil
    }
    Square --> MazeRecord : code
```

## Полета и правила

| Обект | Важно | Къде |
|---|---|---|
| Square | Кодът е `"MAZE-" + hex8(fnv1a("sq:x,y#gen"))`, 8 главни шестнайсетични цифри | `relay-world.cjs:8`, `relay-world.cjs:24` |
| MazeRecord | Най-много `HOME_MAX` = 1024 записа. Записът на квадрат не се изтрива | `src/config/relay-numbers.cjs:8`, `server/world/maze-records.cjs:15` |
| MazeRecord (стар код) | `"MAZE-" + fnv1a(cid)` е старият код на „MY MAZE“ | `server/world/maze-records.cjs:100-106` |
| Profile.stats | Ключове: games, wins, deaths, conquests, defended, transitsPaid, transitsEarned | `server/store/store-data.cjs` (`STATS`, изнесен на ред 109) |
| Mission.where | `floor`, `carried`, `hand`, `drop`, `lost` | `server/mission/mission-book.cjs` |
| Версия на данните | `VERSION = 1`. Файл с друга версия се отказва | `server/store/store-data.cjs:19`, `:61` |
| Празни данни | `{v, squares, records, known, wallets, ...}` | `server/store/store-data.cjs:54` |

Неясно:
- Типовете в класовата диаграма (int, number, string) са по смисъл. Кодът е JavaScript без схема. Проверките са в `DATA_CHECKS` (`store-data.cjs:109`).
- Точният ред за полето `where` на мисията не съм записал. Търси `where` в `server/mission/mission-book.cjs`.

← [Машини на състоянията](dev-state-machines.md) · Следваща: [Съхранение →](dev-storage.md)
