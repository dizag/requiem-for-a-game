# HTTP адреси

← [Мрежови съобщения](api-messages.md) · Следваща: [Модули и функции →](api-modules.md)

Релето е и уеб сървър. Таблицата на адресите е в `server/http/routes.cjs:39-56`. Всеки отговор с данни е JSON.

| Адрес | Метод | Достъп | Какво връща | Къде |
|---|---|---|---|---|
| `/rooms` | GET | всички | списък стаи: обсадени лабиринти (8 места) и отворени стаи, с карта и етикет | `server/http/routes.cjs:125-176` |
| `/room-map?code=` | GET | всички | картата на стаята по код | `routes.cjs:179-183` |
| `/auth-config` | GET, HEAD | всички | публичната Firebase конфигурация (`PAC_FIREBASE_WEB`) или празно; никога служебния акаунт | `routes.cjs:45`, `:115-122` |
| `/ident` | POST | всички, до 30 на минута | билет за id (виж [Самоличност](dev-identity.md)); над лимита 429 | `routes.cjs:48-51`, `:106-113` |
| `/debug` | GET | Basic auth с админ паролата, освен ако `PAC_DEBUG_OPEN=1` | вътрешно състояние на стаите | `routes.cjs:42`, `:186-205` |
| `/drop` | GET | като `/debug` | неясно (същият обработчик `inspect`) | `routes.cjs:43`, `:186-205` |
| `/export?section=&after=&limit=` | GET | винаги админ парола | страница от базата (за архив) | `routes.cjs:53-56`, `:84-103` |
| всичко друго | GET | всички | статични файлове на играта | `routes.cjs:231-243` |

Правила:
- Път с обратна наклонена черта (`\` или `%5C`) връща 400. Това пази `/export` зад nginx (`routes.cjs:59-62`).
- `/ident` и `/export` съществуват само ако релето е пуснато с билети и със склад (`routes.cjs:47-56`).
- В продукция nginx пуска отвън само `/room`, `/ident`, `/auth-config`, `/rooms`, `/room-map` (виж [Пускане в продукция](ops-deploy.md)).

Пример:

```
curl -s http://localhost:8766/rooms
curl -s "http://localhost:8766/room-map?code=MAZE-0A1B2C3D"
curl -s -X POST http://localhost:8766/ident
```

Тялото на `POST /ident` не се чете: релето винаги дава нов гост `{id, key}` (`routes.cjs:105-113`). Страницата праща заявката без тяло (`src/app/identity/id-client.js:85`). Лимитът 30 на минута е `IDENT_PER_MIN` (`src/config/relay-numbers.cjs:22`).

← [Мрежови съобщения](api-messages.md) · Следваща: [Модули и функции →](api-modules.md)
