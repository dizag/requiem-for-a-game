# Формати на конфигурацията

← [Модули и функции](api-modules.md) · Следваща: [Пускане локално →](ops-local.md)

Всички правила и числа на играта са данни. Почти всеки JSON файл има ключ `"//"` с обяснение. Той е за хора и кодът го пропуска.

## Таблица на файловете

| Файл | Какво съдържа | Влиза ли в хеша на правилата |
|---|---|---|
| `src/config/config.json` | числата на играта по групи: base, hero, ghosts, energizers, spawn, bombs, score, conquest, siege, relay, world, wallet, transit, mission, shop, worldMap, keys, tempo, commands | да (без `keys`) |
| `src/config/numbers-table.js` | един ред на число: `N(at, conv, min, max, unit, note)` | да (чрез DEFAULTS) |
| `src/config/numbers.js` | чете config.json и общите части на artifacts.json, проверява и преобразува; прескача групата `keys` (`numbers.js:115`) | — |
| `src/config/keys.js` | чете групата `keys` от config.json: `KEYS.alertJump` (по подразбиране `f`) и `resolveAlertKey` | не |
| `src/config/artifacts.json` | артефакти: spawn, hero, bomb, view, types | общите части да (`numbers.js:30-34`) |
| `src/config/maps.json` | легенда на картите, псевдоними, предмети | да (част от картата) |
| `src/config/cells.json` | видове клетки, терени, списъци, стартове | да |
| `src/config/world.json` | картата на света: страни, противоположни страни, форми и портали | неясно |
| `src/config/layers/*.json` | машината на правилата: движение, взаимодействия, жизнен цикъл, състояния, таймери, видимост и др. | да |
| `src/plugins/*/tables.json` | редовете на плъгина за машината | да |
| `src/config/relay-numbers.cjs` | числата на релето (HOME_MAX, бюджет на Firestore и др.) | не |
| `src/config/per-map.js` | число, различно за всяка карта | `tempo.js`, `wallet-rate.js` |
| `src/config/wallet-rate.js` | колко от точките на карта влизат в портфейла | сървърът и страницата |
| `src/config/tempo.js` | помощни функции за темпото | неясно |
| `mazes/*.txt` | самите лабиринти като текст | да (чрез картата) |
| `deploy/limits.env` | лимити на nginx, сертификати, архив | не |

## config.json и numbers-table.js

Ред от таблицата (`src/config/numbers-table.js:10-17`):

```js
HERO_PACE: N("hero.speed.base", "plain", 200, 2000, "ms",
             "Hero pace at the start: milliseconds per cell (smaller = faster)."),
```

- `at` е пътят в config.json.
- `conv` казва как се преобразува (например `cellPct`, `plain`).
- `min` и `max` са граници във вътрешни единици. Число извън тях е грешка при зареждане.
- `note` е текстът за админ страницата.

Ключовете на config.json: `base`, `hero`, `ghosts`, `energizers`, `spawn`, `bombs`, `score`, `conquest`, `siege`, `relay`, `world`, `wallet`, `transit`, `mission`, `shop`, `worldMap`, `keys`, `tempo`, `commands`. Групата `keys` държи имена на клавиши, не числа, и няма редове в numbers-table.js (`src/config/config.json:41`, `src/config/keys.js:1-11`). Подробно: [Числа](design-numbers.md).

## maps.json и cells.json

- `maps.json` има ключове `default`, `aliases`, `legend`, `pickups`, `pickupSets`, `names`. Всеки символ в картата е вид от `legend`. Непознат символ е грешка при зареждане (`src/config/maps.json:2`).
- `cells.json` има ключове `terrain`, `lists`, `starts`, `marks`, `kinds`, `enterOrder` (`src/config/cells.json:2`).
- Формат на лабиринта: [Формат на лабиринта](design-maze-format.md).

## world.json

Ключове: `sides`, `opposite`, `pick`, `newForms`, `forms` (`src/config/world.json:2`). `forms` са лабиринтите, които квадрат може да има, с порталните клетки по страни. Тестът `test-b0/portal-maps.test.mjs` проверява, че клетките съвпадат с `@` в картата.

## artifacts.json

```json
{
  "spawn": { "every": 45, "onMap": 3 },
  "hero":  { "hp": 5, "hpMax": 10 },
  "bomb":  { "damage": 2, "killsHero": true },
  "types": { "bombs": { "effect": "bombs", "count": 3, "max": 10, "price": 50 } }
}
```

Извадка от `src/config/artifacts.json:1-10`, съкратена.

## Слоеве и tables.json

Слой е JSON с ключове по състояние. Под всяко състояние: обект (`hero`, `world`, `seat`, `ghost`), събитие и списък извиквания `[метод, аргументи...]`.

```json
"walled": { "hero": { "atCenter": [["stopAtWall"]] } }
```

Извадка от `src/config/layers/lifecycle.json:6`.

`tables.json` на плъгин има същите части, плюс `states` (условия). Пример: `src/plugins/siege/tables.json:2-9` дефинира `siegeClock`, `siegeIn`, `siegeOut` и други.

## relay-numbers.cjs

Обикновен CommonJS обект. Не влиза в хеша на правилата, затова промяна тук не чупи стари клиенти (`src/config/relay-numbers.cjs:1-3`). Примери: `OPEN_MAZE_GHOSTS 4`, `HOME_MAX 1024`, `ACCOUNT_TICKET_MS`, `CLOSE_ELSEWHERE 4001`, `FS_DAILY_WRITES 20000`, `FS_ACCOUNT_RESERVE_PCT 25`.

## limits.env

`deploy/limits.env:1-30`: `RATE_HTTP=10r/s`, `BURST_HTTP=40`, `RATE_IDENT=30r/m`, `BURST_IDENT=10`, `ZONE_MEM`, `HSTS_AGE`, `WS_TIMEOUT=3600s`, `SSL_CACHE`, `RESOLVER_VALID`, `RENEW_EVERY=12h`, `CERT_RETRY`, `CERT_CHECK`, `DUMMY_DAYS`, `BACKUP_KEEP=14`, `BACKUP_HOUR=3`. Няма тайни.

## Файлове с тайни (не са в git)

- `deploy/.env` и `deploy/secrets/` за продукция (`.gitignore:18-19`). Образецът е `deploy/.env.example`: копира се в `deploy/.env` (`docs/server.md:100-121`). Полета: `PAC_DOMAIN`, `PAC_EMAIL`, `PAC_FIREBASE_PROJECT`, `PAC_FIREBASE_WEB`.
- `deploy/dev.env` за разработка. Прави го `deploy/dev-up.sh` и съдържа ключа за id на гостите (`.gitignore:20-21`). Не е в git.
- Всички `PAC_*` променливи на релето: [Пускане локално](ops-local.md#променливи-на-средата).

← [Модули и функции](api-modules.md) · Следваща: [Пускане локално →](ops-local.md)
