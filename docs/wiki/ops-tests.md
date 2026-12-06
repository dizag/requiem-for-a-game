# Тестове

← [Пускане локално](ops-local.md) · Следваща: [Пускане в продукция →](ops-deploy.md)

Правило на собственика: при обикновена промяна се пускат само unit тестовете на засегнатото. Пълните проверки (браузърни гейтове) се пускат само при голяма, чупеща промяна.

## Unit тестове (Node)

Всички са в `test-b0/` (225 файла `*.test.mjs`).

```
node --test test-b0/                       # всички
node --test test-b0/conquest.test.mjs     # един файл
```

`node --test test-b0/` работи през `test-b0/index.js`. Той зарежда всеки `*.test.mjs` по азбучен ред (`test-b0/index.js:1-11`).

`package.json` няма работещ `test` скрипт (`package.json:6-8`). Не ползвай `npm test`.

Някои тестове пускат реле в същия процес на свободен порт (`startServer(0)` или `listen(0)`). Неясно: точно кои. Около 19 файла споменават `startServer`, `spawn` или `fork`. Двата файла с `PAC_PORT=8831` и `PAC_PORT=8833` ползват фиксирани портове. Гледах с grep в `test-b0/*.test.mjs`.

Важни тестове-пазачи:

| Тест | Какво пази |
|---|---|
| `boundary.test.mjs` | ядрото не внася DOM и чужди модули; списъкът с позволени хукове |
| `deploy-files.test.mjs`, `dev-files.test.mjs` | файловете в `deploy/` |
| `backslash-path.test.mjs` | `\` в пътя връща 400 |
| `fee-app.test.mjs` и подобни `*-app` | без HTML в JS |
| `golden-new.test.mjs`, `golden-old.test.mjs` | записани игри дават същите хешове |
| `portal-maps.test.mjs` | порталите в `world.json` съвпадат с картите |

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
