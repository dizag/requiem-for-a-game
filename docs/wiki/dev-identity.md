# Самоличност и вход

← [Съхранение](dev-storage.md) · Следваща: [Плъгини →](dev-plugins.md)

Всеки играч има id. Гостът получава id веднага, без регистрация. Ако влезе с акаунт, всичко на госта (квадрат, точки, раница) минава към акаунта.

## Билет (ticket)

- Билетът е `exp + "." + base64url(HMAC-SHA256(тайна, id + "|" + exp))` (`server/identity/id-tickets.cjs:2`, `:22-25`).
- Гостът има `exp = 0`, т.е. билетът не изтича (`id-tickets.cjs:3`). Id-то на госта е `"g-"` + 16 случайни байта (`id-tickets.cjs:28`).
- Билетът на акаунт трае 12 часа: `ACCOUNT_TICKET_MS = 43200000` (`src/config/relay-numbers.cjs:19`, `id-tickets.cjs:32-33`).
- Тайната идва от `PAC_ID_KEY` или `PAC_ID_KEY_FILE` (виж [Пускане локално](ops-local.md#променливи-на-средата)).

## Сървърни части

| Клас | Работа | Отговори | Къде |
|---|---|---|---|
| IdentityGate | проверява билета или дава нов гост | ok, new, expired, bad, later | `server/identity/identity-gate.cjs:35-60` |
| AccountDesk | вход с токен от доставчика (Firebase) | ok, off, busy, bad, unverified, out | `server/identity/account-desk.cjs:3-16`, `:42-94` |
| PlayerMove | мести притежанията на госта към акаунта с един `commit` | — | `server/identity/player-move.cjs:1-20` |
| AccountSessions | нов таб на същия акаунт гони стария: `{t:"ident",k:"elsewhere"}` и затваряне с код 4001 | elsewhere | `server/identity/account-sessions.cjs:3-34`, `src/config/relay-numbers.cjs:23` |
| GuestId | лимит на нови гости по адрес | later | `server/identity/guest-id.cjs` |

Правила при вход (PlayerMove):
- Ако акаунтът вече има дом, домът на госта се освобождава. Акаунтът печели (`player-move.cjs:3-6`).
- Точките се събират. Раниците се събират с таван (`player-move.cjs:7-11`).
- Всичко се пише в една операция `commit`. Грешка при запис се логва, не спира играта (`player-move.cjs:16-20`).

## Клиентски части

| Част | Работа | Къде |
|---|---|---|
| IdBook | пази id-тата: `localStorage` ключ `pac.ids`, текущото в `sessionStorage` `pac.me` | `src/app/identity/id-book.js` |
| IdClient | `POST /ident` за билет | `src/app/identity/id-client.js:28-29`, `src/app/main.js:76` |
| Доставчик на вход | `GET /auth-config`; ако има конфигурация, Firebase SDK 13.2.0, иначе `auth-none` | `src/app/main.js:81-86`, `src/adapters/auth-firebase/firebase-auth.js:20-21`, `src/adapters/auth-none/none-auth.js` |

## Последователност на вход

```mermaid
sequenceDiagram
    participant P as "Страница"
    participant R as "Реле"
    participant F as "Firebase Auth"
    P->>R: "POST /ident (id, key)"
    R-->>P: "ok или new (id, key)"
    P->>R: "WS ident (id, key, tab)"
    R-->>P: "ident ok"
    P->>F: "вход (e-mail)"
    F-->>P: "ID токен"
    P->>R: "auth (token, tab)"
    R->>F: "verify(token)"
    F-->>R: "uid, verified"
    R->>R: "PlayerMove(гост към акаунт)"
    R-->>P: "auth ok (id, key)"
```

Неясно: дали `POST /ident` и WS съобщението `ident` вършат едно и също или се допълват. И двете минават през IdentityGate (`server/http/routes.cjs:106-113`, `server/compose/message-table.cjs:12-57`). Не проследих кога клиентът ползва кое.

← [Съхранение](dev-storage.md) · Следваща: [Плъгини →](dev-plugins.md)
