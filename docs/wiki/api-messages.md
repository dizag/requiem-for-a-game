# Мрежови съобщения (WebSocket)

← [Плъгини](dev-plugins.md) · Следваща: [HTTP адреси →](api-http.md)

Всички съобщения са JSON обекти с поле `t` (тип). Връзката е `ws://<хост>/room`. Посоки: К→Р е клиент към реле, Р→К е реле към клиент.

Как релето разпределя: първо вход на админ, после `ident`, после `home`, после пазач за стари кадри, после таблицата (`server/protocol/message-router.cjs:5-12`, `server/compose/message-table.cjs:12-57`). Клиентът изпраща през `src/adapters/net-relay/relay-api.js` и чете в `src/adapters/net-relay/relay-inbox.js`.

Правило: релето не праща текст за играча. Праща ключ и аргументи, а страницата превежда с `t(key, args)` (`server/protocol/wire.cjs:9-10`).

## Самоличност и акаунт

| t | Посока | Полета | Пример | Къде |
|---|---|---|---|---|
| ident | К→Р | id, key, tab | `{"t":"ident","id":"g-...","key":"0.abc","tab":"t1"}` | `server/protocol/message-router.cjs:11-12` |
| ident | Р→К | k: ok, new, expired, bad, later, elsewhere; id, key | `{"t":"ident","k":"new","id":"g-...","key":"0.abc"}` | `server/identity/identity-gate.cjs:32-61`, `account-sessions.cjs:16` |
| auth | К→Р | token, tab | `{"t":"auth","token":"<firebase>","tab":"t1"}` | `server/compose/message-table.cjs:40` |
| auth | Р→К | k: ok, off, busy, bad, unverified, out; id, key | `{"t":"auth","k":"ok","id":"uid","key":"..."}` | `server/identity/account-desk.cjs:42-94` |
| logout | К→Р | — | `{"t":"logout"}` | `message-table.cjs:41` |
| profile | К↔Р | отговор: профилът или null за гост | `{"t":"profile"}` | `message-table.cjs:38`, `server/profile/profile-queries.cjs:1` |

## Свят и икономика

| t | Посока | Полета | Къде |
|---|---|---|---|
| home | К↔Р | отговор: квадратът-дом на id-то (seed, owned, snap) | `message-table.cjs:14`, `server/compose/world-side.cjs:42` |
| map | К↔Р | отговор: here, squares, fog, seats. Всеки квадрат има x, y, whose, label, home, tempo. Само **моите** квадрати (`whose: "mine"`) носят още `code` (кода на лабиринта) и `attackers` (колко нападатели има в него сега; 0 за заспал лабиринт) | `message-table.cjs:33`, `server/world/map-knowledge.cjs:110-147`, `:149-156` (`mineExtra`) |
| wallet | К↔Р | points. Релето го праща само̀ при разпознаване на играча и при всяка промяна на точките му | `server/world/wallet-teller.cjs`, `server/world/world-queries.cjs` |
| beyond | К↔Р | какво има зад портал | `message-table.cjs:32`, `server/portal/portal-entry.cjs:65` |
| earned | К→Р | точки от престой | `message-table.cjs:35`, `server/transit/transits.cjs:95` |
| shop | К↔Р | състояние на магазина | `message-table.cjs:25`, `server/mission/shop.cjs:1` |
| buy | К→Р | item, n | `message-table.cjs:26` |
| fee | К→Р | code, fee (такса за транзит на моя лабиринт) | `message-table.cjs:28` |
| tempo | К→Р | code, v (плъзгач на скоростта) | `message-table.cjs:30` |

## Известия от релето

| t | Кога | Къде |
|---|---|---|
| transit | започва транзит | `server/transit/transits.cjs:49`, `:71` |
| transitOff | транзитът е спрян | `server/transit/transits.cjs:79` |
| transitEnd | транзитът свърши | `server/transit/transits.cjs:90` |
| alert | тревога към собственика: `{t:"alert", code, n}`, n е броят нападатели. Минаващите (TRANSIT) не я палят. Когато последният нападател излезе или падне, идва `n: 0` | `server/transit/transits.cjs:105-112`, `server/world/owner-alerts.cjs:15-18` |
| owned | лабиринтът е превзет от теб | `server/world/conquest.cjs:74`, `:171` |
| lost | загуби лабиринта си | `server/world/conquest.cjs:134`, `:170` |
| mission | промяна по мисия | `server/mission/mission-carry.cjs:8`, `:23` |

## Стая

| t | Посока | Полета | Къде |
|---|---|---|---|
| join | К→Р | room, map, nick, watch, resumeSeat | `message-table.cjs:43`, `server/join/join-flow.cjs` |
| create | К→Р | същото + mode, coolTicks, base, snap | `message-table.cjs:44` |
| start | К→Р | — | `message-table.cjs:47`, `server/rooms/lockstep.cjs:72-130` |
| resume | К→Р | seat | `message-table.cjs:48` |
| leave | К→Р | dead (по избор) | `message-table.cjs:49` |
| welcome | Р→К | role (номерът на мястото), seed, N, map, mode, coolTicks, worldOpts | `server/rooms/lockstep.cjs:108` |
| full | Р→К | стаята е пълна | `server/join/steps-seat.cjs:89`, `server/rooms/room-wake.cjs:70` |
| nick | Р→К | имената на местата | `server/join/steps-seat.cjs:93`, `:103` |
| seat | Р→К | промяна на място | `server/rooms/lockstep.cjs:206` |
| roomGone | Р→К | стаята е изтрита | `server/rooms/room-sleep.cjs:70` |
| refused | Р→К | key, args (отказ преди стаята) | `server/join/join-flow.cjs:46`, `server/protocol/wire.cjs:2-3` |
| C | Р→К | пакет за влизане в движение (виж долу) или `refused:true, key` | `server/join/join-flow.cjs:47`, `:66` |

