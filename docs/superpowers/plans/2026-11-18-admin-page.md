# Admin Page (read-only) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A password-protected `admin.html` that shows the game numbers, the relay's own numbers, every map drawn whole, and every live room, with one room watched live on the whole map; `/debug` and `/drop` locked with the same password.

**Architecture:** The relay gets an admin login over the WebSocket (`{t:"admin", pass}`), an admin room list pushed to logged-in admin sockets, and an admin watch path: the existing watcher path with the private-room check skipped, no seat ever, plus a seat-names message. HTTP `/debug` and `/drop` need HTTP Basic with the same password unless `PAC_DEBUG_OPEN=1`. The page is MVC in `src/app/admin/`, reuses the core, `createRelayNet` (new `admin` option) and `createLoop` (watcher, commander view = sees all ghosts), and a new whole-map Canvas renderer that implements the same render port as `createCanvas2D`.

**Tech Stack:** Node (CommonJS relay `net-server.js`, `ws`), browser ES modules, Canvas2D, `node --test`, Playwright (Python) for the one browser check.

**Spec:** `docs/superpowers/specs/2026-11-18-admin-page-design.md` (approved 18 Nov, commit 7e4ee44).

## Global Constraints

- Repo `~/projects/pacman-conquest`, branch `conquest-a`, local commits only, never push. Each commit ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Do not start/stop/touch the owner's relays on :8766 and :8776. Tests use their own ports.
- `_v9-work/` is read/run only. `pacman-core.js` is not modified.
- No HTML in JS: markup lives in `admin.html` (`<template>` elements); JS clones and fills. MVC + ports/adapters; dispatch tables instead of nested `if`.
- Every human-visible text is English through `src/lang/en.js` keys (`admin.*`); `t(key, args)`.
- No localStorage, sessionStorage or cookies. The password lives only in page memory and is never put in a URL.
- The core (`src/core`) stays pure and does not know about the admin; the world hash, golden files and `sessionHash` do not change.
- Password: env `PAC_ADMIN_PASS`. Missing or empty = admin off (login always refused with `why:"off"`; `/debug` and `/drop` answer 401 to everyone unless `PAC_DEBUG_OPEN=1`). No default password.
- `PAC_DEBUG_OPEN=1` leaves `/debug` and `/drop` open exactly as today; every test/probe launcher that starts its own relay sets it. Every existing gate stays green without editing `_v9-work/`; if one cannot, stop and ask.
- Relay protocol limits (not game numbers, stay in `net-server.js` as named constants): `ADMIN_WAIT_MS = 2000` (a socket's next login attempt after a wrong one is refused with `why:"wait"`), `ADMIN_TRIES = 5` (the 5th wrong attempt closes the socket), `ADMIN_LIST_MS = 1000` (room list push interval).
- An admin socket never takes a seat, never becomes steward/owner, never counts as live, never triggers `alertOwner`, an attack cooldown or `seatsChanged`, and carries no player id (CID).
- Nothing the players receive changes because an admin is watching.
- Tests: `node --test test-b0/` must pass; at the end also `PAC_DEBUG_OPEN=1 bash _v9-work/checkall.sh` (known reds only), `test-b0/test-siege.py`, `test-b0/test-b0-owned.py`, and the new `test-b0/test-admin.py`.

## Review Focus

1. An admin socket that sends `join` without `watch`, or `create`, or `start`, or `resume`: it must never get a seat or create a room — refused `refused.admin`. (Task 4 test.)
2. A wrong password, then the right one after `ADMIN_WAIT_MS` on the same socket → logged in; the right one before the wait → `why:"wait"`. (Task 1 test.)
3. A relay started without `PAC_ADMIN_PASS` and without `PAC_DEBUG_OPEN`: login refused `off`, `/debug` 401 even with any Basic header. (Tasks 1 and 2 tests.)
4. Watching a room on a non-default map (`weave-50x70`): the admin page loads that map before joining, and the drawing matches. (Task 7 test + Task 8 browser check.)
5. The watched room is closed or killed while watching: the page shows `admin.roomGone` and goes back to the list; no exception. (Task 7 test.)

---

### Task 1: Admin login on the relay

**Files:**
- Create: `relay-admin.cjs` (pure helpers, CommonJS, next to `net-server.js`)
- Modify: `net-server.js` (connection handler near line 1784; constants block near line 207)
- Test: `test-b0/admin-relay.test.mjs`

**Interfaces:**
- Produces (`relay-admin.cjs`, `module.exports`):
  - `passOk(given: unknown, real: string) -> boolean` — false when `real` is empty or `given` is not a string; constant-time compare via `crypto.timingSafeEqual` over SHA-256 digests of both.
  - `basicPass(authHeader: string|undefined) -> string|null` — the password part of `Basic base64(user:pass)` (user ignored); null if absent/malformed.
  - `relayNumbers(c: {ATTACK_COOL_MS, RESUME_MS, AWAY_MS, LAG_CUT, XC_HOLD_MS}) -> {attackCoolMs, resumeMs, awayMs, lagCut, xcHoldMs}`.
- Produces (wire): client `{t:"admin", pass}` → relay `{t:"admin", ok:true, relay: relayNumbers(...)}` or `{t:"admin", ok:false, why:"off"|"bad"|"wait"}`; on success `ws.admin = true`, `ws.cid` stays/cleared to `""` (an admin socket never has a CID, even if a message carried `id`).
- Test helper exported from the test file's local scope only: `startRelay(port, env) -> {proc, stop()}` (copy the pattern of `test-b0/steward.test.mjs:46`).

- [ ] **Step 1: Write failing tests** in `test-b0/admin-relay.test.mjs`:
  - unit: `passOk("x","")===false`, `passOk("abc","abc")===true`, `passOk("abd","abc")===false`, `passOk(1,"1")===false`; `basicPass("Basic " + btoa("admin:s3"))==="s3"`, `basicPass("Bearer x")===null`, `basicPass(undefined)===null`.
  - relay with `PAC_ADMIN_PASS=s3cret`: right pass → `ok:true`, `relay.attackCoolMs` equals the relay's default `DEFAULTS.ATTACK_COOL` (from `src/config/numbers.js`), with `PAC_ATTACK_COOL=1234` env → `1234`.
  - wrong → `why:"bad"`; right immediately after → `why:"wait"`; right after 2100 ms → `ok:true`.
  - 5 wrong attempts (waiting 2100 ms between) → socket closed after the 5th.
  - relay without `PAC_ADMIN_PASS` → `why:"off"`.
  - a message `{t:"admin", pass, id:"CID1"}` → after login the socket gets no `home`/`owned` traffic for `CID1` (send `{t:"home"}` → `refused.noId`).
- [ ] **Step 2:** `node --test test-b0/admin-relay.test.mjs` → FAIL (module missing).
- [ ] **Step 3:** Implement `relay-admin.cjs`; in `net-server.js` read `PAC_ADMIN_PASS` once at load, add the three constants, and handle `m.t === "admin"` first in the message handler (before the `id` → `ws.cid` line takes effect for admin sockets: an admin socket's `ws.cid` is forced `""` and later `id` fields are ignored). Per-socket `ws.adminBad` (count) and `ws.adminAt` (time of last wrong).
- [ ] **Step 4:** test passes; `node --test test-b0/` all pass.
- [ ] **Step 5:** Commit `relay: admin login (PAC_ADMIN_PASS), relay numbers reply`.

### Task 2: Lock `/debug` and `/drop`

**Files:**
- Modify: `net-server.js:560` (the `/debug`/`/drop` branch)
- Modify every launcher outside `_v9-work/` that starts its own relay so it passes `PAC_DEBUG_OPEN=1`. Find them with `grep -ln "net-server" test-b0/* *.py *.js` (today: the `spawn(... env: {...})` in `test-b0/*.test.mjs`, the `test-b0/*.py` and root `test-*.py` launchers, `smoke-create.py`, `test-lan4.py`). In-process users of `require("./net-server.js").startServer` (`test-net.js`, `test-hydrate-net.js`, `test-rooms.js` if it does) set `process.env.PAC_DEBUG_OPEN = "1"` before the call. Launchers that only hit an already-running relay are left alone unless they read `/debug`/`/drop`.
- Modify `probe.js` (it talks to a running relay): send `Authorization: Basic` built from env `PAC_ADMIN_PASS` when set.
- Test: `test-b0/admin-relay.test.mjs` (add cases)

**Interfaces:**
- Consumes: `basicPass`, `passOk` (Task 1).
- Produces: `debugOpen(env) -> boolean` in `relay-admin.cjs` (`env.PAC_DEBUG_OPEN === "1"`).

- [ ] **Step 1: Failing tests:** relay with `PAC_ADMIN_PASS=s3cret`, no `PAC_DEBUG_OPEN`: `GET /debug` → 401 with header `WWW-Authenticate: Basic realm="pac-admin"`; with Basic `x:wrong` → 401; with Basic `x:s3cret` → 200 JSON; `GET /drop?...` same gate. Relay without `PAC_ADMIN_PASS` and without `PAC_DEBUG_OPEN`: Basic anything → 401. Relay with `PAC_DEBUG_OPEN=1`: no header → 200. `/rooms` stays open in all three.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** implement the gate at the top of the `/debug`/`/drop` branch; read `PAC_DEBUG_OPEN` at `startServer` time (so in-process tests that set env before the call work).
- [ ] **Step 4:** update the launchers listed above; `node --test test-b0/` all pass; `PAC_DEBUG_OPEN=1 bash _v9-work/checkall.sh` — same result as before this task (record the before/after summary lines in the report). `_v9-work` files untouched (`git status _v9-work` shows no tracked change). If a `_v9-work` script talks to an already-running relay on :8766 and needs `/debug`, report it and stop — do not change it.
- [ ] **Step 5:** Commit `relay: /debug and /drop need the admin password unless PAC_DEBUG_OPEN=1`.

### Task 3: Admin room list

**Files:**
- Modify: `relay-admin.cjs`, `net-server.js`
- Test: `test-b0/admin-relay.test.mjs`

**Interfaces:**
- Produces (`relay-admin.cjs`): `adminRow(r, h) -> {code, map, kind, mode, players, N, state, watchable, why?, owner?}` where `h` gives what the relay already computes (`live(r)`, `ownedLabel(r)`): `kind` ∈ `"room"|"maze"|"owned"`, `state` ∈ `"running"|"waiting"|"asleep"`, `watchable` true only for running or asleep rooms with `r.rules` equal to the relay's standard rules hex (`rulesHexOf(STD set)`); otherwise `why` ∈ `"notStarted"|"oldPage"|"testRules"`. No CID or `cidTag` in a row; `owner` is the owned maze's label only.
- Produces (wire): relay → logged-in admin socket that has not joined a room: `{t:"adminRooms", rooms:[adminRow...]}` right after login and every `ADMIN_LIST_MS`; stops when the socket closes or joins.

- [ ] **Step 1: Failing tests:** with an admin socket logged in: a classic room created by a player (rules = std) appears `state:"waiting", watchable:false, why:"notStarted"`, after `start` → `running, watchable:true`; a private 1-seat conquest maze (`create` with `conquest:true`) appears with `kind:"maze"` (it is absent from `/rooms`); a room created without `rules` → `why:"oldPage"`; rows carry no key `cid`/`creator`/`owner` CID values (assert `JSON.stringify(rows)` does not contain the player's id string).
- [ ] **Step 2–4:** fail → implement (one interval timer per relay iterating admin sockets, cleared in the server's close) → pass; `node --test test-b0/` green.
- [ ] **Step 5:** Commit `relay: admin room list`.

### Task 4: Admin watch and seat names

**Files:**
- Modify: `net-server.js` (`join`/`create` handler from line 1818; `foreign` 1428; MAZE-code check ~1939; `seatsChanged` 734; `start`/`resume`/`leave`/`X`/`XC` handlers)
- Test: `test-b0/admin-relay.test.mjs`

**Interfaces:**
- Consumes: `ws.admin` (Task 1), `adminRow(...).watchable` rule (Task 3).
- Produces (wire): an admin socket's `join` must carry `watch:true` and the room must be watchable; otherwise `{t:"C", refused:true, key:"refused.admin"}` (use the existing `refuseC` key shape). On success it gets exactly what a watcher gets today (bundle / frozen snap + `steward` line), then `{t:"names", names: [string|null per seat]}` (seat label from `r.seatNick`/the seat socket's `nick`, null for an empty seat), re-sent on every `seatsChanged` and seat give/leave. `create`, `start`, `resume`, `X`, `XC`, `leave` from an admin socket are ignored or refused `refused.admin`; it is never put in `r.players`.
- The private checks (`foreign(r, ws)`, the `MAZE-` code refusal) are skipped only when `ws.admin`.

- [ ] **Step 1: Failing tests:**
  - admin watches a running classic room: gets the bundle and `names` with the player's nick; `/rooms` `players` count unchanged.
  - admin watches a private 1-seat conquest maze (by its `MAZE-…` code): gets the bundle; a non-admin socket doing the same is still refused `refused.private` (unchanged).
  - admin watches an asleep owned maze: gets the frozen snap; the room stays asleep (no `wake` logged / `/debug` shows `sleeping:true`, using `PAC_DEBUG_OPEN=1`).
  - admin `join` without `watch`, and admin `create` → `refused.admin`; no room created.
  - **players see nothing:** two runs of the same scripted 1-player room (same seed, same inputs), one with an admin watcher joined at tick ~20, one without: the sequence of message types and payloads the player socket receives is identical, except timing (compare the list of `JSON` messages with `t` in `I,F,steward,C,snap,owned,alert`).
  - a second player joining changes `names` on the admin socket.
- [ ] **Step 2–4:** fail → implement → pass; `node --test test-b0/` green.
- [ ] **Step 5:** Commit `relay: admin watch (private rooms too, never a seat) and seat names`.

### Task 5: Admin page shell, login, numbers

**Files:**
- Create: `admin.html` (layout, `<template>`s for: login form, number row, number group, relay-number row, map card, room row; a `<canvas>` for the watched room), `src/app/admin/main.js` (controller wiring), `src/app/admin/model.js` (pure), `src/app/admin/view.js` (DOM fill from templates), `src/adapters/net-relay/admin-socket.js` (`openAdmin`)
- Modify: `src/lang/en.js` (`admin.*` keys), `src/lang/bg.js` only if `test-b0/lang.test.mjs` requires parity
- Test: `test-b0/admin-model.test.mjs`

**Interfaces:**
- Consumes: `NUMBERS` and `CONFIG` exports of `src/config/numbers.js` (if `NUMBERS` entries are not exported with `at`, `unit`, `min`, `max`, `note`, export them read-only — no value change); wire `{t:"admin"}`, `{t:"adminRooms"}` (Tasks 1, 3).
- Produces:
  - `model.js`: `numberGroups(config, numbers) -> [{group, rows:[{name, path, value, unit, note, min, max}]}]` — groups by the first segment of `at`, in `config.json` key order; `value` is the owner-unit value read at `at` from `config`; `relayRows(relay) -> [{key, value, unit}]` with `key` = `admin.relay.<field>`.
  - `admin-socket.js`: `openAdmin({url, pass, onRooms(rows), onClose(why)}) -> Promise<{relay, close()}>` — rejects with `why` (`off|bad|wait`).
  - Screens: login (password field, `admin.login.*` texts, refusal shown via `admin.why.<why>`), then main: sections `numbers`, `relay`, `maps`, `rooms`.
- [ ] **Step 1: Failing tests:** `numberGroups` on the real `config.json`: the group list starts `hero`, includes `siege` with a row `name:"NEED_PCT", value:75`; every `NUMBERS` entry appears exactly once; `relayRows({attackCoolMs:30000,...})` gives 5 rows in a fixed order.
- [ ] **Step 2–4:** fail → implement → pass; open `admin.html` served by a test relay (`PAC_DEBUG_OPEN=1 PAC_ADMIN_PASS=x PAC_PORT=8799 node net-server.js`, then stop it) and confirm by hand that wrong/right login and the two number sections render — note it in the report.
- [ ] **Step 5:** Commit `admin page: login, game numbers, relay numbers`.

### Task 6: Whole-map renderer and the maps section

**Files:**
- Create: `src/adapters/render-canvas2d/whole.js`, `src/app/admin/maps.js`
- Modify: `admin.html`, `src/app/admin/main.js`, `src/lang/en.js`
- Test: `test-b0/admin-maps.test.mjs`

**Interfaces:**
- Consumes: `Core.createWorld`, `buildView(world, 0, {commander:true})`, map files via `fetch("mazes/<file>")` and `src/config/maps.json` (`default`, `aliases`, `legend`).
- Produces:
  - `createWholeMap(opts:{canvas, assets}) -> {mount, frame(view, tick), dispose, toScreen, toWorld, setNames(names)}` — the same port as `createCanvas2D` (so `createLoop` can drive it); fits the whole maze in the canvas (cell = floor(min(w/cols, h/rows))); draws walls, dots, energizers, towers with owner colour, portals, the ghost house, hero start cells and energizer spawn cells (map cards), ghosts (every ghost in `view.ghosts`), heroes as coloured discs with `names[i] || "P"+(i+1)`, bombs/flames as today's simple shapes; a legend is HTML in `admin.html`, not drawn.
  - `maps.js`: `mapFacts(world) -> {cols, rows, towers, portals, dots, energizerCells, heroSeats}` (pure; counts from the world built from the map); `loadMaps(fetchFn) -> Promise<[{name, file, aliases, isDefault, layout}]>`.
- [ ] **Step 1: Failing tests:** `mapFacts` for `pacman-28x31` gives `cols:28, rows:31` and `towers`/`portals`/`dots` equal to counts taken directly from the map text by the legend in `maps.json`; same for `weave-50x70`; `loadMaps` with a fake `fetchFn` returns both maps, exactly one `isDefault`.
- [ ] **Step 2–4:** fail → implement → pass. Maps section: one card per map (canvas drawn once with `frame(buildView(...))`, facts, aliases, default mark).
- [ ] **Step 5:** Commit `admin page: whole-map renderer and maps section`.

### Task 7: Rooms list and live watching

**Files:**
- Modify: `src/adapters/net-relay/relay-net.js` (new option `admin: string` — sends `{t:"admin", pass}` before `join`, sends no `id`, waits for `ok`; handles `{t:"names"}` → `o.onNames(names)`), `src/app/admin/main.js`, `src/app/admin/view.js`, `admin.html`, `src/lang/en.js`
- Test: `test-b0/admin-watch.test.mjs`

**Interfaces:**
- Consumes: `openAdmin` rows (Task 5), `createWholeMap` + `loadMaps` (Task 6), `createLoop` from `src/app/loop.js` with `inputs: []`, `hooks: {commander: () => true}` (the commander view = all ghosts; no panel), `room: {code, opts:{watch:true, map, nick:""}}`, `createRelayNet({url, id:"", admin: pass, rulesHex, plugins, onNames})`.
- Produces: rooms section = table of `adminRow`s (refreshed on each push; a non-watchable row shows `admin.why.<why>` and is not clickable); clicking a watchable row closes the current watch (loop `dispose` + net close) and opens the new one on its map (`loadMaps` layout → `makeWorld` with `{layout}`); room gone / refused → `admin.roomGone` or `admin.refused.<key>` message (`admin.refused.rules` says the page is old: "reload the page") and back to the list.
- [ ] **Step 1: Failing tests** (Node, real relay on a test port with `PAC_ADMIN_PASS`): a pure controller function `pickRoom(state, row) -> {action:"watch"|"none", map}` — `none` for non-watchable rows, `watch` with the row's map otherwise; `relay-net` with `admin` option against a relay: sends `admin` first and no `id` (inspect the relay's `/debug` with `PAC_DEBUG_OPEN=1`: the watcher has no cid tag), receives `names`; killing the room (`/drop`) makes the admin net report closed → controller state `{view:"list", note:"admin.roomGone"}`.
- [ ] **Step 2–4:** fail → implement → pass; `node --test test-b0/` green.
- [ ] **Step 5:** Commit `admin page: live rooms and watching one room`.

### Task 8: Browser check and docs

**Files:**
- Create: `test-b0/test-admin.py` (run via `_v9-work/pw.py` like `test-siege.py`)
- Modify: `docs/superpowers/2026-11-17-next-session-guide.md` (item 5в: done as read-only; the owner must restart :8766/:8776 with `PAC_ADMIN_PASS=<password>`; how to open `/admin.html` and `/debug`)

- [ ] **Step 1:** Write `test-admin.py`: start a relay on its own port with `PAC_ADMIN_PASS=t3st` and `PAC_DEBUG_OPEN=1`; tab A plays a room on `weave-50x70` (`index.html?maze=weave...` create + start); tab B opens `admin.html`: wrong pass → refusal text visible; right pass → the numbers table has a `NEED_PCT` row with 75, the relay section has 5 rows, two map cards; A's room is listed as running and watchable; click it → within 5 s the canvas has drawn (a pixel sample differs from the background) and the names list shows A's nick; A leaves → B shows the room-gone note within 15 s.
- [ ] **Step 2:** `PAC_PAGE=admin.html ~/projects/.venvs/playwright/bin/python -I _v9-work/pw.py test-b0/test-admin.py` → green 3/3 runs.
- [ ] **Step 3:** Full gates: `node --test test-b0/`; `PAC_DEBUG_OPEN=1 bash _v9-work/checkall.sh` (known reds only, same as before Task 1); `test-b0/test-siege.py`; `test-b0/test-b0-owned.py`; golden unchanged (`git status test-b0/golden tools/golden` clean).
- [ ] **Step 4:** Update the guide.
- [ ] **Step 5:** Commit `admin page: browser check, guide`.
