# Структура на папките

← [Архитектура](dev-architecture.md) · Следваща: [Поток на данни →](dev-data-flow.md)

```
pacman-conquest/
├── index.html            страницата на играта (шаблони, CSS)
├── admin.html            админ страницата
├── net-server.js         релеят (сглобяване), порт 8766
├── net-catchup.js        пакет за наваксване (UMD, ползва се от релея)
├── pacman-core.js        старото ядро (UMD) — само за стари стаи, кодове и тестове
├── relay-*.cjs           admin, roommap, store, wallet, world, xc
├── game_design_document.md  визията (GDD)
├── mazes/                лабиринтите (.txt / .lay)
├── src/
│   ├── core/             детерминистично ядро (sim, machine, layers, controllers, view)
│   ├── plugins/          14 добавки с правила + 2 само за тестове
│   ├── config/           config.json, numbers*.js, keys.js (клавиши), maps.json, cells.json, world.json, artifacts.json, layers/*.json, relay-numbers.cjs
│   ├── ports/            договори (JSDoc)
│   ├── adapters/         изпълнения на портовете
│   ├── app/              приложение: main.js, цикъл, функции по папки (MVC)
│   │   ├── command/      команди от разстояние: AttackBook, SideCommand, CommandTarget, IntentInput, wiring
│   │   └── worldmap/     картата на света: model, view, controller, pulse (пулсът на рамката), tint, wiring
│   ├── lang/             текстове: en.js + en/*.js, bg.js
│   └── harness/pac.js    куки за тестовете (window.__PAC)
├── server/               частите на релея
│   ├── compose/          сглобяване по страни (account, world, economy, login), message-table
│   ├── protocol/         router, wire
│   ├── http/             routes, rate-limiter, client-key
│   ├── join/             веригата от 24 стъпки за влизане
│   ├── rooms/            стаи, места, lockstep, снимки, резултати, архив
│   ├── world/            завладяване, квадрати, цветове, такси, темпо, празни квадрати, тревоги към собственика (owner-alerts.cjs)
│   ├── transit/ portal/ owner/ mission/ profile/
│   ├── identity/ auth/ firebase/ store/ admin/ config/
│   └── events.cjs        шината RelayEvents
├── tools/                dev-smoke, export-db, import-db, maps, golden/, pw.py (пуска браузърните проверки)
├── test-b0/              тестове (node:test *.test.mjs, Playwright *.py, fixtures/)
├── golden/               записани „златни“ партии
├── deploy/               Docker, nginx, Firebase правила, резервни копия
├── media/                картинки за README и 3D моделите на града (media/city)
└── docs/                 server.md, city-3d-plan.md, superpowers/ (текущи спецификации и планове), wiki/
```

## Кое къде да търсите
| Искам да променя... | Гледайте |
|---|---|
| число от баланса | `src/config/config.json` |
| правило при сблъсък | `src/config/layers/interaction.json` или `tables.json` на добавка |
| нов вид дух | нова папка в `src/plugins/`, ред в `src/plugins/index.js:49` |
| нов текст | `src/lang/en/*.js` |
| нов екран / панел | шаблон в `index.html` + папка в `src/app/<функция>/` (model, view, commands, wiring) |
| ново съобщение към релея | `server/compose/message-table.cjs` + модул в `server/` |
| запис в базата | `server/store/store-port.cjs` |
| команди от разстояние, тревоги | `src/app/command/`, `src/app/worldmap/`, `src/adapters/hud-dom/hud.js` (лентата за тревога) |
| икони в HUD (напр. носената пратка) | `src/adapters/hud-dom/` (`carry.js`) |

---
← [Архитектура](dev-architecture.md) · Следваща: [Поток на данни →](dev-data-flow.md)
