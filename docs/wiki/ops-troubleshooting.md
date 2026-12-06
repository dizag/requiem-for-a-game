# Отстраняване на проблеми

← [Стил на кода и правила](ops-style.md) · Следваща: [Начало →](Home.md)

Релето отказва с ключ `refused.<име>`. Страницата го превежда с `t()`. Пълен списък ключове, намерени в `server/`: admin, archive, badSeat, codeTaken, cool, ended, fee, feeOwner, feeValue, noId, noMap, noRound, private, proto, rules, seatGone, seatTaken, shopFunds, shopItem, shopMax, tempoOwner, tempoValue, tempoWait, via, worldOpts.

Стъпките на влизане в стая и отказът на всяка са описани в `server/join/steps.cjs:20-40`.

## Чести проблеми

| Симптом | Причина | Какво да направиш | Къде |
|---|---|---|---|
| `refused.rules` при влизане | хешът на правилата на страницата и на релето се различава. Обикновено е сменено число в `config.json` или плъгин, а едната страна е стара | презареди страницата (без кеш); рестартирай релето след промяна на config | `server/join/steps-envelope.cjs:78-90`, `server/join/steps.cjs:38-39` |
| `refused.proto` | различна версия на протокола | обнови страницата | `server/join/steps-envelope.cjs:67-70` |
| `net.diffMap` или `net.diffRules` след като релето вече е дало място | страницата сама вижда, че стаята е с друга карта или с друг режим. Тогава страницата умира, праща `{t:"leave"}` и затваря връзката. Така мястото се връща и лабиринтът може да заспи | отвори същата връзка (един адрес = един свят) | `src/adapters/net-relay/relay-state.js:152-165`, `src/adapters/net-relay/relay-bundles.js:22-26` |
| `refused.noMap` | релето няма файл за тази карта | провери `mazes/` и `src/config/maps.json` | `server/join/steps-envelope.cjs:101-109` |
| `refused.archive` | спяща стая не може да се събуди: архивът има дупка или е къс | стаята е загубена; влез наново | `server/rooms/room-wake.cjs:98`, `:140`, `:165` |
| `refused.cool` | атакуващ, който още изчаква | изчакай (`args.ms`) | `server/join/steps-entry.cjs:105` |
| играта спира с `desync` | хешовете на клиентите се разминават; стаята умира | търси недетерминистичен код (`Math.random`, време, ред на обхождане) в ядрото или плъгин | `server/rooms/outcomes.cjs:145` |
| релето не тръгва: „файлът с данни не се чете“ или `store: unreachable` | `PAC_DATA` е развален, с друга версия, или Firestore не отговаря. Релето излиза с код 1 и не пипа данните | оправи или върни файла от архив; провери ключа на Firebase | `net-server.js:297-303`, `server/store/store-data.cjs:61` |
| в лога: предупреждение за бюджета на Firestore | дневните записи стигат прага | гостите спират на 15000; акаунтите имат още 5000 до 20000 | `server/store/write-budget.cjs:4-26`, `src/config/relay-numbers.cjs:29-31` |
| `POST /ident` връща 429 | повече от 30 заявки в минута от един адрес | изчакай | `server/http/routes.cjs:106-113`, `deploy/limits.env` |
| `/debug` връща 401 | нужна е админ паролата (Basic auth) | дай паролата или `PAC_DEBUG_OPEN=1` само локално | `server/http/routes.cjs:81`, `:186-205` |
| админ входът е заключен | грешни пароли: 5 на адрес, после чакане 2 s, удвоено до 1 h; 30 грешни за минута от всички заключват за 5 min | изчакай; провери файла `admin_pass` | `src/config/relay-numbers.cjs:32-37`, `server/admin/admin-guard.cjs:11` |
| табът казва „отворено другаде“ | същият акаунт е отворен в по-нов таб (код 4001) | ползвай един таб | `server/identity/account-sessions.cjs:3-34` |
| гостите губят id след рестарт | няма `PAC_ID_KEY` и ключът е случаен | задай `PAC_ID_KEY` или ползвай `deploy/dev-up.sh` | `net-server.js:292` |

## README е остарял

`README.md:57-61` казва `PAC_PORT=8776 node net-server.js` и `http://localhost:8776`. Портът по подразбиране е 8766 (`net-server.js:291`). Описанието в `package.json` сочи `sh deploy/dev-up.sh` и порт 8787. На машината на собственика 8766 и 8776 често са заети от негови релета. Ползвай свободен порт.

## Къде да гледаш

- `/debug` на релето (локално): вътрешно състояние на стаите (`server/http/routes.cjs:186-205`).
- Админ страницата `admin.html`: стаи, имена, числа само за четене (виж [Админ страница](design-admin.md)).
- Логът на кадрите в клиента: `net.status().wire` (`src/ports/net.js:113`).

← [Стил на кода и правила](ops-style.md) · Следваща: [Начало →](Home.md)
