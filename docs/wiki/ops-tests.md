# Тестове

← [Пускане локално](ops-local.md) · Следваща: [Пускане в продукция →](ops-deploy.md)

Правило на собственика: при обикновена промяна се пускат само unit тестовете на засегнатото. Пълните проверки (браузърни гейтове) се пускат само при голяма, чупеща промяна.

## Unit тестове (Node)

Всички са в `test-b0/` (240 файла `*.test.mjs`).

```
node --test test-b0/                       # всички
node --test test-b0/conquest.test.mjs     # един файл
node --test --test-timeout=20000 test-b0/side-command.test.mjs   # с таван на времето
```

`node --test test-b0/` работи през `test-b0/index.js`. Той зарежда всеки `*.test.mjs` по азбучен ред (`test-b0/index.js:1-11`).

`package.json` няма работещ `test` скрипт (`package.json:6-8`). Не ползвай `npm test`.

Някои тестове пускат реле. 3 файла викат `startServer` в същия процес; около 23 пускат `net-server.js` като отделен процес (`child_process`, с `PAC_PORT`). Поне 7 от тях ползват фиксиран порт: 8831, 8832, 8833, 8871, 8881, 8899, 8903 (напр. `test-b0/relay-b0.test.mjs:37`). Гледах с grep в `test-b0/*.test.mjs`.

Важни тестове-пазачи:

| Тест | Какво пази |
|---|---|
| `boundary.test.mjs` | ядрото не внася DOM и чужди модули; списъкът с позволени хукове |
| `deploy-files.test.mjs`, `dev-files.test.mjs` | файловете в `deploy/` |
| `backslash-path.test.mjs` | `\` в пътя връща 400 |
| `fee-app.test.mjs` и подобни `*-app` | без HTML в JS |
| `golden-new.test.mjs`, `golden-old.test.mjs` | записани игри дават същите хешове |
| `portal-maps.test.mjs` | порталите в `world.json` съвпадат с картите |

Тестове за командите от разстояние (нови след `8db80c4`):

| Тест | Какво пази |
|---|---|
| `attack-book.test.mjs` | книгата с нападнатите лабиринти |
| `alert-bar.test.mjs`, `signals.test.mjs` | лентата за тревога (MAP, ALERT, WATCH); `n:0` я скрива само за същия лабиринт |
| `alert-end.test.mjs` | релейът казва на собственика, че обсадата е свършила (`OwnerAlerts`) |
| `keys-alert.test.mjs` | клавишът F (без Ctrl/Cmd/Alt, без повторение, F при зает клавиш) |
| `keys-turn-repeat.test.mjs` | задържана стрелка не върти героя; завива само истинско натискане |
| `command-target.test.mjs`, `command-panel-alert.test.mjs`, `command-panel-remote.test.mjs` | кой лабиринт командва панелът, скок до тревогата |
| `side-command.test.mjs` | вторият, страничен сокет |
| `worldmap-frames.test.mjs` | червената и „гледам“ рамката на картата |
| `worldmap-open.test.mjs` | MAP отваря затворена карта и не затваря отворена |
| `minimap-towers.test.mjs` | кулите със знамена върху малките карти |
| `carry-hud.test.mjs` | иконата на пратката в HUD |
| `main-order.test.mjs` | редът на сглобяване в `main.js`: книгата с тревогите се прави преди командния панел |
| `relay-refuse-seat.test.mjs` | страница с друга карта или други правила връща мястото |
| `portal-deadend.test.mjs` | дух с един-единствен изход (напр. в клетката пред портал) не е стена за героя |

## Браузърни гейтове (Playwright)

Нужна е виртуалната среда `~/projects/.venvs/playwright`. Всеки гейт пуска свое реле на свободен порт и го спира по PID (`test-b0/test-siege.py:35-37`).

```
PAC_PAGE=index.html ~/projects/.venvs/playwright/bin/python -I _v9-work/pw.py test-b0/test-siege.py
```

Гейтове: `test-b0-owned.py`, `test-ghost-types.py`, `test-siege.py`, `test-world.py`, `test-admin.py`, `test-probe-plugin.py`, `panel_steps.py`. Помощни: `siege_lib.py`, `siege_s1_s4.py`, `siege_s5_s7.py`, `siege_walk.py`.

## Тест с Firebase емулатори

Първо пусни емулаторите (`sh deploy/dev-up.sh`). После:

```
FIRESTORE_EMULATOR_HOST=127.0.0.1:8180 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
  GCLOUD_PROJECT=demo-pacman node --test test-b0/firebase-emulator.test.mjs
```

Източник: `docs/server.md:298-303`.

## Бърза проверка на пуснато реле

```
node tools/dev-smoke.cjs --url ws://127.0.0.1:8787/room
```

## Остарели скриптове

`_v9-work/checkall.sh` изброява стари тестове от корена, които вече ги няма. Не разчитай на него.

← [Пускане локално](ops-local.md) · Следваща: [Пускане в продукция →](ops-deploy.md)
