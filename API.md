# Requiem for a Game — Relay API Reference

This is the reference for the relay server's public interfaces: the HTTP routes and the WebSocket
protocol on `/room`. Integrators and engineers who build a client, a bot, a test harness or an
admin tool against the relay should start here.

Every field, key and number below comes from the code at the time of writing. Each section links to
the file that implements it. Where the code leaves a point open, the section says **Open question**.
The overview in [ARCHITECTURE.md §II.3](ARCHITECTURE.md#ii3-external-interfaces) is shorter. Where
the two disagree, this file and the code win.

## Contents

1. [Overview](#1-overview)
2. [HTTP API](#2-http-api)
3. [WebSocket `/room`: client → relay](#3-websocket-room-client--relay)
4. [WebSocket `/room`: relay → client](#4-websocket-room-relay--client)
5. [Refusal key index](#5-refusal-key-index)
6. [Limits and quotas](#6-limits-and-quotas)
7. [Versioning and compatibility](#7-versioning-and-compatibility)

---

## 1. Overview

### 1.1 Base URLs

| Environment | HTTP | WebSocket |
|---|---|---|
| Local development | `http://localhost:8787` (`PAC_PORT`, default 8787, [net-server.js](net-server.js)) | `ws://localhost:8787/room` |
| Production | `https://<domain>` (nginx, [deploy/nginx/site.conf.template](deploy/nginx/site.conf.template)) | `wss://<domain>/room` |

In production the relay runs behind nginx. nginx proxies only `/room`, `/ident`, `/auth-config`,
`/rooms`, `/room-map` and `/stats` to the relay, and serves the static site itself. The other relay routes
(`/debug`, `/drop`, `/export`, `/client-log`) cannot be reached from outside (§2).

### 1.2 Conventions

- **Encoding.** HTTP bodies are JSON (`Content-Type: application/json; charset=utf-8`,
  `Cache-Control: no-store`). Each WebSocket text frame carries one JSON object.
- **Discriminator.** Every WebSocket message has a string field `t` that names its type. Type names
  are case-sensitive: `X` and `XC` are not `x` and `xc`.
- **Silent drops.** The relay drops malformed JSON, unknown `t` values, and messages that fail a
  structural check (wrong field types, oversized, out of window) **without a reply**. A client must
  never wait for an answer to a message it has not seen answered in this reference.
- **Refusals use i18n keys, not prose.** A refusal names a key such as `refused.private` or
  `clan.noRight`, optionally with `args`. The client looks the key up in `src/lang/en/*.js`
  ([server/protocol/wire.cjs](server/protocol/wire.cjs)). The relay carries three refusal
  envelopes:
  - `{t:"refused", key, args?}`: a generic refusal (`refuse`).
  - `{t:"C", refused:true, key, args?, ...}`: a refusal in the place of a catch-up bundle
    (`refuseC`). Join and create use it when the client would otherwise wait for the bundle.
  - A `refused` field inside a feature's own reply. For example
    `{t:"fee", code, fee, refused:"refused.feeOwner"}` or `{t:"clanNo", key, args}`.
- **Prototype safety.** The relay looks up handlers with `Object.hasOwn`. A `t` such as
  `"__proto__"` or `"constructor"` never resolves to a handler.
- **Size and rate limits.** See §6. The main ones:
  - `CMD_MAX` = 1024 bytes for `X`, `XC`, `O` and `K`;
  - `SNAP_MAX` = 65,536 characters for `snap.data`;
  - `WORLD_OPTS_MAX` = 1024 bytes for `worldOpts`;
  - per-tick and horizon limits on commands;
  - nginx rate limits on HTTP and on the WebSocket upgrade.

### 1.3 Protocol version and the rules-hash gate

Compatibility is checked once, at `join` and `create`, by two gates
([server/join/steps-envelope.cjs](server/join/steps-envelope.cjs)):

1. **`proto`.** It must equal `PROTO = 1` ([server/config/relay-limits.cjs](server/config/relay-limits.cjs)).
   - A different value is refused (`refused.proto`).
   - A missing `proto` is accepted only for a classic room with no `rules`, `plugins` or `worldOpts`.
2. **`rules`.** This is the hex hash of the client's plugin and rules set. It must equal the hash
   the relay computed for the same set, and for an existing room, the room's own hash. Otherwise
   the request is refused (`refused.rules`).

There is no in-band negotiation. See §7.

### 1.4 Authentication

| Principal | How | Notes |
|---|---|---|
| Guest | `POST /ident` (HTTP) or `{t:"ident", tab}` with no valid ticket (WS). Both issue `{id, key}`. Later sockets send `{t:"ident", id, key, tab}`. | `id` is `"g-"` plus 22 base64url characters (`GUEST_ID_BYTES` 16). The key is an HMAC ticket ([server/identity/id-tickets.cjs](server/identity/id-tickets.cjs)). |
| Account | Send `{t:"auth", token, tab}` with a Firebase ID token. The reply carries a fresh 12-hour ticket (`ACCOUNT_TICKET_MS`). Later sockets send `{t:"ident", id, key, tab}`. | Only the Firebase `uid` is kept. The relay never stores or sends a name or an e-mail. The token is never logged ([server/identity/account-desk.cjs](server/identity/account-desk.cjs)). |
| Raw id (legacy) | `id` field on `join`/`create`/`resume` | Accepted only while `PAC_RAW_IDS` is on (the default when Firebase is not configured). Never for a `g-` id. Cut to `ID_MAX` = 40. |
| Admin (HTTP) | HTTP Basic auth, password = `PAC_ADMIN_PASS` | `/debug`, `/drop`, `/export`. `PAC_DEBUG_OPEN=1` opens `/debug` and `/drop` without auth. |
| Admin (WS) | `{t:"admin", pass}` as the first message on a socket | The socket becomes an admin socket with no CID (§3.10). |

The relay calls an identified principal's id its **CID**. Every world, economy and clan
operation needs a CID.

### 1.5 Session lifecycle

```mermaid
sequenceDiagram
    autonumber
    participant P as Client page
    participant R as Relay (/room)
    P->>R: WebSocket upgrade /room
    P->>R: {t:"ident", id?, key?, tab}
    R-->>P: {t:"ident", k:"ok"|"new"|"expired"|"bad"|"later", id?, key?}
    opt account sign-in
        P->>R: {t:"auth", token, tab}
        R-->>P: {t:"auth", k:"ok", id, key}
    end
    opt conquest mode
        P->>R: {t:"home", id}
        R-->>P: {t:"home", seed, code, map, x, y, owned?, snap?}
    end
    P->>R: {t:"join"|"create", room, N, proto, rules, ...}
    alt refused
        R-->>P: {t:"refused", key} or {t:"C", refused:true, key}
    else lobby seat
        R-->>P: {t:"nick", taken, use}? (nick changed)
        P->>R: {t:"start"} or {t:"start", now:1}
        R-->>P: {t:"welcome", role, seed, N, ...}
        R-->>P: {t:"V", seat, from:0, codes:[]} per empty seat
    else running or sleeping room
        R-->>P: {t:"C", seed, N, T0, snap, tail, cmds, ...} (catch-up bundle)
        R-->>P: {t:"owned", tick}? (the owner)
    end
    loop every tick
        P->>R: {t:"I", tick, codes, src}
        R-->>P: peers' I / F / N / H / p, {t:"X", tick, seat, c}
        P->>R: {t:"H", tick, h}  /  {t:"X", tick, c}
    end
    opt steward
        R-->>P: {t:"steward", seat, live}
        P->>R: {t:"snap", tick, h, data}
    end
    P->>R: {t:"O", tick, r, h} (outcome)
    R-->>P: {t:"owned", tick} / {t:"lost", code} / {t:"desync", key}
    P->>R: {t:"leave", dead?}
    Note over P,R: On a dropped socket the seat waits RESUME_MS.<br/>A new socket sends {t:"resume", room, seat, id, rules?}<br/>and gets the bundle C, and the peers get {t:"BACK"}.
    R-->>P: {t:"roomGone", room, why} then close
```

A seat has four states:

- **Lobby.** `join` or `create` seats the client. The room starts on the first `start`, or after
  `PAC_LOBBY` ms if that is set.
- **Running.** The seated client sends input frames (`I`/`F`) every tick and receives its peers'
  frames. The relay never runs the game; it forwards, archives and arbitrates (§3.4–§3.6).
- **Away.** A dropped socket keeps its seat for `RESUME_MS`. Its peers receive
  `{t:"V", ..., kind:"away"}` with zero codes. A `resume` within the window takes the seat back.
  After it, the seat is a **hole** (`{t:"V", kind:"out"}`), and a late joiner may take it.
- **Sleeping.** When the last seat leaves a rules room that has an accepted snapshot, the room
  sleeps on that snapshot (at most `SLEEP_MAX` = 64 rooms). The next entry wakes it with a new
  catch-up bundle.

### 1.6 Message routing order

[server/protocol/message-router.cjs](server/protocol/message-router.cjs) handles each frame in this
order. The first matching stage takes it.

1. Parse the JSON. Bad JSON is dropped.
2. `t:"admin"` goes to AdminFeed.
3. On an admin socket:
   - `join` becomes an admin watch;
   - `create` and `resume` are refused (`{t:"C", refused:true, key:"refused.admin"}`);
   - `start`, `leave`, `X`, `XC`, `O` and `snap` are dropped.
4. `t:"ident"` goes to IdentityGate. Any other message first passes the raw-id step (§1.4).
5. A **side socket** (one that sent `ident` with `side:true`, such as the clans page) may send only
   `clan*` types.
6. The `before` table: `home`.
7. The swap guard. For up to `SWAP_MS` = 5000 ms after a siege hand-over, it drops `I F H N p X XC O
   snap` from the stale holder of a seat.
8. The main table (§3). An unknown type is dropped.

---

## 2. HTTP API

Implementation: [server/http/routes.cjs](server/http/routes.cjs).

- The router matches exact paths. Any other path is served as a static file.
- Any path containing `\` or `%5C` is refused with `400 {"error":"path"}`.
- In production every relay route goes through nginx: zone `http` at `RATE_HTTP` = 10 r/s per
  address, burst `BURST_HTTP` = 40, then `429` ([deploy/limits.env](deploy/limits.env)).

### 2.1 `GET /rooms` — lobby list

Lists the rooms a lobby may show.

| | |
|---|---|
| Auth | none |
| Params | none |
| nginx | exposed (`location = /rooms`, zone `http`) |
| Status | `200` |

The response is a JSON array. Rows come in two shapes.

An **owned** (conquered, besieged) maze, listed awake or asleep:

| Field | Type | Meaning |
|---|---|---|
| `code` | string | Room code |
| `kind` | `"owned"` | |
| `owner` | string | The owner's public label (never a CID) |
| `attackers` | integer | Live non-owner seats; 0 while asleep |
| `map` | string? | The room's map id (absent = default map) |

An **open room** with at least one live seat. Private conquest rooms are never listed.

| Field | Type | Meaning |
|---|---|---|
| `code` | string | Room code |
| `name` | string | Room name, or the code |
| `host` | string | Host nick |
| `hid` | string | Host id tag |
| `players` | integer | Live seats |
| `N` | integer | Seat count |
| `map` | string? | Map id |
| `state` | `"тече"` \| `"чака"` | Running / waiting. These literals are Bulgarian. |
| `age` | number | Seconds since the room was created, to 0.1 s |
| `join` | boolean? | Running rooms only: whether a late join is feasible |
| `holes` | integer[]? | Hot running rooms only: seat indices free to take |

```json
[
  {"code":"MAZE-K3P9","kind":"owned","owner":"Rook-417","attackers":1,"map":"city"},
  {"code":"ABCD","name":"ABCD","host":"neo","hid":"a1b2","players":2,"N":4,
   "state":"тече","age":63.4,"join":true,"holes":[3]}
]
```

> **Open question:** the `state` values are Bulgarian literals (`"тече"`, `"чака"`). Clients
> should treat them as opaque enums. They may be renamed in a future version.

### 2.2 `GET /room-map?code=` — map of a room or square

Returns the map id for a room code or a world-square code. A page that enters or watches by code
uses it to load the right map ([relay-roommap.cjs](relay-roommap.cjs)).

| | |
|---|---|
| Auth | none |
| Params | `code`: room or square code. Anything after `@` is dropped, then the code is cut to 16 characters and upper-cased. |
| nginx | exposed |
| Status | `200` (always) |

The relay looks for the map in this order: the live room's map, then the form of a `MAZE-` square.
The response never contains a CID, an owner or a seed.

```json
{"code":"MAZE-K3P9","map":"city"}
```

```json
{"code":"NOPE"}
```

### 2.3 `POST /ident` — issue a guest ticket

Issues a **new guest** identity. This route never renews a ticket or signs in an account. Renewal
happens over the socket (`ident`, `auth`). The route exists only when identity is configured.

| | |
|---|---|
| Auth | none |
| Body | ignored |
| Rate limit | `IDENT_PER_MIN` = 30 new guests per client address per minute ([src/config/relay-numbers.cjs](src/config/relay-numbers.cjs)). The keyless socket `ident` shares this budget. nginx adds zone `ident` (`RATE_IDENT` = 30 r/m, burst 10). |
| nginx | exposed |

| Status | Body |
|---|---|
| `200` | `{"id":"g-…","key":"…"}` |
| `405` | `{"error":"post"}` (method was not POST) |
| `429` | `{"error":"later"}` |

```json
{"id":"g-Q2x9mWZr0f3bH1kLpA7sYw","key":"<ticket>"}
```

The client address is the socket address, or `X-Forwarded-For` when `PAC_TRUST_PROXY=1`
([server/http/client-key.cjs](server/http/client-key.cjs)).

### 2.4 `GET /auth-config` — public Firebase web config

| | |
|---|---|
| Auth | none |
| Methods | `GET`, `HEAD` |
| nginx | exposed |

| Status | Body |
|---|---|
| `200` | The public Firebase web config object from `PAC_FIREBASE_WEB` (JSON), as configured |
| `404` | `{"error":"no login"}`: this relay has no accounts |
| `405` | `{"error":"get"}` |

### 2.5 `GET /debug` — inspection dump (internal)

| | |
|---|---|
| Auth | Basic (admin password), unless `PAC_DEBUG_OPEN=1` |
| Params | `room` (optional; one room code), `n` (frames of the log per room, default 40) |
| nginx | **not exposed** |
| Status | `200`; `401 {"error":"unauthorized"}` with `WWW-Authenticate: Basic realm="pac-admin"` |

The body is `{стаи:[dump], архив:[…]}`. Its keys are partly Bulgarian, because this is a debug tool
and not a contract. Each `dump` contains:

- the code, seed (absent for conquest rooms), `N`, `kind`, `mode` and `rules`;
- `owner` (a hashed tag, never a CID), `ownedAt` and `ownerSeat`;
- the seat list with frame counters;
- `cmds {ticks, baseAt}`, `steward`, `snap {tick, at, h}` and `sleeping`;
- the last `n` log frames.

### 2.6 `GET /drop` — inject frame loss (internal, test tool)

| | |
|---|---|
| Auth | as `/debug` |
| Params | `room` (default `DEFAULT`), `to` (target seat index), `n` (frames to drop) |
| nginx | **not exposed** |
| Status | `200 {"ok":true,"staya":code,"dropTo":to,"dropLeft":n}`; `404 {"error":"няма такава стая"}`; `401` |

It drops the next `n` forwarded frames to seat `to`.

### 2.7 `GET /export?section=&after=&limit=` — database export (internal)

Returns one page of the store's export. The backup job uses it
([deploy/backup.sh](deploy/backup.sh)). The route exists only when a store is configured. The
Firestore adapter serves it from its in-memory mirror, so it costs no Firestore reads.

| | |
|---|---|
| Auth | Basic (admin), always. `PAC_DEBUG_OPEN` does not open it. |
| Params | `section` (required store section), `after` (cursor; absent = from the start), `limit` (number; absent = `EXPORT_PAGE_MAX` = 1000) |
| nginx | **not exposed** |

| Status | Body |
|---|---|
| `200` | `{"items":[[key, value], …], "next": cursor|null}` |
| `400` | `{"error":"<message>"}`: unknown section or bad argument |
| `401` | `{"error":"unauthorized"}` |
| `405` | `{"error":"get"}` |

### 2.8 `POST /client-log` — client telemetry beacon (internal)

| | |
|---|---|
| Auth | none |
| Enabled | only with `PAC_CLIENT_LOG=1` |
| Body | `{"id": string?, "lines": string[]}`, at most 4096 bytes. Each line is cut to 300 characters and the id to 12 ([server/http/client-log.cjs](server/http/client-log.cjs)). |
| nginx | **not exposed** |

| Status | Body |
|---|---|
| `204` | (empty): logged to the relay's stdout |
| `404` | `{"error":"off"}` |
| `405` | `{"error":"post"}` |
| `413` | `{"error":"big"}` |

### 2.9 Static files (any other path)

`/` serves `PAC_HOME_PAGE` (default `/index.html`). Any other path resolves under the site root.

- `PAC_STAMP=1` turns on content stamps. Files under `src/` and the asset folders are served as
  `name.<10-hex sha256>.ext` with a one-year cache (`STATIC_STAMP`).
- `.html`, `.js`, `.json`, `.txt`, `.css`, `.svg` and `.glb` are gzipped (`STATIC_GZIP`, level 6).
- A missing file returns `404 404`.
- In production nginx serves the static site itself, and this handler is dev-only.

### 2.10 `GET /stats` — the start screen's numbers

| | |
|---|---|
| Auth | none |
| nginx | exposed (`location = /stats`, zone `http`) |
| Status | `200` |

`{"online", "today", "players", "mazes", "attacked"}`, whole numbers only, no ids or names
([server/http/world-stats.cjs](server/http/world-stats.cjs)). Counted at most every `STATS_KEEP_MS`
(2000 ms). The page also times this answer and shows it as the lag.

---

## 3. WebSocket `/room`: client → relay

- Endpoint: `ws(s)://<host>/room` (`new WebSocketServer({server, path:"/room"})`).
- In production, nginx `location = /room` applies zone `http` to the upgrade and sets
  `WS_TIMEOUT` = 3600 s.
- The main table is [server/compose/message-table.cjs](server/compose/message-table.cjs).

Each entry below gives:

- **Fields**;
- **Preconditions** (if one fails and no refusal is listed, the message is dropped silently);
- **Reply / broadcast**;
- **Refusals**;
- an example.

### 3.1 Session and identity

#### `ident` — identify the socket

[server/identity/identity-gate.cjs](server/identity/identity-gate.cjs)

| Field | Type | Required | Notes |
|---|---|---|---|
| `tab` | string, 1..`TAB_MAX` (64) | yes | Per-tab token. Two tabs of one id evict each other. |
| `id` | string, 1..`ID_MAX` (40) | no | A guest or account id from an earlier ticket |
| `key` | string, 1..`KEY_MAX` (200) | no | The ticket for `id` |
| `side` | `true` | no | Marks a side socket (the clans page). It must present a valid ticket and may then send only `clan*` types. |

Replies are always `{t:"ident", k, …}`:

| `k` | Extra | When |
|---|---|---|
| `ok` | `id` | A valid guest or account ticket, or a socket that is already identified |
| `new` | `id`, `key` | No ticket, or an invalid one: a new guest was issued |
| `expired` | | An account ticket past its 12-hour life. The client should sign in again. |
| `bad` | | A missing or oversized `tab`; a side socket with an invalid ticket |
| `later` | | The new-guest rate limit (`IDENT_PER_MIN`) is spent |
| `elsewhere` | | Pushed to an older socket when the same id opens in another tab. That socket is then closed with code `CLOSE_ELSEWHERE` = 4001 ([server/identity/account-sessions.cjs](server/identity/account-sessions.cjs)). |

An admin socket gets no reply.

```json
{"t":"ident","id":"g-Q2x9mWZr0f3bH1kLpA7sYw","key":"<ticket>","tab":"t-7f3a"}
```

#### `auth` — sign in with Firebase

[server/identity/account-desk.cjs](server/identity/account-desk.cjs)

| Field | Type | Required |
|---|---|---|
| `token` | string, 1..`TOKEN_MAX` (4096): the Firebase ID token | yes |
| `tab` | string, 1..64 | yes |

Replies are `{t:"auth", k, …}`, checked in this order:

| `k` | When |
|---|---|
| `off` | This relay has no auth port (Firebase not configured) |
| `busy` | More than `AUTH_PER_MIN` (10) per socket per minute, or an `auth` of this socket is still in flight |
| `bad` | Malformed token or tab, or the token did not verify |
| `unverified` | The e-mail is not confirmed. The socket stays a guest. |
| `ok` (+ `id`, `key`) | Signed in. A guest's holdings move to the account. The tab's other sockets are claimed under the account, and the account's other tabs are evicted. |

A re-auth of the same `uid` only renews the ticket. A socket that closes while its token is being
checked gets no reply.

```json
{"t":"auth","token":"<firebase-id-token>","tab":"t-7f3a"}
```

#### `logout`

No fields. The socket's session is released and the socket is unidentified again. Reply:
`{t:"auth", k:"out"}`. The page should then re-ident as its guest.

#### `profile`

No fields. Reply: `{t:"profile", p}`.

- `p` is `null` for a guest, or for an account with no profile.
- Otherwise `p` is `{stats, history:[{code,x,y,kind,at}], achievements, lastSeen}`
  ([server/profile/profile-book.cjs](server/profile/profile-book.cjs)).

`history` keeps the last `HISTORY_KEEP` (200) entries, and `achievements` the last
`ACHIEVEMENTS_KEEP` (500).

#### `admin`

See §3.10.

### 3.2 Room membership

#### `join` / `create`

[server/join/join-flow.cjs](server/join/join-flow.cjs), steps in [server/join/steps.cjs](server/join/steps.cjs).

| Field | Type | Notes |
|---|---|---|
| `room` | string | Room code. Upper-cased, at most 16 characters. `MAZE-…` names a world square or a private maze. |
| `N` | integer | Seats wanted (create). Capped by `PAC_N` (default 16). |
| `nick` | string ≤ 20 | Display name |
| `id` | string | Raw id (legacy, §1.4) |
| `proto` | integer | Must be `1` (§1.3) |
| `rules` | hex string | Rules hash (§1.3) |
| `plugins` | object | Create: the plugin set |
| `worldOpts` | object | Create: ≤ `WORLD_OPTS_MAX` bytes, depth ≤ 32, no `__proto__`/`constructor`/`prototype` keys |
| `map` | string ≤ 40 | Map id |
| `seed` | integer | Create: room seed |
| `hot` | boolean | Create: a hot room (late joiners may take holes) |
| `coolTicks` | integer | Old-page rooms: clamped to `COOL_MIN`..`COOL_MAX` (20..6000) |
| `watch` | boolean | Join as a watcher |
| `conquest` | `true` | Create: a private conquest maze (needs a CID) |
| `via` | object | Entry through a portal: `{how, from, side, fee}` (below) |

`via` describes how the player enters the square
([server/portal/portal-entry.cjs](server/portal/portal-entry.cjs)):

| `how` | Square must be | Notes |
|---|---|---|
| `own` | the caller's own | |
| `enter` | a non-market square with no record | |
| `transit` | foreign | Pays `fee` to the owner. A clanmate of the owner pays nothing. |
| `attack` | foreign | Subject to `ATTACK_COOL` and the clanmate rule |

- `from` and `side` must come together, and must name a neighbouring square whose form has a portal
  on that side.
- Every mode except `attack` needs a portal.
- A failure is `refused.via`. On success the relay stamps a `portalIn` command for the entrant.

The steps run in a fixed order. The first refusal ends the request:

| # | Step | Refusal |
|---|---|---|
| 1 | inRoom | (already in a room: ignored) |
| 2 | entry | |
| 3 | revive | |
| 4 | via | `refused.via` |
| 5 | cool | `refused.noId`; `refused.cool` `{ms}` (attack within `ATTACK_COOL`) |
| 5b | mate | `refused.clanmate` (attack on a full clan's mate) |
| 6 | fee | `refused.fee` (the fee changed since `beyond`), or the wallet's refusal (`refused.funds`) |
| 7–8 | ownedCreate, squareEntry | |
| 9 | private | `refused.private` |
| 10 | proto | `refused.proto` (C) |
| 11 | rules | `refused.rules` (C) |
| 12 | map | `refused.noMap` `{map}` (C) |
| 13 | worldOpts | `refused.worldOpts` (C) |
| 14 | conquestId | `refused.noId` |
| 15 | mazeCode | `refused.private` |
| 16 | deadRoom | |
| 17 | roomRules | `refused.rules` (C) |
| 18 | codeTaken | `refused.codeTaken` |
| 19 | moveRecord | `refused.codeTaken` |
| 20 | ended | `refused.ended` `{code}` (C): the room closed within `PAC_ENDED_MS`, default 60 s |
| 21–24 | newRoom, sleeping, running, seat | seat: `{t:"full", "runд":false}` |

**(C)** marks a `{t:"C", refused:true, …}` envelope. The rest use `{t:"refused", …}`.

On success:

- **Lobby seat.** The relay may send `{t:"nick", taken, use}`, which means the nick was suffixed to
  `use`. A `welcome` follows at the start.
- **Running room.** A hot hole gives the seat (bundle `C` with `seat`, `resumeAt`, `resumeKind`).
  Otherwise the caller becomes a watcher (bundle `C`).
- **Sleeping room.** A player wakes it and gets the bundle `C`. A watcher gets the bundle and
  `{t:"steward", seat:-1, live:0}`.
- **The owner** additionally gets `{t:"owned", tick}`.
- **A watcher** on an admin socket gets `{t:"names", names}` (§3.10).

Wake and seat hand-over can also fail with `refused.noMap` or `refused.archive` (C)
([server/rooms/seat-handover.cjs](server/rooms/seat-handover.cjs), [server/rooms/room-wake.cjs](server/rooms/room-wake.cjs)).

```json
{"t":"join","room":"MAZE-K3P9","N":4,"nick":"neo","proto":1,"rules":"9f2c…",
 "map":"city","via":{"how":"transit","from":{"x":3,"y":4},"side":"e","fee":10}}
```

> The full key in the `full` reply contains a Cyrillic `д` (`runд`, U+0434). Clients should test
> for `t === "full"` and ignore the other field.

> **Open question:** the exact type and format of `via.from` and `via.side`. The relay compares
> them with the neighbour and the portal side of the square's form. The client sender
> ([src/adapters/net-relay/relay-socket.js](src/adapters/net-relay/relay-socket.js)) passes them
> through unchanged.

#### `start`

| Field | Type | Notes |
|---|---|---|
| `now` | truthy | Start at once, even when `PAC_LOBBY` is set and seats are empty |

- Preconditions: the caller is in a room that has not started, and the room has at least one live
  seat.
- Without `now`, when `PAC_LOBBY` > 0 and seats are empty, the first `start` arms a lobby timer.
- Broadcast: `welcome` to each seat, then one `V` per empty seat (§4).

```json
{"t":"start"}
```

#### `resume` — reclaim a seat

[server/rooms/lockstep.cjs](server/rooms/lockstep.cjs)

| Field | Type | Notes |
|---|---|---|
| `room` | string | Room code |
| `seat` | integer | Seat index |
| `id` | string | Raw id (legacy) |
| `rules` | hex \| null | Must equal the room's rules (null is the same as absent) |

| Outcome | Message |
|---|---|
| Foreign private room | `refused.private` |
| No room, not started, or sleeping | `refused.noRound` `{code}`, then `{t:"seat", state:"none"}` |
| Rules mismatch | `refused.rules`, then `{t:"seat", state:"none"}` |
| Seat out of range | `refused.badSeat` `{seat}`, then `{t:"seat", state:"none"}` |
| Seat held by another live socket | `refused.seatTaken` `{seat}` |
| Seat already freed | `refused.seatGone` `{seat}` |
| Owned room, no CID / attack cool | `refused.noId` / `refused.cool` `{ms}` |
| Same socket already in the seat | `{t:"seat", state}` |
| Success | The old socket gets `{t:"ident", k:"elsewhere"}` unless it is the same tab. The new one gets the bundle `C` (`resumeAt`, `resumeKind`). Peers and watchers get `{t:"BACK", seat, from, kind}`. |

```json
{"t":"resume","room":"ABCD","seat":2,"rules":"9f2c…"}
```

#### `leave`

| Field | Type | Notes |
|---|---|---|
| `dead` | number ≥ 0 | Milliseconds since the caller's hero died. Capped at `DEAD_MAX_MS` = 10000. The attack cool counts from the death. |

- Precondition: the caller holds a seat.
- The seat frees at once, without a resume window. Peers get `V` (§4). No reply to the caller.

### 3.3 Lockstep frames

[server/rooms/frame-relay.cjs](server/rooms/frame-relay.cjs)

These come from a seated, non-watcher socket. The relay forwards each frame **verbatim** to the
room's other live seats and to all watchers, and records it in the room log. On the way it:

- archives `I`/`F` codes;
- moves the seat's frontier (at most `TOP_JUMP` = 40 ticks per frame);
- notes `H` hashes for snapshot judgement;
- notes positions.

A **cut** seat (in a hole) may still send `I`/`F`. These are rewritten with the archived codes, or
0 inside the hole, and never move the archive. All its other frames are dropped.

| Type | Fields | Meaning |
|---|---|---|
| `I` | `tick`, `codes: int[]`, `src` | Inputs for ticks `tick … tick+codes.length-1` (window `TAIL` = 8) |
| `F` | `tick`, `code`, `src` | Fill for one tick |
| `N` | `tick`, `need`, `src` | NACK: ask peers to resend |
| `H` | `tick`, `h`, `src` | The world hash after `tick` |
| `p` | `on: 0\|1`, `src` | Pause. `on:1` holds the peers for `PEER_PAUSE_MS` = 4000 ms. Send it again (keep-alive `PAUSE_KEEP_MS` = 2000) to keep holding. A pause lasts at most `PAUSE_HOLD` (10 s). |

The first `I` or `F` from a seat that took over a hole closes the hole. Every live socket in the
room then gets `{t:"BACK", seat, from, kind}`.

```json
{"t":"I","tick":412,"codes":[0,0,2,2,2,0,0,1],"src":1}
```

> **Open question:** `src` is forwarded but never read by the relay. Clients use it to name the
> sender.

### 3.4 Stamped commands

#### `X` — seat command

| Field | Type | Notes |
|---|---|---|
| `tick` | integer | `top < tick ≤ top + X_HORIZON` (40), where `top` is the seat's frontier |
| `c` | object | The command. Its `k` must not be in `RELAY_ONLY` (§6). |
| `ref` | string | Instead of `c`: stamps a carried `XC` (below) |

Preconditions, each a silent drop if it fails:

- the room has `cmds` (a rules room);
- the caller is seated and live, and not a watcher;
- the message is ≤ `CMD_MAX` bytes;
- the caller has fewer than `X_PER_TICK` (4) commands at this tick;
- with `ref`, the caller is that request's current carrier.

Broadcast: `{t:"X", tick, seat, c}` to the other live seats and all watchers. The sender applies
its own command. The command is kept in the room archive (`r.cmds`) until a steward snapshot moves
the base past it.

```json
{"t":"X","tick":430,"c":{"k":"drop","type":"bomb"}}
```

#### `XC` — owner command, carried by a seat

[server/owner/owner-commands.cjs](server/owner/owner-commands.cjs), [relay-xc.cjs](relay-xc.cjs)

An owner who is **not seated**, or is watching their maze, cannot stamp a tick. The relay hands the
command to a **carrier**, the lowest live seat that is not the command's target.

| Field | Type | Notes |
|---|---|---|
| `c` | object | The command. Not `RELAY_ONLY`. If it names a seat, that seat must have a live transit (`aimOk`). |
| `code` | string | Optional room code |

Preconditions:

- the room exists, has `rules` and `cmds`, and has an owner;
- the caller's CID is the owner;
- `ownerSeat` is set;
- the message is ≤ `CMD_MAX`;
- `c` is present and not `RELAY_ONLY`.

Flow:

1. The carrier gets `{t:"XR", id, seat, c, hold}` (`hold` = `XC_HOLD_MS`).
2. The carrier stamps `{t:"X", tick, ref:id}` within `hold/2`. If there is no carrier and the target
   is alone, the relay stamps it itself.
3. If the carrier dies, the next live seat gets the request.
4. If the request is not carried within `XC_TTL` = 2000 ms of live time, or is held past
   `XC_HOLD_MS`, or its transit ends, the owner gets `{t:"XC", id, ok:false}`.
5. When a `truceOff` lands, the owner gets `{t:"transitOff", code, seat, tick}`.

```json
{"t":"XC","code":"MAZE-K3P9","c":{"k":"truceOff","seat":2}}
```

> **Open question:** the relay sends no positive `{t:"XC", id, ok:true}`. Success is seen only as
> the stamped `X`, or as `transitOff`. It is also unclear how the commander learns `id` before a
> failure.

### 3.5 Arbitration

#### `O` — outcome report

[server/rooms/outcomes.cjs](server/rooms/outcomes.cjs)

| Field | Type | Notes |
|---|---|---|
| `tick` | integer ≥ 0 | The tick of the outcome |
| `r` | `{k:"conquered"\|"owner", seat?}` | The result |
| `h` | string | The world hash at `tick` |

Preconditions:

- the caller is seated and live, and the round has started;
- the message is ≤ `CMD_MAX`;
- `tick` ≤ the lowest frontier + `O_AHEAD` (40).

The relay waits until every live seat reports the same `r` and `h`. A seat that has stalled for
`O_WAIT` = 2000 ms is not counted. It then settles the outcome (conquest win). The last 256 settled
outcomes are kept.

| Result | Message |
|---|---|
| Agreement | `{t:"owned", tick}` to the new owner; `{t:"lost", code}` to the previous one |
| Repeat of a settled outcome | `{t:"owned", tick}` to the owner |
| Disagreement | `{t:"desync", key:"outcome.mismatch"}` to all seats and watchers. The room closes. |

```json
{"t":"O","tick":1880,"r":{"k":"conquered","seat":1},"h":"5ac1e0d2"}
```

#### `snap` — steward snapshot

[server/rooms/snapshots.cjs](server/rooms/snapshots.cjs)

| Field | Type | Notes |
|---|---|---|
| `tick` | integer | The world after `tick` |
| `h` | string | Its hash |
| `data` | any JSON | `JSON.stringify(data).length` ≤ `SNAP_MAX` |

- Only the current steward may send it (see `{t:"steward"}`).
- The relay accepts it when another live seat's `H` (or `O.h`) for `tick` equals `h`, or when the
  steward is alone. It waits up to `O_WAIT` for a matching hash.
- An accepted snap becomes the room's base from `tick + 1`. Archived commands below it are pruned.
- Refusal: `{t:"snapRefused", why}`, where `why` is one of `"not steward"`, `"too big"`,
  `"mismatch"`, `"unverified"` or `"base"`. These are plain strings, not i18n keys.
- A malformed snap is dropped.

#### `K` — mission report

[server/mission/mission-reports.cjs](server/mission/mission-reports.cjs)

| Field | Type | Notes |
|---|---|---|
| `tick` | integer ≥ 0 | |
| `r` | object | `{k, seat?, ref?, …}`, where `k` is one of `pkgPlaced`, `pkgTaken`, `pkgDropped`, `carried`, `spent`, `capped`, `pack`, `atGoal`, `baitTook`, `baitBack` |
| `h` | string | World hash |

- The message must be ≤ `CMD_MAX`.
- Reports are keyed `tick|k|seat|ref` and judged like `O`. At most `REPORT_OPEN_MAX` = 256 are open
  per room.
- **No reply.** Agreed reports drive the economy (missions, couriers, shop and bait inventory).

### 3.6 World map

#### `home`

Routed before the main table.

- No CID: `refused.noId`.
- Reply: `{t:"home", seed, code, map, x, y, owned?, snap?}`. This is the caller's home square,
  assigned on first ask. `owned` and `snap` are present when the caller owns a maze there.

#### `map`

No fields. Reply: `{t:"map", here, squares, fog, seats}`.
[server/world/world-queries.cjs](server/world/world-queries.cjs), [server/world/map-knowledge.cjs](server/world/map-knowledge.cjs)

| Field | Type |
|---|---|
| `here` | `{x,y}` \| null |
| `squares[]` | `{x, y, whose: "mine"\|"foreign"\|"empty"\|"market", label, home:{x,y}\|null, tempo, normal, code?, attackers? (mine only), frame?}` |
| `fog[]` | `{x,y}`: squares not yet seen |
| `seats[]` | `{x,y}` \| null per seat |

The relay also pushes the map when the caller enters a square, and to everyone when an owner
changes.

#### `wallet`

No fields. Reply: `{t:"wallet", points}`.

#### `beyond`

| Field | Type |
|---|---|
| `side` | portal side |

Reply: `{t:"beyond", side, to}`. `to` is `null`, or
`{code, map, x, y, whose, label, tempo, fee?, mate?, you?, def?, held?}`. The client must echo
`fee` back in `join.via.fee`. A changed fee is refused (`refused.fee`).

#### `earned`

[server/transit/transits.cjs](server/transit/transits.cjs)

| Field | Type |
|---|---|
| `code` | string: the maze of the stay |
| `score` | number |

- Preconditions: the caller has a CID, and stayed in `code` during this socket.
- The relay credits it once per stay, capped at `WALLET_EARN_MAX` (100,000).
- **No reply.** Ask `wallet` for the balance.

### 3.7 Owner settings

#### `fee` — transit fee of an owned square

[server/world/owner-fees.cjs](server/world/owner-fees.cjs)

| Field | Type | Notes |
|---|---|---|
| `code` | string | Square code |
| `fee` | number | Optional. Absent = read only. |

Reply: `{t:"fee", code, fee, read?:true}`. A refusal adds
`refused: "refused.feeValue" | "refused.feeOwner"`. `fee` is `null` when the square does not exist.
The value is clamped by the fee rules (`feeOf`).

#### `tempo` — maze tempo slider

[server/world/owner-tempo.cjs](server/world/owner-tempo.cjs)

| Field | Type |
|---|---|
| `code` | string |
| `v` | number (optional; absent = read) |

Reply: `{t:"tempo", code, v, pct, wait}`, with `refused` on failure:

- `refused.tempoOwner`;
- `refused.tempoValue`;
- `refused.tempoWait` `{n}` (seconds left of `TEMPO_COOLDOWN` = 20 s per maze; kept in memory only).

On success the relay stamps a `tempo` command into the live room.

#### `bait` — place or clear ghost bait

[server/world/owner-bait.cjs](server/world/owner-bait.cjs)

| Field | Type |
|---|---|
| `code` | string |
| `type` | item type from the owner's pack |
| `x`, `y` | integer cell |
| `clear` | `true`: clear instead of place |

Reply: `{t:"bait", code, ok:true}` or `{t:"bait", code, refused}`. Refusals are checked in this
order:

1. `refused.baitOwner`;
2. `refused.baitAsleep` (no live tick, or no artifacts plugin);
3. `refused.baitCell`;
4. `refused.baitPackFull`;
5. from the action: `refused.baitNoItem`, `refused.baitAsleep`.

- Malformed input gets **no reply**.
- On success the relay stamps `packTake` and `baitSet`, or `baitClear`, at least `WAIT_TICKS` = 300
  ticks ahead.

### 3.8 Economy

#### `shop` / `buy`

[server/mission/shop.cjs](server/mission/shop.cjs)

- `shop` has no fields. Reply: `{t:"shop", points, kit, prices, max}`.
- `buy` takes `{item, n}`, with `n` in `1..SHOP_BUY_MAX` (9).
  - Refusals return the shop state plus `refused`: `refused.shopItem`, `refused.shopMax` or
    `refused.shopFunds`.
  - On success it returns the state. If the buyer is seated, a `give` command is stamped.

```json
{"t":"buy","item":"rescue","n":1}
```

#### Market state

[server/market/market-desk.cjs](server/market/market-desk.cjs), [server/market/market-view.cjs](server/market/market-view.cjs)

`{t:"market", …}` is the reply to every market action:

| Field | Type |
|---|---|
| `code` | market square code (or `null`: not at a market) |
| `exits` | `{side: to \| null}`: the same `to` shape as in `beyond` |
| `kit`, `points`, `prices`, `counts` | the player's goods and the market's prices and stock |
| `feePct` | the swap fee after the holder discount (`MARKET_FEE_PCT` 10) |
| `missions[]` | `{id, kind:"sale"\|"courier", dest:{x,y,label}, reward, left, price, cargo, mine, toMe}` |
| `carrying` | `{id, dest, reward, left, listed}` \| null |
| `targets[]` | `{x, y, label, dist, min}`: courier destinations |
| `courier` | `{max, open}` (`MARKET_COURIER_MAX` 3) |
| `ack` | string? the action that succeeded |
| `refused` | string? refusal key |

Other players at the same market get the updated state pushed, without `ack`.

| Type | Fields | Refusals (in order) | Success |
|---|---|---|---|
| `marketIn` | `code`, `from`, `side` | `refused.marketIn` (reply `{t:"market", refused}`) | state |
| `market` | none | | state, or `{t:"market", code:null}` |
| `swap` | `give`, `take`, `cost` | `marketAway`; then from the quote `marketItem`, `marketSame`, `marketGive`, `marketMax`; then `marketPrice` (the cost changed), `marketFunds` | state, `ack:"swap"` |
| `sellMission` | `price` | `marketAway`, `missionNoPack`, `missionPrice` | state, `ack:"sellMission"` |
| `unsellMission` | none | | state, `ack:"unsellMission"` |
| `buyMission` | `id`, `price` | `marketAway`, `missionGone`, `missionOwn`, `missionOwnDest`, `missionHands`, `marketPrice`, `missionFunds` | state. The buyer gets `{t:"mission", id, dest, reward, left}`; the seller gets `{t:"mission", id, gone:true}`. |
| `postCourier` | `dest:{x,y}`, `type`, `n`, `reward` | `marketAway`, `marketGuest`, `courierMax`, `courierDest`, `courierCargo`, `courierReward`, `missionFunds` | state |
| `takeCourier` | `id` | `marketAway`, `missionGone`, `missionOwn`, `missionOwnDest`, `missionHands` | state, plus a `mission` window |

All market refusal keys carry the `refused.` prefix ([server/market/mission-sale.cjs](server/market/mission-sale.cjs),
[server/market/courier.cjs](server/market/courier.cjs)).

```json
{"t":"swap","give":"key","take":"bomb","cost":42}
```

### 3.9 Clans

Code:

- the socket side: [server/clans/clan-side.cjs](server/clans/clan-side.cjs) and [server/compose/clan-side.cjs](server/compose/clan-side.cjs);
- the logic: [src/clans/logic/](src/clans/logic/) (`apply.js` and `rights.js`, plus the `act-*.js` files for the actions);
- the numbers: [src/config/clans.json](src/config/clans.json).

Clan messages may come from a main socket or from a side socket (`ident` with `side:true`).

**Every clan message:**

- **needs a CID.** Without one the message is dropped.
- **must start with `clanHello`.** Until the socket has sent one, any other clan type gets
  `clan.noHello`.

**Replies:**

- A refusal is `{t:"clanNo", key, args}`.
- A success is one or more of these: `clanEvent` to the members it concerns, `clanMe` refreshes,
  `clanList` and `clanChat` (§4.9).

**Generic refusals** come from [src/clans/logic/apply.js](src/clans/logic/apply.js):

| Key | Meaning |
|---|---|
| `clan.unknown` | Not a clan action |
| `clan.noHello` | `clanHello` was not sent first |
| `clan.noClan` | The action needs a clan and the caller has none |
| `clan.inClan` | The action needs no clan and the caller has one |
| `clan.noRight` | The caller's role may not do this (see the Roles column) |

#### `clanHello`

| Field | Type |
|---|---|
| `nick` | string, 1..`nickMax` (20) |

| Outcome | Reply |
|---|---|
| The clan desk is closed (no store) | `{t:"clanNo", key:"clan.down", args:{}}` |
| Bad nick | `clan.badNick` |
| Success | `{t:"clanYou", id}` (the caller's clan pseudonym), then `clanMe`, `clanLog` and `clanList` |

#### `clanFind`

Allowed for any role. The reply is a fresh `clanList`.

#### Action types

The Roles column comes from [src/clans/logic/rights.js](src/clans/logic/rights.js). `none` means a
player without a clan.

| Type | Fields | Roles | Specific refusals (`clan.*` unless noted) | Events |
|---|---|---|---|---|
| `clanCreate` | `name` (3–24), `tag` (2–4, `[A-Z0-9]`) | none | `badName`, `badTag`, `tagTaken`, `noFrame` | `founded` |
| `clanAccept` | `clan` | none | `noInvite`, `full`, `cool` | `joined` |
| `clanApply` | `clan` | none | `noSuchClan`, `applied`, `tooManyApplies`, `full`, `cool`, `fewDeliveries` `{n}`, `fewTrial` `{n}`, `poorFee` `{n}` | `applyIn` |
| `clanApplyOk` | `who` | leader, officer | `noApply`, `needVouch`, `theyInClan`, `theyPoor`, `full` | `joined`, `entryPaid` |
| `clanApplyNo` | `who` | leader, officer | `noApply` | `applyRefused`, `youRefused` |
| `clanVouch` | `who` | leader, officer, member | `noApply`, `vouched`, `noVouch` | `vouchFor` |
| `clanDecline` | `clan` | any | `noInvite` | `declined` |
| `clanInvite` | `who` | leader, officer | `noPlayer`, `theyInClan`, `tooManyInvites` | `invited` |
| `clanKick` | `who` | leader, officer | `notMember`, `noRight` (the role may not kick that member) | `kicked`, `youKicked` |
| `clanRole` | `who`, `role` | leader | `notMember`, `badRole` | `roleSet` |
| `clanLead` | `who` | leader | `notMember` | `newLeader` |
| `clanEdit` | `name?`, `tag?`, `notice?` (≤ 200), `frame?` (one of 8 colours), `fee?` (≤ `entryFeeMax` 5000), `vouch?`, `deliveries?` (≤ 50), `trial?` (≤ 20) | leader | `badName`, `badTag`, `tagTaken`, `badNotice`, `badFrame`, `frameTaken`, `badFee`, `badVouch`, `badDeliveries`, `badTrial` | `edited` |
| `clanDisband` | none | leader | | `disbanded` |
| `clanLeave` | none | leader, officer, member | | `left`, `newLeader` |
| `clanDeposit` | `n` | leader, officer, member | `badAmount`, `poor` | `deposited` |
| `clanWithdraw` | `n` | leader, officer | `badAmount`, `vaultLow` | `paid` |
| `clanAsk` | `n` | member | `badAmount`, `askOpen` | `asked` |
| `clanAskOk` | `ask` | leader, officer | `noAsk`, `vaultLow` | `paid` |
| `clanAskNo` | `ask` | leader, officer | `noAsk` | `askRefused` |
| `clanStorePut` | `type` | leader, officer, member | `noItem`, `storeFull`, `storeBusy` | `stored` |
| `clanStoreTake` | `item` | leader, officer | `storeNone`, `storeNoRoom`, `storeBusy` | `tookItem` |
| `clanStoreAsk` | `item` | member | `storeNone`, `askOpen` | `askedItem` |
| `clanStoreOk` | `ask` | leader, officer | `noAsk`, `storeNone`, `storeNoRoom` | `tookItem` |
| `clanStoreNo` | `ask` | leader, officer | `noAsk` | `itemRefused` |
| `clanSay` | `text` (≤ `chat.lineMax` 200) | leader, officer, member | `chat.empty`, `chat.tooFast` (gap < 1000 ms) | `clanChat` to the clan |

`clanFee` and `clanMove` have the role `relay`. The relay issues them itself, when it takes the
`feeCutPct` = 10 % cut from earnings and when it moves an account's holdings. A client that sends
them gets `clan.unknown`.

Example:

```json
{"t":"clanCreate","name":"Night Shift","tag":"NS"}
```

> **Open question:** the table maps refusals to actions by the file each key appears in
> (`act-*.js`, `checks.js`, `terms.js`, `join.js`). The exact order of the checks within one action
> is not part of the contract.

### 3.10 Admin

Code: [server/admin/admin-feed.cjs](server/admin/admin-feed.cjs), [server/admin/admin-guard.cjs](server/admin/admin-guard.cjs), [relay-admin.cjs](relay-admin.cjs).

#### `admin` — log in

| Field | Type |
|---|---|
| `pass` | string: the admin password |

| Outcome | Reply |
|---|---|
| Success | `{t:"admin", ok:true, relay:{attackCoolMs, resumeMs, awayMs, lagCut, xcHoldMs, listMs}}`, then `adminRooms` and `adminMap` at once and every `ADMIN_LIST_MS` (1000 ms) |
| No admin password configured | `{t:"admin", ok:false, why:"off"}` |
| The socket is already in a room | `why:"busy"` |
| Less than `ADMIN_WAIT_MS` (2000) since the last try, or the address or global backoff is active | `why:"wait"` |
| Wrong password | `why:"bad"`. The `ADMIN_TRIES`-th (5th) wrong password on one socket closes it. |

The backoff ([admin-guard.cjs](server/admin/admin-guard.cjs)) has two parts:

- **Per address.** After `ADMIN_FAIL_FREE` (5) wrong passwords, the address waits
  `ADMIN_BACKOFF_MS` (2000 ms). The wait doubles after each further wrong one, up to 1 h.
- **Global.** `ADMIN_GLOBAL_PER_MIN` (30) wrong passwords from all addresses in one minute lock the
  login for `ADMIN_GLOBAL_LOCK_MS` (5 min).

An admin socket has an empty CID and can never play.

#### `join` on an admin socket — watch a room

The fields are those of a normal `join`, with `watch: true`.

- The room must be watchable. See the `why` values of `adminRooms` (§4.10).
- Otherwise the reply is `{t:"C", refused:true, key:"refused.admin"}`.
- A rules mismatch gives `refused.rules`.
- On success the socket gets the watcher's bundle `C` and `{t:"names", names:[nick | null]}`.

`create` and `resume` get `refused.admin`. `start`, `leave`, `X`, `XC`, `O` and `snap` are dropped.

---

## 4. WebSocket `/room`: relay → client

The relay sends these message types. "Seats" means the room's live seated sockets. "Watchers" means
the room's watcher sockets.

### 4.1 Refusals

| Type | Shape | When |
|---|---|---|
| `refused` | `{t:"refused", key, args?}` | A generic refusal (§5) |
| `C` (refusal) | `{t:"C", refused:true, key, args?, …}` | A join, create or wake refusal where a bundle was expected |
| `clanNo` | `{t:"clanNo", key, args}` | A clan refusal |
| `snapRefused` | `{t:"snapRefused", why}` | A snapshot refusal (plain-string `why`) |

### 4.2 Identity and account

| Type | Shape | When |
|---|---|---|
| `ident` | `{t:"ident", k:"ok"\|"new"\|"expired"\|"bad"\|"later"\|"elsewhere", id?, key?}` | The reply to `ident`; `elsewhere` is pushed on eviction (§3.1) |
| `auth` | `{t:"auth", k:"ok"\|"off"\|"busy"\|"bad"\|"unverified"\|"out", id?, key?}` | The reply to `auth` and `logout` |
| `profile` | `{t:"profile", p}` | The reply to `profile` |

### 4.3 Room membership and lockstep

| Type | Shape | When |
|---|---|---|
| `welcome` | `{t:"welcome", role, seed, N, map?, mode?, coolTicks?, worldOpts, plugins, owned?:true, nick, cmds?:[[0, seat, c]]}` | To each seat at the round start. `role` is the seat index. `cmds` holds relay commands at tick 0, such as `portalIn`. ([server/rooms/lockstep.cjs](server/rooms/lockstep.cjs)) |
| `C` (bundle) | `{t:"C", seed, N, T0, C, mapId, worldOpts, plugins, snap, tail, out, tl, hs, cmds?:[[tick, seat, c, carrier?]], mode?, seat?, resumeAt?, resumeKind?}` | The catch-up bundle for a late joiner, a watcher, a resumer or a wake. `snap` is a serialized string. `seat`, `resumeAt` and `resumeKind` are present on a seat hand-over. ([server/rooms/room-maps.cjs](server/rooms/room-maps.cjs), [src/adapters/net-relay/catchup-bundle.js](src/adapters/net-relay/catchup-bundle.js)) |
| `nick` | `{t:"nick", taken, use}` | The requested nick was taken and the relay changed it to `use` |
| `full` | `{t:"full", "runд":false}` | No seat is free (join or wake) |
| `seat` | `{t:"seat", state}` | A resume status; `state:"none"` follows a failed resume |
| `names` | `{t:"names", names:[nick\|null]}` | To an admin watcher after it joins |
| `I`, `F`, `N`, `H`, `p` | as sent (§3.3) | Each peer's frames, forwarded verbatim |
| `p` (relay) | `{t:"p", on:0\|1, src}` | The relay's own pause, for an away or vanished seat (`pauseSend`, [server/rooms/room-timeline.cjs](server/rooms/room-timeline.cjs)) |
| `X` | `{t:"X", tick, seat, c}` | A seat command, a carried `XC`, or a relay command (`RELAY_ONLY` kinds). To the other seats and to watchers. |
| `XR` | `{t:"XR", id, seat, c, hold}` | To the chosen carrier of an owner command |
| `XC` | `{t:"XC", id, ok:false}` | To the owner: the command was not carried |
| `V` | `{t:"V", seat, from, codes, kind}` | A seat's input after tick `from` is replaced. `codes` holds at most 256 codes and `kind` is `"away"` or `"out"`. To the other seats and watchers. On `away` the cut seat itself is skipped. ([server/rooms/seats.cjs](server/rooms/seats.cjs)) |
| `V` (start) | `{t:"V", seat, from:0, codes:[]}` | After `welcome`, one per empty seat |
| `cut` | `{t:"cut", from}` | To a seat cut for lag (`LAG_CUT`) or away time (`AWAY_MS`) |
| `BACK` | `{t:"BACK", seat, from, kind}` | A seat has returned from tick `from`. `kind` is `"back"` (the same player) or `"in"` (a new taker). To all live seats and watchers. |
| `steward` | `{t:"steward", seat, live}` | The steward (snapshot author) of a rules room. Sent to the room when it changes, else to a new seat. A sleeping watcher gets `seat:-1, live:0`. |
| `desync` | `{t:"desync", key:"outcome.mismatch"}` | The seats disagreed on an outcome; the room closes |
| `roomGone` | `{t:"roomGone", room, why}` | The room ended, then the socket closes. Watchers are closed without it. ([server/rooms/room-sleep.cjs](server/rooms/room-sleep.cjs)) |

> **Open question:** the set of `roomGone.why` values and the field-by-field meaning of `tl`,
> `hs` and `out` in the bundle. The bundle is decoded by
> [src/adapters/net-relay/catchup-bundle.js](src/adapters/net-relay/catchup-bundle.js), which is the
> authority for those fields.

### 4.4 Conquest and siege

| Type | Shape | When |
|---|---|---|
| `owned` | `{t:"owned", tick}` or `{t:"owned", tick, code}` | To the owner: a conquest has settled, the owner (re)joined their room, or an outcome was repeated. `code` is present when the owner is told from outside the room. ([server/world/conquest.cjs](server/world/conquest.cjs)) |
| `lost` | `{t:"lost", code}` | To the previous owner of a conquered maze |
| `alert` | `{t:"alert", code, n}` | To the owner: `n` attackers are seated in `code`. `n:0` means the maze was defended. ([server/world/owner-alerts.cjs](server/world/owner-alerts.cjs)) |
| `transit` | `{t:"transit", code, seat, label}` | To the owner: a transit player has taken `seat` |
| `transitOff` | `{t:"transitOff", code, seat, tick}` | To the owner: a `truceOff` command landed |
| `transitEnd` | `{t:"transitEnd", code, seat}` | To the owner: the transit left |

### 4.5 World

| Type | Shape | When |
|---|---|---|
| `home` | `{t:"home", seed, code, map, x, y, owned?, snap?}` | The reply to `home` |
| `map` | `{t:"map", here, squares, fog, seats}` | The reply to `map`, and pushed on square entry and on owner changes |
| `wallet` | `{t:"wallet", points}` | The reply to `wallet` |
| `beyond` | `{t:"beyond", side, to}` | The reply to `beyond` |

### 4.6 Owner settings

| Type | Shape | When |
|---|---|---|
| `fee` | `{t:"fee", code, fee, read?, refused?}` | The reply to `fee` |
| `tempo` | `{t:"tempo", code, v, pct, wait, refused?}` | The reply to `tempo` |
| `bait` | `{t:"bait", code, ok:true}` or `{t:"bait", code, refused}` | The reply to `bait` |

### 4.7 Economy

| Type | Shape | When |
|---|---|---|
| `shop` | `{t:"shop", points, kit, prices, max, refused?}` | The reply to `shop` and `buy` |
| `market` | the market state (§3.8), or `{t:"market", code:null}`, or `{t:"market", refused}` | The reply to market actions, and pushed to others at the market |
| `mission` | `{t:"mission", id, dest:{x,y,label}, reward, left}` | The caller now carries mission `id` (bought, taken or picked up) |
| `mission` | `{t:"mission", id, paid}` | Mission `id` was delivered; `paid` points were credited |
| `mission` | `{t:"mission", id, gone:true}` | Mission `id` is no longer the caller's (sold, expired or lost) |
| `courier` | `{t:"courier", id, why}` | To a courier poster when the courier ends. `why:"delivered"` pays out; any other `why` refunds. ([server/market/courier-settle.cjs](server/market/courier-settle.cjs)) |

> **Open question:** the full set of `courier.why` values other than `"delivered"`.

### 4.8 Admin

| Type | Shape | When |
|---|---|---|
| `admin` | `{t:"admin", ok:true, relay}` or `{t:"admin", ok:false, why}` | The reply to `admin` |
| `adminRooms` | `{t:"adminRooms", rooms:[row]}` | After login and every `ADMIN_LIST_MS`, to admin sockets that are not watching |
| `adminMap` | `{t:"adminMap", squares:[{x, y, label, home, tempo, normal, code, form, busy, fee, attackers, whose:"foreign"\|"empty", ownedAt, ghosts}]}` | With `adminRooms`, and whenever every player's map is pushed ([server/admin/admin-map.cjs](server/admin/admin-map.cjs)) |

An `adminRooms` row ([relay-admin.cjs](relay-admin.cjs)) has these fields:

| Field | Values |
|---|---|
| `code`, `map`, `mode`, `players`, `N` | |
| `kind` | `"owned"`, `"maze"` or `"room"` |
| `state` | `"asleep"`, `"running"` or `"waiting"` |
| `watchable` | boolean |
| `why` | Present when not watchable: `"oldPage"`, `"testRules"` or `"notStarted"` |
| `owner` | The owned label; owned rooms only |

### 4.9 Clans

| Type | Shape | When |
|---|---|---|
| `clanYou` | `{t:"clanYou", id}` | After `clanHello`: the caller's clan pseudonym |
| `clanMe` | `{t:"clanMe", clan\|null, invites, nicks, history, askers, kit}` | The caller's clan view, after `clanHello` and after changes |
| `clanLog` | `{t:"clanLog", lines}` | The clan chat history (`chat.keep` 100) |
| `clanList` | `{t:"clanList", clans:[{id, tag, name, frame, notice, members, max, applied, terms, trial}], delivered, points}` | The public clan list, and the caller's own deliveries and points (for the terms) |
| `clanEvent` | `{t:"clanEvent", key, args}` | Something happened. `key` is one of the `clan.*` event keys in §5.3. |
| `clanChat` | `{t:"clanChat", line:{clan, id, at, text}}` | A chat line to every clan member |
| `clanNo` | `{t:"clanNo", key, args}` | A refusal |

---

## 5. Refusal key index

Every key below was checked against the English language files
([src/lang/en/net.js](src/lang/en/net.js), [world.js](src/lang/en/world.js),
[lobby.js](src/lang/en/lobby.js), [clans.js](src/lang/en/clans.js)). "Lang" is ✓ when the key has an
English string.

### 5.1 `refused.*`: join, resume and world

| Key | Args | Emitted by | Lang |
|---|---|---|---|
| `refused.admin` | | admin socket `create`/`resume`/unwatchable `join` | ✓ |
| `refused.archive` | | seat hand-over or wake with no usable archive | ✓ |
| `refused.badSeat` | `seat` | `resume` | ✓ |
| `refused.clanmate` | | join (attack on a clanmate's maze) | ✓ |
| `refused.codeTaken` | | create (conquest code in use; moved record still played) | ✓ |
| `refused.cool` | `ms` | join / resume into an owned room within `ATTACK_COOL` | ✓ |
| `refused.ended` | `code` | join to a room closed less than `PAC_ENDED_MS` ago | ✓ |
| `refused.fee` | | join with `via.fee` ≠ the current fee | ✓ |
| `refused.funds` | | join: the wallet cannot pay the transit fee | ✓ |
| `refused.noId` | | join, create, resume or `home` without a CID | ✓ |
| `refused.noMap` | `map` | join, create, wake or hand-over with an unknown map | ✓ |
| `refused.noRound` | `code` | `resume` with no running round | ✓ |
| `refused.private` | | a foreign CID to a private room or a `MAZE-` code | ✓ |
| `refused.proto` | | the proto gate | ✓ |
| `refused.rules` | | the rules gate; `resume` or admin watch rules mismatch | ✓ |
| `refused.seatGone` | `seat` | `resume` to a freed seat | ✓ |
| `refused.seatTaken` | `seat` | `resume` to a seat held by a live socket | ✓ |
| `refused.via` | | join through an invalid portal | ✓ |
| `refused.worldOpts` | | create with invalid `worldOpts` | ✓ |

### 5.2 `refused.*`: owner settings and economy

| Key | Emitted by | Lang |
|---|---|---|
| `refused.feeOwner`, `refused.feeValue` | `fee` | ✓ |
| `refused.tempoOwner`, `refused.tempoValue`, `refused.tempoWait` (`n`) | `tempo` | ✓ |
| `refused.baitOwner`, `refused.baitAsleep`, `refused.baitCell`, `refused.baitPackFull`, `refused.baitNoItem` | `bait` | ✓ |
| `refused.shopItem`, `refused.shopMax`, `refused.shopFunds` | `buy` | ✓ |
| `refused.marketIn` | `marketIn` | ✓ |
| `refused.marketAway`, `refused.marketItem`, `refused.marketSame`, `refused.marketGive`, `refused.marketMax`, `refused.marketPrice`, `refused.marketFunds` | `swap` | ✓ |
| `refused.marketGuest` | `postCourier` (guests may not post) | ✓ |
| `refused.missionNoPack`, `refused.missionPrice` | `sellMission` | ✓ |
| `refused.missionGone`, `refused.missionOwn`, `refused.missionOwnDest`, `refused.missionHands`, `refused.missionFunds` | `buyMission`, `takeCourier`, `postCourier` | ✓ |
| `refused.courierMax`, `refused.courierDest`, `refused.courierCargo`, `refused.courierReward` | `postCourier` | ✓ |

### 5.3 `clan.*` and `chat.*`

**Refusals:**

- `clan.down`
- `clan.badNick`
- `clan.unknown`
- `clan.noHello`
- `clan.noClan`
- `clan.inClan`
- `clan.noRight`
- `clan.badName`
- `clan.badTag`
- `clan.tagTaken`
- `clan.noFrame`
- `clan.badNotice`
- `clan.badFrame`
- `clan.frameTaken`
- `clan.badFee`
- `clan.badVouch`
- `clan.badDeliveries`
- `clan.badTrial`
- `clan.notMember`
- `clan.badRole`
- `clan.noPlayer`
- `clan.theyInClan`
- `clan.full`
- `clan.tooManyInvites`
- `clan.noInvite`
- `clan.cool`
- `clan.noSuchClan`
- `clan.applied`
- `clan.tooManyApplies`
- `clan.fewDeliveries` (`n`)
- `clan.fewTrial` (`n`)
- `clan.poorFee` (`n`)
- `clan.noApply`
- `clan.needVouch`
- `clan.theyPoor`
- `clan.noVouch`
- `clan.vouched`
- `clan.badAmount`
- `clan.poor`
- `clan.vaultLow`
- `clan.askOpen`
- `clan.noAsk`
- `clan.storeNone`
- `clan.storeBusy`
- `clan.storeFull`
- `clan.storeNoRoom`
- `clan.noItem`
- `chat.empty`
- `chat.tooFast`

**Events** (`clanEvent.key`):

- `clan.founded`
- `clan.edited`
- `clan.disbanded`
- `clan.newLeader`
- `clan.roleSet`
- `clan.invited`
- `clan.joined`
- `clan.declined`
- `clan.left`
- `clan.kicked`
- `clan.youKicked`
- `clan.deposited`
- `clan.paid`
- `clan.asked`
- `clan.askRefused`
- `clan.feeCut`
- `clan.applyIn`
- `clan.applyRefused`
- `clan.youRefused`
- `clan.entryPaid`
- `clan.vouchFor`
- `clan.stored`
- `clan.tookItem`
- `clan.askedItem`
- `clan.itemRefused`

All of these are present in [src/lang/en/clans.js](src/lang/en/clans.js).

### 5.4 Other keys

| Key | Where | Lang |
|---|---|---|
| `outcome.mismatch` | `{t:"desync", key}` | ✓ ([net.js](src/lang/en/net.js)) |
| `snapRefused.why` values | `"not steward"`, `"too big"`, `"mismatch"`, `"unverified"`, `"base"`: plain strings, **not** i18n keys | n/a |
| `admin.why` values | `off`, `busy`, `wait`, `bad`. The admin page maps them to `admin.refused.login` ([src/app/admin/model.js](src/app/admin/model.js)). | via the admin page |

The lang files define `admin.refused.login` and `admin.refused.other` (in [src/lang/en/admin.js](src/lang/en/admin.js)), but the relay
never sends them. The admin page derives them itself from `admin.why`.

---

## 6. Limits and quotas

### 6.1 Protocol limits

All in [server/config/relay-limits.cjs](server/config/relay-limits.cjs):

| Constant | Value | Applies to |
|---|---|---|
| `PROTO` | 1 | The required `proto` (§1.3) |
| `WORLD_OPTS_MAX` | 1024 B | `create.worldOpts` |
| `CMD_MAX` | 1024 B | Raw size of `X`, `XC`, `O`, `K` |
| `X_HORIZON` | 40 ticks (2 s) | How far ahead of the seat's frontier an `X` may be stamped |
| `X_PER_TICK` | 4 | `X` per seat per tick |
| `TOP_JUMP` | 40 ticks | The largest frontier advance from one `I`/`F` |
| `SNAP_MAX` | 65,536 chars | `JSON.stringify(snap.data).length` |
| `XC_TTL` | 2000 ms | An owner command's time to find a carrier (live time only) |
| `O_WAIT` | 2000 ms | Outcome and snapshot judgement wait; the stall threshold |
| `O_LAG` | 10 ticks | Outcome lag allowance |
| `O_AHEAD` | 40 ticks | The farthest an `O` may run ahead of the lowest frontier |
| `O_POLL` | 200 ms | Re-check of open outcome reports |
| `SWAP_MS` | 5000 ms | The swap guard after a siege hand-over |
| `HREC_MAX` | 256 ticks | `H`/`O` hashes kept per room |
| `SLEEP_MAX` | 64 | Sleeping rooms (the oldest is closed) |
| `PAUSE_KEEP_MS` | 2000 ms | The client's pause keep-alive interval |
| `ADMIN_WAIT_MS` | 2000 ms | Between admin login tries on one socket |
| `ADMIN_TRIES` | 5 | Wrong admin passwords before the socket closes |
| `ADMIN_LIST_MS` | 1000 ms | Admin room list and map period |
| `HOLD_MS` | 60,000 ms | The longest common pause |
| `PEER_PAUSE_MS` | 4000 ms | How long one `p` holds the peers |
| `TICK_MS` | 50 ms | One tick |
| `DLY` | 3 | Input delay `D` (ticks) |
| `TAIL` | 8 | Codes in one `I` frame |
| `ID_MAX` | 40 | CID length |
| `RELAY_ONLY` | `portalIn`, `pkgPlace`, `pkgDrop`, `pkgClear`, `carry`, `kit`, `give`, `tempo`, `baitSet`, `baitClear`, `packTake` | Command kinds that only the relay may stamp. A client `X`/`XC` with one of them is dropped. |

### 6.2 Identity, account and admin numbers

All in [src/config/relay-numbers.cjs](src/config/relay-numbers.cjs):

| Constant | Value | Applies to |
|---|---|---|
| `GUEST_ID_BYTES` | 16 | Random bytes in a guest id |
| `ACCOUNT_TICKET_MS` | 43,200,000 (12 h) | Account ticket life |
| `TAB_MAX` | 64 | `ident.tab`, `auth.tab` |
| `KEY_MAX` | 200 | `ident.key` |
| `TOKEN_MAX` | 4096 | `auth.token` |
| `IDENT_PER_MIN` | 30 | New guests per client address per minute (HTTP and WS combined) |
| `AUTH_PER_MIN` | 10 | `auth` per socket per minute |
| `CLOSE_ELSEWHERE` | 4001 | The close code of an evicted tab |
| `ADMIN_FAIL_FREE` | 5 | Wrong passwords per address before the backoff |
| `ADMIN_BACKOFF_MS` / `ADMIN_BACKOFF_MAX_MS` | 2000 / 3,600,000 | The per-address backoff (doubling) |
| `ADMIN_GLOBAL_PER_MIN` / `ADMIN_GLOBAL_LOCK_MS` | 30 / 300,000 | The global admin lock |
| `ADMIN_FORGET_MS` | 86,400,000 | Per-address failure memory |
| `REPORT_OPEN_MAX` | 256 | Open `K` reports per room |
| `SHOP_BUY_MAX` | 9 | `buy.n` |
| `COOL_MIN` / `COOL_MAX` | 20 / 6000 ticks | Old-page `coolTicks` |
| `HOME_MAX` | 1024 | Home records kept |
| `EXPORT_PAGE_MAX` | 1000 | The `/export` page size cap |
| `HISTORY_KEEP` / `ACHIEVEMENTS_KEEP` | 200 / 500 | Profile lists |
| `MISSION_HAND_MS` | 10,000 | A carrier's package survives a portal hop this long |

### 6.3 Tunable game and relay numbers

These are set in [src/config/config.json](src/config/config.json) and described in
[src/config/numbers-table.js](src/config/numbers-table.js). A `PAC_*` environment variable
overrides each one, as read in [net-server.js](net-server.js).

| Constant | Default | Env | Meaning |
|---|---|---|---|
| `ATTACK_COOL` | 0 ms | `PAC_ATTACK_COOL` | The wait before the same maze can be attacked again |
| `RESUME_MS` | 15,000 ms | `PAC_RESUME_MS` | How long a vanished seat waits |
| `AWAY_MS` | = `RESUME_MS` | `PAC_AWAY_MS` | Away cut |
| `LAG_CUT` | 1000 ms | `PAC_LAG_CUT` | A seat that holds the others back this long is cut |
| `PAUSE_HOLD` | 10,000 ms | `PAC_PAUSE_HOLD` | The longest pause one hidden client may hold |
| `XC_HOLD` | 60,000 ms | `PAC_XC_HOLD` | A carrier's hold on an owner command |
| `VACATE_MS` | 0 (never) | `PAC_VACATE_MS` | Owner absence before a square is freed |
| `WORLD_FLUSH_MS` | 2000 ms | `PAC_WORLD_FLUSH_MS` | World persistence period |
| `TRANSIT_FEE` | 10 points | `PAC_TRANSIT_FEE` | The default transit fee |
| `WALLET_EARN_MAX` | 100,000 points | | The cap on one `earned` |
| `TEMPO_COOLDOWN` | 20,000 ms | | Between two tempo changes of one maze |
| `MARKET_FEE_PCT` | 10 % | | Swap fee |
| `MARKET_COURIER_MAX` | 3 | | Open couriers per player |

### 6.4 Relay process limits

All read in [net-server.js](net-server.js):

| Constant | Default | Env |
|---|---|---|
| `MAXN` (seats per room) | 16 | `PAC_N` |
| `LOG_MAX` (log frames per room) | 400 | `PAC_LOG` |
| `ARCH_MAX` (closed rooms archived) | 100 | `PAC_ARCH` |
| `ARCH_BYTES` (archive byte cap) | 4,000,000 | `PAC_ARCH_BYTES` |
| `DEAD_MAX_MS` (`leave.dead` cap) | 10,000 | |
| `LINK_MS` (one-way link budget) | 700 | `PAC_LINK_MS` |
| `MARGIN` (BACK reserve, ticks) | `ceil(2·LINK_MS/TICK_MS)+1` = 29 | `PAC_MARGIN` |
| `STALE_MS` | 3000 | `PAC_STALE_MS` |
| `ENDED_MS` | 60,000 | `PAC_ENDED_MS` |
| `LOBBY_MS` | 0 (start at once) | `PAC_LOBBY` |

### 6.5 Clan limits

All in [src/config/clans.json](src/config/clans.json):

| Key | Value |
|---|---|
| `maxMembers` | 8 |
| `fullMin` | 2 |
| `name` | 3–24 chars |
| `tag` | 2–4 chars, `[A-Z0-9]` |
| `noticeMax` | 200 |
| `inviteTtlMs` | 86,400,000 |
| `invitesMax` | 10 |
| `applyTtl` | 24 h |
| `appliesMax` | 20 |
| `rejoinCoolMs` | 3,600,000 |
| `ledgerKeep` | 100 |
| `feeCutPct` | 10 |
| `askTtl` | 24 h |
| `asksMax` | 1 |
| `frames` | 8 colours |
| `entryFeeMax` | 5000 |
| `deliveriesMax` | 50 |
| `trialMax` | 20 |
| `storeMax` | 30 |
| `vouchesNeed` | 1 |
| `historyKeep` | 10 |
| `nickMax` | 20 |
| `chat.lineMax` | 200 |
| `chat.keep` | 100 |
| `chat.minGapMs` | 1000 |

### 6.6 HTTP limits

| Limit | Value | Where |
|---|---|---|
| nginx zone `http` | 10 r/s per address, burst 40 | [deploy/limits.env](deploy/limits.env) (`RATE_HTTP`, `BURST_HTTP`) |
| nginx zone `ident` | 30 r/m per address, burst 10 | `RATE_IDENT`, `BURST_IDENT` |
| WebSocket idle timeout | 3600 s | `WS_TIMEOUT` |
| `/client-log` body | 4096 bytes; 300 chars per line | [server/http/client-log.cjs](server/http/client-log.cjs) |

---

## 7. Versioning and compatibility

- **One protocol version.** `PROTO = 1`. A client with a plugin set, `worldOpts` or `rules` must
  send `proto: 1`. A different `proto` is always refused (`refused.proto`). A missing `proto` is
  accepted only on the classic wire: a room with no rules, plugins or `worldOpts`, used by the old
  page.
- **Rules hash.** The relay hashes its plugin and rules set. A client must present the same hash
  (`rules`). A room keeps the hash it was created with, so a client built against other rules
  cannot join it (`refused.rules`).
- **No negotiation.** The relay never downgrades or adapts. A mismatch is a hard refusal, and the
  client must reload a matching build. Static assets are content-stamped (§2.9), so a reload always
  fetches a consistent build.
- **Additive fields.** Clients must ignore fields they do not know. Relay replies gain optional
  fields over time (for example `owned`, `mode`, `resumeAt` and `frame`). Clients must also ignore
  unknown `t` values.
- **Named contract changes.** A change that breaks the wire is made as a named contract change in
  the relay code, for example "net §6.2, named contract change", when `X` became allowed from any
  seat. It ships with the matching client in the same build. Server and client are deployed
  together, and a redeploy restarts the relay, which ends live rooms.
- **Relay-only command kinds.** The `RELAY_ONLY` set (§6.1) is part of the contract. It mirrors
  `RELAY_ONLY` in [src/adapters/net-relay/relay-net.js](src/adapters/net-relay/relay-net.js).
  Adding a kind to it is a breaking change for any client that stamps that kind itself.
- **Stability of internal routes.** `/debug`, `/drop`, `/export` and `/client-log` are internal and
  carry no compatibility promise. `/debug` uses Bulgarian keys.
