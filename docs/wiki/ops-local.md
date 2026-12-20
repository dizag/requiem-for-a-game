# Пускане локално

← [Формати на конфигурацията](api-config-formats.md) · Следваща: [Тестове →](ops-tests.md)

Важно за този проект: на машината на собственика често вече работят релета (портове 8766 и 8776). Не ги спирай и не пускай второ реле на същия порт. Избери свободен порт с `PAC_PORT`.

## Най-простият начин (само Node)

Нужно: Node (контейнерът ползва `node:24-slim`, `deploy/Dockerfile.relay`) и зависимостите от `package.json` (`ws`, `firebase-admin`; `package.json:13-16`). В тази папка `node_modules` е връзка към старата папка (`.gitignore:14-15`).

```
PAC_PORT=8799 PAC_DATA=/tmp/pac-world.json node net-server.js
```

После отвори `http://localhost:8799/`.

- Без `PAC_PORT` портът е 8766 (`net-server.js:291`).
- Без `PAC_DATA` светът е само в паметта и се губи при спиране (`relay-store.cjs:145-158`).
- Без `PAC_ID_KEY` ключът е случаен при всяко пускане. Тогава id-тата на гостите се губят при рестарт (`net-server.js:292`).
- `?lang=bg` в адреса дава български текстове (`src/app/main.js:56-58`).

## С Firebase емулатори (Docker)

```
sh deploy/dev-up.sh
```

Първия път прави `deploy/dev.env` с ключа за id. После пуска `deploy/compose.dev.yml`: емулатори (Auth 9099, Firestore 8180 на тази машина) и реле на 8787 с проект `demo-pacman`. Отвори `http://127.0.0.1:8787` (`docs/server.md:253-303`).

Проверка на целия вход:

```
node tools/dev-smoke.cjs --url ws://127.0.0.1:8787/room
```

Отпечатва `ok` (`docs/server.md:285-290`).

Спиране: `docker compose -f deploy/compose.dev.yml down`. С `down -v` се трият и акаунтите, и светът.

## Променливи на средата

Всички се четат в `net-server.js`, освен където е казано друго.

| Променлива | По подразбиране | Значение | Ред |
|---|---|---|---|
| `PAC_PORT` | 8766 | порт | `net-server.js:291` |
| `PAC_DATA` | няма (памет) | JSON файл за света | `net-server.js:107` |
| `PAC_WORLD_FLUSH_MS` | 2000 | колко често се пише файлът | `net-server.js:108` |
| `PAC_N` | 16 | най-много места в стая | `net-server.js:99` |
| `PAC_ATTACK_COOL` | 0 | изчакване между атаки | `net-server.js:81` |
| `PAC_XC_HOLD` | 60 s | колко релето пази команда на собственика | `net-server.js:88` |
| `PAC_TRANSIT_FEE` | 100 | такса за транзит по подразбиране | `net-server.js:91` |
| `PAC_LOG` | 400 | дължина на лога | `net-server.js:95` |
| `PAC_ARCH`, `PAC_ARCH_BYTES` | 100, 4 MB | архив на стаите | `net-server.js:97-98` |
| `PAC_RESUME_MS` | 15 s | прозорец за връщане на място | `net-server.js:101` |
| `PAC_VACATE_MS` | 0 | освобождаване на място | `net-server.js:104` |
| `PAC_LAG_CUT` | 1 s | лаг, след който мястото се реже | `net-server.js:111` |
| `PAC_PAUSE_HOLD` | 10 s | най-дълга пауза | `net-server.js:114` |
| `PAC_AWAY_MS` | = RESUME_MS | отсъствие | `net-server.js:115` |
| `PAC_ADMIN_PASS`, `PAC_ADMIN_PASS_FILE` | празно | админ парола | `net-server.js:117` |
| `PAC_ID_KEY`, `PAC_ID_KEY_FILE` | случаен | ключ за билетите | `server/config/secrets.cjs:13-22` |
| `PAC_RAW_IDS` | вкл. без Firebase | приема id без билет | `net-server.js:121`, `server/config/secrets.cjs:28-31` |
| `PAC_FIREBASE_PROJECT`, `PAC_FIREBASE_CREDENTIALS`, `PAC_FIREBASE_WEB` | няма | Firebase проект, служебен ключ, публична конфигурация | `net-server.js:120-126` |
| `PAC_LOBBY` | 0 | лоби | `net-server.js:127` |
| `PAC_LINK_MS` | 700 | очакван път до релето | `net-server.js:129` |
| `PAC_MARGIN` | `ceil(2·LINK_MS/50)+1` | резерв в тикове | `net-server.js:131-133` |
| `PAC_STALE_MS` | 3000 | кога връзката е „стара“ | `net-server.js:134` |
| `PAC_DEBUG_OPEN` | само ако е точно `1` | `/debug` без парола | `net-server.js:138` |
| `PAC_ENDED_MS` | 60000 | колко живее свършила стая | `net-server.js:153` |
| `PAC_HOT` | вкл. | дали нова стая е „гореща“: свободните места са дупки, в които се влиза по всяко време. `0` = изкл. Обсаден или отворен лабиринт е винаги горещ (`server/join/steps-new-room.cjs:34-36`) | `net-server.js:244-245` |
| `PAC_TRUST_PROXY` | — | `1` зад nginx: адресът от заглавката | `net-server.js:264` |
| `PAC_HOME_PAGE` | — | коя страница е `/` | `net-server.js:265` |
| `PAC_TEST_PLUGINS` | — | тестови плъгини | `server/config/plugins.cjs:28` |

Внимание: промяна на число в `src/config/config.json` сменя хеша на правилата. Стари страници тогава получават отказ `refused.rules` (виж [Отстраняване на проблеми](ops-troubleshooting.md)).

← [Формати на конфигурацията](api-config-formats.md) · Следваща: [Тестове →](ops-tests.md)
