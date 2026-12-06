# Пускане в продукция

← [Тестове](ops-tests.md) · Следваща: [Стил на кода и правила →](ops-style.md)

Пълното ръководство е `docs/server.md` (на английски). Тук е кратко резюме с препратки.

## Какво работи

```mermaid
flowchart LR
    U["Браузър"] -- "443 HTTPS / WSS" --> N["nginx 1.27"]
    N -- "/room, /ident, /auth-config, /rooms, /room-map" --> R["relay :8766 (вътрешен)"]
    N -- "статични файлове" --> S["site (томът /srv/site)"]
    C["certbot v2.11.0"] -- "сертификат" --> N
    B["backup (нощем)"] -- "/export (вътре)" --> R
    R -- "служебен акаунт" --> F["Firestore"]
```

| Услуга | Образ | Къде |
|---|---|---|
| relay | `pacman-relay:prod`, порт 8766 само вътре | `deploy/compose.prod.yml:15-40` |
| site | същият образ, копира страницата в тома `site` | `deploy/compose.prod.yml:47-49` |
| nginx | `nginx:1.27-alpine`, портове 80 и 443 | `deploy/compose.prod.yml:56-66` |
| certbot | `certbot/certbot:v2.11.0` | `deploy/compose.prod.yml:81-82` |
| backup | `pacman-relay:prod`, пуска `backup.sh` | `deploy/compose.prod.yml:99-101` |
| томове | data, site, backups, letsencrypt | `deploy/compose.prod.yml:125-128` |

Образът на релето е `node:24-slim` (`deploy/Dockerfile.relay`).

## Какво пуска nginx до релето

Само тези адреси (`deploy/nginx/site.conf.template:64-93`): `/room` (WebSocket), `/ident`, `/auth-config`, `/rooms`, `/room-map`. Всичко друго е статичен файл от `/srv/site` (`site.conf.template:99-108`). `/export`, `/debug` и `/drop` не се виждат отвън.

Лимитите са в `deploy/limits.env` (виж [Формати](api-config-formats.md#limitsenv)).

## Стъпки

1. Сървър и DNS запис за поддомейна (`docs/server.md:68-98`).
2. `cp deploy/.env.example deploy/.env` и попълни `PAC_DOMAIN`, `PAC_EMAIL`, `PAC_FIREBASE_PROJECT`, `PAC_FIREBASE_WEB` (`docs/server.md:100-121`). Без проект играта е само за гости, а светът е в `/data/world.json`.
3. Три тайни в `deploy/secrets/`: `admin_pass`, `id_key`, `firebase_sa.json` (`docs/server.md:123-144`). Никога в git, в чат или в адрес.
4. Правилата на Firestore, веднъж: `cd deploy && firebase deploy --only firestore:rules --project <id>`. Те забраняват всеки достъп от браузъра (`docs/server.md:146-157`, `deploy/firestore.rules`).
5. Старт: `docker compose -f deploy/compose.prod.yml --env-file deploy/.env up -d` (`docs/server.md:159-179`). Обновяване: `git pull`, после същото с `--build`.

## Архиви

- Услугата `backup` пуска `tools/export-db.cjs` всяка нощ в `BACKUP_HOUR` (3 UTC) и пази `BACKUP_KEEP` (14) файла (`docs/server.md:181-195`, `deploy/limits.env`).
- Архив веднага: `... exec backup sh /backup.sh once`.
- Връщане без Firebase: спри релето, копирай архива върху `/data/world.json`, пусни го (`docs/server.md:197-215`).
- Връщане с Firebase: `tools/import-db.cjs --in <файл>` показва какво ще направи. С `--confirm` пише. Отказва, ако записите надвишават дневния бюджет. Изходни кодове: 0 добре, 1 лош файл или грешка, 2 няма проект, 3 над бюджета (`docs/server.md:216-239`).
- Акаунтите са във Firebase Authentication: `firebase auth:export accounts.json --format=json --project <id>`. Файлът съдържа хешове на пароли. Пази го частен (`docs/server.md:241-251`).

## Разработка с Docker

`sh deploy/dev-up.sh` и `deploy/compose.dev.yml`. Подробно в [Пускане локално](ops-local.md#с-firebase-емулатори-docker).

← [Тестове](ops-tests.md) · Следваща: [Стил на кода и правила →](ops-style.md)
