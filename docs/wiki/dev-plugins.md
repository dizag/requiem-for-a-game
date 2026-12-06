# Плъгини

← [Самоличност и вход](dev-identity.md) · Следваща: [Мрежови съобщения →](api-messages.md)

Почти всяко правило над основната игра е плъгин: кули, обсада, видове духове, артефакти, портали, мисии, щит при раждане, темпо. Плъгинът е обект с данни и малко функции. Ядрото го зарежда в твърд ред.

## Какво съдържа плъгин

По коментара на зареждача (`src/core/plugins.js:1-60`):

| Ключ | Какво е |
|---|---|
| `id`, `version` | име и версия. Влизат в хеша на сесията |
| `layers` | слоеве на машината (данни) |
| `kinds`, `templates` | нови видове клетки или духове и шаблони за тях |
| `mods` | модификатори на духове (напр. stealth) |
| `hooks` | само хукове за живот и данни: `onCreate`, `onReset`, `legacyHash`, `onOwned`. Никой хук не решава |
| `cmds` | команди `{k: {check, apply}}`. Ключ два пъти хвърля грешка, освен ако и двата са `shared: true` |
| `tables`, `methods`, `checks` | редове, методи и проверки за машината на състоянията |
| `view` | данни за рисуването |

Забранени стари ключове: `rules`, `dims`, `actions`, `guards`. Плъгин с тях хвърля грешка (`plugins.js:10-15`).

- Сливане: `loadPlugins(list)` в `src/core/plugins.js:149-211`. Всеки свят получава свой пакет, нищо не изтича между светове (`plugins.js:7-9`).
- Хеш: `sessionHash` в `src/core/plugins.js:224-227`. Двама играчи с различни плъгини не могат да играят заедно (релето отказва с `refused.rules`).

## Стандартният ред

`STD_PLUGINS` в `src/plugins/index.js:49`:

```mermaid
flowchart LR
    A["core-cmds"] --> B["towers"] --> C["siege"] --> D["ghost-mods"] --> E["ghost-patrol"] --> F["ghost-route"] --> G["ghost-hunt"]
    G --> H["ghost-orders"] --> I["ghost-ambush"] --> J["artifacts"] --> K["portals"] --> L["mission"] --> M["spawn-shield"] --> N["tempo"]
```

Тестови плъгини (не са в STD): `probe` и `siegewin`. Зареждат се с `?plugins=<id>` в страницата или `PAC_TEST_PLUGINS` в релето (`src/plugins/index.js:56-59`, `server/config/plugins.cjs:28`).

## Таблица на плъгините

| Плъгин | Работа | Команди | Къде |
|---|---|---|---|
| core-cmds | команди без друг собственик | `own`, `exit` | `src/plugins/core-cmds/index.js:12-36` |
| towers | кули в завоевание | — | `src/plugins/towers/index.js:40`, `:167` |
| siege | обсада и флагове | — (ползва `exit` през „out“) | `src/plugins/siege/index.js:90`, `:168` |
| ghost-mods | модификатори на духове | `mod` | `src/plugins/ghost-mods/index.js:68-108` |
| ghost-patrol | шаблони „патрул“ | `tpl`, `tplClear` | `src/plugins/ghost-patrol/index.js:222-246` |
| ghost-route | маршрут на дух | — | `src/plugins/ghost-route/index.js:110` |
| ghost-hunt | ловец | — | `src/plugins/ghost-hunt/index.js:42-47` |
| ghost-orders | заповеди на собственика | — | `src/plugins/ghost-orders/index.js:95`, `:182` |
| ghost-ambush | засада | — | `src/plugins/ghost-ambush/index.js:106` |
| artifacts | раница, артефакти | `kit`, `give` (споделени) | `src/plugins/artifacts/index.js:112-120`, `src/plugins/artifacts/relay-cmds.js` |
| portals | портали и транзит | `portalBack`, `portalWrap`, `portalIn`, `portalOut`, `truceOff` | `src/plugins/portals/index.js:171`, `:271` |
| mission | пакети за доставка | `pkgPlace`, `pkgDrop`, `pkgClear`, `carry`, `kit`, `give` | `src/plugins/mission/index.js:34`, `:200` |
| spawn-shield | щит при раждане | — | `src/plugins/spawn-shield/index.js:39`, `:70` |
| tempo | скорост на лабиринта | `tempo` | `src/plugins/tempo/index.js:88-123` |

## Команди само за релето

Някои команди може да ги подпише само релето, не играч: `portalIn`, `pkgPlace`, `pkgDrop`, `pkgClear`, `carry`, `kit`, `give`, `tempo` (`server/config/relay-limits.cjs:125-130`). Ако играч прати такава като команда на собственика (XC), релето я отказва (`server/owner/owner-commands.cjs:164`).

## Как се добавя плъгин

1. Нова папка `src/plugins/<име>/index.js`, обект по таблицата горе. Без стари ключове.
2. Решения само като редове в `tables` (данни), не като `if` в хук.
3. Числата в `src/config/config.json` и `numbers-table.js` (виж [Числа](design-numbers.md)).
4. Текстовете за играча като ключове в `src/lang/en/*.js` (виж [Текстове](design-texts.md)).
5. Добави го в `STD_PLUGINS` (`src/plugins/index.js:49`). Редът е важен: той е част от хеша.
6. Ако има команда само за релето, добави я в `RELAY_ONLY` (`server/config/relay-limits.cjs:130`) и в `RELAY_ONLY` на страницата: `src/adapters/net-relay/relay-protocol.js:18` (`relay-net.js:76` само го изнася нататък). Коментарът в `relay-limits.cjs:129` казва, че двата списъка са еднакви.
7. Unit тест в `test-b0/`. Списъкът с позволени хукове се пази в `test-b0/boundary.test.mjs`.

Неясно: точните полета на всяка команда `c` (освен `k`). Не ги изброих за всеки плъгин. Виж `check` на съответната команда.

← [Самоличност и вход](dev-identity.md) · Следваща: [Мрежови съобщения →](api-messages.md)