Ако `welcome` или пакетът покажат друга карта или друг режим (`net.diffMap`, `net.diffRules`), страницата не само спира, но и връща мястото: праща `leave` и затваря връзката (`refuseSeat`, `src/adapters/net-relay/relay-state.js:158-165`).

Пакетът `C` има: seed, N, T0, C, mapId, mode, coolTicks, worldOpts, plugins, snap, tail, out, tl, hs, cmds. Релето добавя: seat, resumeAt, resumeKind, backPending, fresh, asleep, carry (`src/ports/net.js:49-65`).

Бележка: в `steps-seat.cjs:89` има ключ `runд` с кирилско „д“. Вероятно е грешка при писане.

## Кадри (lockstep)

| t | Посока | Полета | Значение | Къде |
|---|---|---|---|---|
| I | К→Р→К | tick, codes[] | входове за няколко тика | `server/rooms/frame-relay.cjs:84`, `:90-125` |
| F | К→Р→К | tick, code | вход за един тик | `frame-relay.cjs:86` |
| N | К→Р→К | tick | неясно (вероятно „няма вход“); минава през `onFrame` | `frame-relay.cjs:85` |
| H | К→Р | tick, h | хеш на света (всеки T%5==4) | `frame-relay.cjs:88`, `:117-118` |
| p | К→Р→К | on | пауза на играча | `frame-relay.cjs:88`, `:110-113` |
| X | К→Р→К | tick, c или ref | команда на място (виж плъгините) | `frame-relay.cjs:49-83` |
| V | Р→К | seat, from, codes | начало или събуждане; страницата вече не пише ред „мястото е свободно“ за него | `server/rooms/lockstep.cjs:118`, `room-wake.cjs:123`, `src/adapters/net-relay/relay-inbox.js:125` |
| BACK | Р→К | seat, tick | тикът на връщане на място | `server/rooms/seat-handover.cjs:118`, `:125` |
| cut | Р→К | seat | мястото е отрязано (лаг или изход) | `server/rooms/room-timeline.cjs:77`, `seats.cjs:90` |
| steward | Р→К | seat, live | кой прави снимки | `server/config/relay-limits.cjs:66`, `room-wake.cjs:146` |
| peer | Р→К | — | клиентът го пренебрегва | `src/adapters/net-relay/relay-inbox.js:122` |

## Съгласие (consensus)

| t | Посока | Полета | Къде |
|---|---|---|---|
| snap | К→Р | tick, h, data (до 64 KiB) | `src/adapters/net-relay/relay-api.js:77`, `server/compose/message-table.cjs:18` |
| snapRefused | Р→К | key | `server/rooms/snapshots.cjs:105` |
| O | К→Р | tick, r:{k}, h (изход: напр. conquered) | `relay-api.js:56`, `server/rooms/outcomes.cjs:137-188` |
| desync | Р→К | хешовете се разминават, стаята умира | `server/rooms/outcomes.cjs:145` |
| K | К→Р | tick, r, h (доклад за мисия) | `relay-api.js:65`, `message-table.cjs:23` |

## Команди на собственика

Собственикът може да даде команда на свой лабиринт отвън (XC). Релето я носи в стаята като X и отговаря с XR.

| t | Посока | Полета | Къде |
|---|---|---|---|
| XC | К→Р | code, c | `src/adapters/net-relay/relay-api.js:34-38`, `server/owner/owner-commands.cjs` |
| XR | Р→К | резултат (приета, изпусната) | `server/owner/owner-commands.cjs:101`, `server/config/relay-limits.cjs:37` |

Командите от панела за команди към лабиринт, който гледаш отстрани (вж. [Духове](design-ghosts.md#команди-от-разстояние)), минават по втората връзка на същия таб: тя е наблюдател (`join` с `watch: true`, режим conquest) и праща заповедите като командир, по същия път като при ГЛЕДАЙ (`src/app/command/side-command.js:44-56`).

Команди, които може да подпише само релето, се отказват в XC (`owner-commands.cjs:164`). Списъкът е в [Плъгини](dev-plugins.md#команди-само-за-релето). Задържане на XC: `PAC_XC_HOLD`, 60 s (`net-server.js:88`).

## Админ (отделен сокет)

| t | Посока | Полета | Къде |
|---|---|---|---|
| admin | К→Р | парола | `server/protocol/message-router.cjs:5-6` |
| adminRooms | Р→К | списък стаи | `server/admin/admin-feed.cjs:2`, `server/config/relay-limits.cjs:92` |
| names | Р→К | имена на играчите | `server/admin/admin-feed.cjs:4`, `:92` |

Неясно:
- Точните полета на отговорите `home`, `map`, `wallet`, `beyond`, `shop`. Описах ги по смисъл. Виж посочените функции.
- Въпросът `wallet` от клиента: страницата не го праща, релето съобщава точките само̀.
- Кой изпраща `peer`. Не намерих изпращач в `server/`.
- Полетата на `c` във X и XC зависят от плъгина. Виж `check` на командата.

← [Плъгини](dev-plugins.md) · Следваща: [HTTP адреси →](api-http.md)
