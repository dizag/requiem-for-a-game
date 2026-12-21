# Players tab and Google-only admin login — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The admin page has a new Players tab. It shows who plays now and from where (IP, country and city), and every player's visits: who, when and for how long, kept forever. It can stop a troublemaker with a ban, either "player only" or "player + IP". The admin page logs in with Google only, and only when the signed-in e-mail is `PAC_ADMIN_EMAIL`. A player's nickname is kept on the server, and the first Google login seeds it from the Google first name.

**Architecture:** This is hexagonal, with one responsibility per small file.
- New ports:
  - `GeoPort` (DB-IP adapter plus a fake);
  - three player records (directory, visits, bans), each with a Firestore, file and memory adapter, in the `clan-record.cjs` style;
  - `AdminIdentity`, a small class that answers "is this verified token the owner?".
- New services:
  - `NickBook`/`NickDesk` (the nickname);
  - `VisitTracker` (the start and end of each visit);
  - `PlayerDirectory` (one row per player);
  - `BanBook`/`BanGate` (bans and where they are enforced);
  - `AdminPlayersDesk` (the four admin messages).
- They talk through the existing `RelayEvents` bus and injected hooks.
- `net-server.js` only wires them, through a new `server/compose/players-side.cjs`.
- The client admin page gets a Google login and a Players section. The markup lives in `admin.html` `<template>`s, and the texts in `src/lang/en/admin.js`.

**Tech Stack:**
- Server: Node 24, CommonJS (`server/**/*.cjs`, as the whole `server/` tree and `net-server.js` use `require`, with `package.json` `"type":"commonjs"`).
- Browser: ES modules (`src/**`).
- Tests: `node:test` in `test-b0/`.
- Dependencies: `firebase-admin` 14.5.1 (already there) and the new **`mmdb-lib` pinned to exactly `3.0.5`**.

**Spec:** `docs/superpowers/specs/2026-12-21-players-admin-design.md`

## Global Constraints

- **Paths and git.** Work only in `~/projects/game-requiem`. Every shell command starts with `cd ~/projects/game-requiem;`. Commit with `git add <named files>` only; never use `git add -A` and never use `git stash`. The commit trailer is `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do **not** deploy and do not run `deploy/dev-up.sh`: a redeploy throws the live player out of the room.
- **Hexagonal + SOLID.** Every module, function and class has one responsibility. Code is open for extension and closed for modification: new admin messages and export sections are added to **tables** (`more`, `exports`), not to branches. Depend on ports. Keep interfaces small. Use dispatch tables or refusal arrays, never nested `if`. Do not create god files. `net-server.js` only gains wiring lines.
- **Server code stays `.cjs`.** The `server/` tree, `relay-*.cjs` and `net-server.js` are CommonJS and the package type is `commonjs`. A mixed ESM island inside `server/` would need dynamic `import()` at every seam. New browser files are ESM.
- **No HTML in JS.** All markup lives in `<template>`s in `admin.html` / `index.html`; the JS only clones templates and fills `textContent` / `dataset`.
- **Texts.** Admin texts are keys in `src/lang/en/admin.js`. A player-facing text goes in `src/lang/en/*.js` **and** `src/lang/bg.js`, because `KEYS` (`src/lang/index.js:11`) covers `en`.
- **Numbers.** Every number lives in `src/config/relay-numbers.cjs` (the frozen `N`; the file ends at line 42). New numbers:
  - `VISIT_GRACE_MS`, `VISITS_PAGE`, `NICK_MAX`, `NICK_PER_MIN`, `BAN_DAYS`, `ADMIN_PLAYERS_MAX`, `PLAYERS_FLUSH_MS`, `GEO_RECHECK_MS`, `STATS_DAYS`, `ADMIN_TOKEN_MAX`.
  - The client reads none of them, except where a task says so through the `adminPlayers` reply.
- **Privacy.**
  - Never log a token, an e-mail, a Google name or a full IP. Logs use `maskIp` from `server/telemetry/client-addr.cjs:9`. A test greps the new modules for `console.log`/`log(` calls that take `ip`, `email` or `token` (Task 12).
  - Never write the admin e-mail into the repo, the plan, the tests or `deploy/.env.example`. Tests use a throwaway `owner@example.test`.
  - `deploy/.env` and `deploy/secrets/` stay local-only.
- **Firestore free tier** (20 000 writes and 50 000 reads per day):
  - Every new Firestore write books the **shared** daily `WriteBudget` (Task 4).
  - Guest writes (a guest's visit or directory row) use kind `"guest"`, so they stop at the `FS_ACCOUNT_RESERVE_PCT` reserve.
  - Account writes use kind `"account"`.
  - A refused guest write is dropped and counted. A refused account write stays queued for the next flush.
- **Do not touch** the game core (`src/core/**`), the lockstep protocol (`X`/`XC`/`O`/`snap` frames) or the golden scenarios (`tools/golden/`).
- **Tests.** Unit tests come first: `node --test test-b0/<file>.test.mjs`. The full `node --test test-b0/` and the golden check run once, in Task 12. `admin-relay.test.mjs` is known to fail with a 404 before this work. Note it in Task 12; do not fix it here.

## Review Focus

1. **Only the owner gets in.** These all get `"bad"`, and the guard's backoff counts them:
   - a valid Google token for another e-mail;
   - the owner's e-mail with `email_verified:false`;
   - an expired token;
   - a token longer than `ADMIN_TOKEN_MAX`.

   An empty `PAC_ADMIN_EMAIL` or no auth port gives `"off"`. A socket that closes while the token is being verified is never made admin. Tests in Task 2.
2. **A visit is one visit.** These cases are covered:
   - Two tabs of one player give two visits.
   - One tab that reconnects within `VISIT_GRACE_MS` stays one visit.
   - A guest who logs in ends the guest visit at the login time and starts an account visit.
   - Relay shutdown ends every open visit with `end = now`.
   - A visit is written exactly once.

   Tests in Task 9.
3. **The guest reserve holds.** When the budget is at the guest cap, a guest visit or directory write is dropped, while an account write still goes through. A refused account write is retried at the next flush and is never lost. Tests in Task 4 and Task 9.
4. **A ban bites everywhere.**
   - A banned pid's ident gets `k:"banned"`.
   - A banned IP's new socket gets `{t:"ident",k:"banned"}` and is closed.
   - A banned IP gets 403 at `POST /ident`.
   - Open sockets of the pid/IP are closed when the ban is made.
   - An expired ban (`until < now`) and a lifted ban do not bite.
   - Lifting keeps the record.

   Tests in Task 10.
5. **No e-mail, token or full IP leaks.**
   - Nothing reaches the logs.
   - No e-mail or Google name reaches another player: the ident/auth replies carry only the player's own nick.
   - `adminPlayers` goes only to an admin socket. The router's `ws.admin` gate already enforces this; the test checks that a non-admin socket's `{t:"adminPlayers"}` is dropped.

   Tests in Task 2, Task 5, Task 11 and Task 12.

---

### Task 1: AuthPort carries e-mail, verified e-mail and first name

**Files:**
- Modify: `server/auth/auth-port.cjs:15-18` (`checkAuthResult`)
- Modify: `server/auth/firebase-auth.cjs:18-22` (`verify`)
- Modify: `server/auth/fake-auth.cjs` (table rows may carry the new fields)
- Test: `test-b0/auth-port.test.mjs` (add cases)

**Interfaces:**
- Produces: `checkAuthResult(r) -> {uid, verified, email, emailVerified, firstName} | null`.
  - `email` is a string, lower-cased and trimmed; `""` when absent.
  - `emailVerified` is `r.emailVerified === true`.
  - `firstName` is the first whitespace-separated word of `r.name`, trimmed and cut to `N.NICK_MAX`; `""` when absent.
  - A non-string `email`/`name` gives `""`. It does **not** make the whole result invalid.
- `FirebaseAuth.verify(token)` fills these from the decoded token:
  - `email: decoded.email`;
  - `emailVerified: decoded.email_verified === true`;
  - `name: decoded.name`.

  `isVerified` is unchanged.
- The header comment of `auth-port.cjs` changes from "email/name dropped" to: "e-mail/name are passed through for the admin check and the nickname seed only; never logged, never sent to a client".

- [ ] **Step 1: Write the failing tests** in `test-b0/auth-port.test.mjs`:
  - `checkAuthResult({uid:"u",verified:true,email:" Owner@Example.TEST ",emailVerified:true,name:"Ana Maria Petrova"})` → `{uid:"u",verified:true,email:"owner@example.test",emailVerified:true,firstName:"Ana"}`;
  - missing email/name → `email:""`, `emailVerified:false`, `firstName:""`;
  - `email: 42` → `email:""` (and the result is not null);
  - a 40-character single-word name → `firstName.length === 20`;
  - `FirebaseAuth` with a fake `auth.verifyIdToken` that resolves `{uid:"u", email:"a@b.test", email_verified:true, name:"Bo X", firebase:{sign_in_provider:"google.com"}}` → the fields above;
  - `verifyIdToken` throws → `null`.
- [ ] **Step 2: Run** `cd ~/projects/game-requiem; node --test test-b0/auth-port.test.mjs`. Expect FAIL (the new fields are missing).
- [ ] **Step 3: Implement.** Write small pure helpers `emailOf(v)` and `firstNameOf(v)` in `auth-port.cjs`; `checkAuthResult` composes them. `NICK_MAX` comes from Task 5's number. Add `NICK_MAX: 20` to `relay-numbers.cjs` now (Task 5 adds the rest).
- [ ] **Step 4: Run** the same test plus `test-b0/account-desk.test.mjs`. Expect PASS: `AccountDesk` only reads `uid`/`verified`.
- [ ] **Step 5: Commit:** `git add server/auth/auth-port.cjs server/auth/firebase-auth.cjs server/auth/fake-auth.cjs src/config/relay-numbers.cjs test-b0/auth-port.test.mjs` with message `Auth port: e-mail, verified e-mail, first name (players-admin T1)`.

---

### Task 2: Admin login on the relay = the owner's verified Google token

**Files:**
- Create: `server/admin/admin-identity.cjs` (`AdminIdentity`)
- Modify: `server/admin/admin-feed.cjs`:
  - `onAdmin` becomes async and token-based;
  - the constructor takes `identity` and `auth` instead of `pass`;
  - new option `more` (an extra message table).
- Modify: `server/compose/admin-side.cjs`, which passes `auth`, `identity` and `more` through.
- Modify: `net-server.js`:
  - after line 114, add `const ADMIN_EMAIL = String(process.env.PAC_ADMIN_EMAIL || "").trim().toLowerCase();`;
  - line 246: `buildAdminSide({ auth: fb && fb.auth, adminEmail: ADMIN_EMAIL, … })`, without `pass:`.

  `ADMIN_PASS` stays only for `HttpRoutes` (line 256): `/export`, `/debug` and `/drop` keep Basic auth.
- Modify: `src/config/relay-numbers.cjs`: `ADMIN_TOKEN_MAX: 4096` (the same value as `TOKEN_MAX`, kept separate so each can be tuned).
- Test: `test-b0/admin-identity.test.mjs` (new), `test-b0/admin-feed.test.mjs` (rewrite the login cases), `test-b0/admin-watch.test.mjs` (the watch join sends `token`).

**Interfaces:**
- `new AdminIdentity({ email })` provides:
  - `.on` (a boolean): `email !== ""`.
  - `.isAdmin(r) -> boolean`: true only when `r` is truthy, `r.emailVerified === true`, and `r.email === email`. The comparison is case-insensitive; both sides are already lower-cased.
- `AdminFeed` constructor: `{ auth, identity, waitMs, tries, listMs, …, guard, more = {} }`.
- `AdminFeed.onAdmin(ws, m): Promise<void>` runs a refusal table in this order:
  1. `!identity.on || !auth` → `"off"`
  2. `ws.room || ws.idx >= 0` → `"busy"`
  3. `ws.adminBusy` (a verify is in flight) → `"wait"`
  4. `now - ws.adminAt < waitMs` → `"wait"`
  5. `guard.blocked(ws.addr)` → `"wait"`
  6. `typeof m.token !== "string" || m.token === "" || m.token.length > ADMIN_TOKEN_MAX` → `"bad"`

  After that it sets `ws.adminBusy = true` and runs `r = await auth.verify(m.token)`, then `ws.adminBusy = false`.
  - If `ws.readyState !== 1`, it returns silently.
  - If `!identity.isAdmin(r)`, it gives `"bad"`: `guard.fail`, `ws.adminAt`, `ws.adminBad++`, and a close at `tries`, the same as today's `"bad"` path.
  - On success it does what it does today: `ws.admin=true`, `ws.cid=""`, `guard.ok`, then the `{t:"admin", ok:true, relay, tune, grow, game}` reply and `adminSend`.
  - The reply on a refusal is unchanged: `{t:"admin", ok:false, why}`.
- `AdminFeed.handles(t)` / `handle(ws, m)` consult `ADMIN_MSG[t] || this.more[t]`. `more` is a `{type: (ws, m) => void}` table. Task 11 fills it.
- `MessageRouter` already routes `t:"admin"` to `admin.onAdmin` (`server/protocol/message-router.cjs`). Check that it does not depend on a synchronous return. If it uses the return value, wrap the call as `Promise.resolve(admin.onAdmin(ws, m)).catch(() => {})`.

- [ ] **Step 1: Write the failing tests.**
  - `admin-identity.test.mjs`:
    - `isAdmin` is true for `{email:"owner@example.test", emailVerified:true}`;
    - it is false for another e-mail, for `emailVerified:false`, for `null`, and for `email:""` with the identity's e-mail `""`;
    - `.on` is false for `""`.
  - `admin-feed.test.mjs`: replace `PASS` with a `FakeAuth` table. Valid token `"tok-owner"` → `{uid:"u1", verified:true, email:"owner@example.test", emailVerified:true}`. Other tokens:
    - `"tok-other"` → another e-mail;
    - `"tok-unver"` → `emailVerified:false`;
    - anything else → `null`.

    Cases:
    - owner → ok;
    - other/unver/null → `"bad"` with `guard.fail` called;
    - five bad tries → closed;
    - token of `ADMIN_TOKEN_MAX + 1` characters → `"bad"` without calling verify;
    - no identity e-mail → `"off"`;
    - no auth → `"off"`;
    - a second `{t:"admin"}` while the first is in flight → `"wait"`;
    - the socket closed during verify → no `ws.admin`, nothing sent;
    - `more` table: `handles("adminPlayers")` is true when `more.adminPlayers` is given;
    - a non-admin socket's `{t:"adminPlayers"}` through the real `MessageRouter` is dropped (Review Focus 5).
  - `admin-watch.test.mjs`: the admin side is built in-process with `buildAdminSide({ auth: new FakeAuth(…), adminEmail: "owner@example.test", … })`. If that test spawns `net-server.js` today, switch the login cases to the in-process build. Do not add a test-only env hook to production code.
- [ ] **Step 2: Run** `cd ~/projects/game-requiem; node --test test-b0/admin-identity.test.mjs test-b0/admin-feed.test.mjs test-b0/admin-watch.test.mjs`. Expect FAIL.
- [ ] **Step 3: Implement** `AdminIdentity`, then convert `onAdmin` into a refusal array of `[test, why]` plus the async tail. Remove the `Admin.passOk` use from `admin-feed.cjs` only; `relay-admin.cjs` keeps `passOk` for `routes.cjs:85`.
- [ ] **Step 4: Run** the tests from Step 2 plus `test-b0/admin-guard.test.mjs test-b0/admin-pass-file.test.mjs test-b0/backslash-path.test.mjs`. Expect PASS. `/export` still needs the password.
- [ ] **Step 5: Commit:** `git add server/admin/admin-identity.cjs server/admin/admin-feed.cjs server/compose/admin-side.cjs net-server.js src/config/relay-numbers.cjs test-b0/admin-identity.test.mjs test-b0/admin-feed.test.mjs test-b0/admin-watch.test.mjs` with message `Admin login: the owner's verified Google token only (players-admin T2)`.

---

### Task 3: The admin page logs in with Google

**Files:**
- Modify: `admin.html:100` (`admLoginTpl`): remove the password input and add a button `data-act="google"` plus a status line.
- Modify: `src/app/admin/view.js`:
  - `showLogin` no longer focuses `pass`;
  - the submit handler becomes a click on `google` → `cmd.login()`.
- Modify: `src/app/admin/main.js`:
  - `let pass` (line 47) becomes `let auth = null`;
  - `login()` (line 205): `auth ??= await pickAdminAuth()`, then `auth.signInGoogle()`, then `token = await freshToken(auth)`, then `openAdmin({url, token, …})`;
  - the watch (line 186) uses `admin: await freshToken(auth)`;
  - `stopAll` (line 348) signs out of nothing; it forgets only the socket.
- Create: `src/app/admin/admin-auth.js`:
  - `pickAdminAuth({fetch, create})` fetches `/auth-config` and returns `createFirebaseAuth(cfg)`, or `null` → the view shows `admin.why.off`;
  - `freshToken(auth) -> Promise<string>` takes the next `onToken` value.

  It mirrors `src/app/main.js:137-145` and reuses `src/adapters/auth-firebase/firebase-auth.js`.
- Modify: `src/adapters/net-relay/admin-socket.js`: `openAdmin({url, token, …})` sends `{t:"admin", token}`. Update the header comment.
- Modify: `src/adapters/net-relay/relay-state.js:46`: `R.adminToken = typeof o.admin === "string" && o.admin ? o.admin : null`. Rename `adminPass` → `adminToken`.
- Modify: `src/adapters/net-relay/relay-socket.js:84`: `R.sendRaw({ t: "admin", token: R.adminToken })`.
- Modify: `src/lang/en/admin.js:6-10`:
  - `admin.login.go` = "Sign in with Google";
  - `admin.login.hint` = "Only the owner's Google account can open this page.";
  - `admin.why.off` = "The admin login is off on this relay (no Firebase project or no PAC_ADMIN_EMAIL).";
  - `admin.why.bad` = "This Google account is not the owner.";
  - new `admin.why.popup` = "The Google window was closed.".
- Test: `test-b0/admin-auth.test.mjs` (new), `test-b0/admin-model.test.mjs` / `test-b0/admin-view-paint.test.mjs` (login template), `test-b0/admin-watch.test.mjs` (client side: `relay-state` keeps the token).

**Interfaces:**
- `pickAdminAuth({ fetchFn, createAuth }) -> Promise<AuthPort|null>`
- `freshToken(auth) -> Promise<string>`: rejects with `"popup"` when sign-in fails.
- `openAdmin({ url, token, onRooms, onMap, onClose, onDown, onAdded, onGame, onMsg })`
  - New optional `onMsg(m)` for the Players types in Task 12. The `ON` table gets the four new types, which forward to `onMsg`.
- The CSP needs no change: `deploy/nginx/site.conf.template:56` already allows `gstatic`/`apis.google.com` scripts, the `identitytoolkit`/`securetoken` connects and the `accounts.google.com` / `*.firebaseapp.com` frames, and `admin.html` has no meta CSP. Task 13 checks this again.

- [ ] **Step 1: Write the failing tests.**
  - `pickAdminAuth` with a fake fetch:
    - 404 → `null`;
    - 200 + config → `createAuth` was called with it.
  - `freshToken` resolves with the first token and rejects when the fake's `onToken` calls `failed`.
  - `openAdmin` with a fake WebSocket sends exactly `{t:"admin", token:"T"}` and never a `pass` key.
  - `relay-state` with `{admin:"T"}` → `adminToken === "T"`.
  - The admin login template has no `input[type=password]`; read `admin.html` as text and assert it.
- [ ] **Step 2: Run** `cd ~/projects/game-requiem; node --test test-b0/admin-auth.test.mjs test-b0/admin-view-paint.test.mjs test-b0/admin-model.test.mjs`. Expect FAIL.
- [ ] **Step 3: Implement.** Follow `modern-web-guidance` for the page: a real `<button>`, focus moved to it on `showLogin`, and the status in an `aria-live="polite"` element.
- [ ] **Step 4: Run** the Step 2 files plus `test-b0/admin-watch.test.mjs test-b0/app-smoke.test.mjs`. Expect PASS.
- [ ] **Step 5: Commit:** `git add admin.html src/app/admin/admin-auth.js src/app/admin/main.js src/app/admin/view.js src/adapters/net-relay/admin-socket.js src/adapters/net-relay/relay-state.js src/adapters/net-relay/relay-socket.js src/lang/en/admin.js test-b0/admin-auth.test.mjs test-b0/admin-view-paint.test.mjs test-b0/admin-model.test.mjs test-b0/admin-watch.test.mjs` with message `Admin page: Google sign-in, token to the relay (players-admin T3)`.

---

### Task 4: Shared write budget and the player records (directory, visits, bans)

**Files:**
- Create: `server/store/daily-budget.cjs`: `dailyBudget({clock, log}) -> WriteBudget`. It holds the `FS_*` numbers moved from `relay-store.cjs:139-140`.
- Modify: `relay-store.cjs:138-143`: `firestoreStore` takes an optional `budget` (default `dailyBudget(...)`), and `openStore` passes `budget` through. This is the **one** change that shares the budget.
- Create: `server/players/record-queue.cjs`: `RecordQueue({ write, budget, kindOf, flushMs, clock, log })`.
  - It coalesces by key.
  - `flush()` books one write per doc through `budget.take(1, kindOf(doc))`.
  - A refused guest doc is dropped (`dropped++`).
  - A refused account doc stays for the next flush.
  - A failed write is refunded and kept.
- Create: `server/players/directory-record.cjs`: `pickDirectoryRecord({db, dataPath, fs})` returns `{ kind, readAll() -> Map<pid,row>, put(pid,row) }`.
  - Firestore collection `directory`, doc id = pid; `readAll` pages with `FS_PAGE`.
  - File `dataPath + ".directory.json"`, replaced whole (temp + rename).
  - Memory.
- Create: `server/players/visit-record.cjs`: `pickVisitRecord(...)` returns `{ kind, append(visit), page(pid, before, n) -> {items, next}, since(endMs, after, n) -> {items, next} }`.
  - Firestore collection `visits`, doc id `visitId(v) = pid + "~" + start.toString(36).padStart(9,"0") + "~" + tabTag`.
    - `tabTag` is the first 6 `[A-Za-z0-9]` characters of the tab.
  - `page`:
    - a `FieldPath.documentId()` range `[pid+"~", pid+"~\uf8ff"]`, ordered by documentId **desc**, `startAfter(before)`, `limit(n)`;
    - single-field only, so no composite index;
    - `next` = the last id, or `null` when fewer than `n` come back.
  - `since`: `where("end", ">", endMs).orderBy("end").orderBy(documentId)`. Firestore's automatic single-field index on `end`, plus the documentId tiebreak, needs no composite index. If the emulator says otherwise, fall back to `orderBy("end")` with `startAfter(lastEnd)`; that is safe because `end` values carry ms precision and duplicates are re-fetched by the `>=` boundary check in the tool.
  - File `dataPath + ".visits.jsonl`: appended; page/since scan, for local use only.
  - Memory: an array.
- Create: `server/players/ban-record.cjs`: `pickBanRecord(...)` returns `{ kind, readAll() -> Ban[], put(ban) }`.
  - Firestore collection `bans`, doc id = ban id.
  - File `dataPath + ".bans.json"`.
  - Memory.
- Create: `server/players/pid-safe.cjs`: `docSafe(pid) -> boolean` checks `/^[A-Za-z0-9_-]{1,128}$/`. A pid that fails is kept in memory only and logged once, masked.
- Test: `test-b0/daily-budget.test.mjs`, `test-b0/record-queue.test.mjs`, `test-b0/player-records.test.mjs` (new).

**Interfaces:**
- `visit = {pid, kind:"guest"|"account", nick, ip, country, city, start, end, ms}`. `ms = end - start`. `country` and `city` are a string or `""`.
- `row = {nick, kind, first, last, ip, country, city, totalMs, visits}`.
- `ban = {id, pid:string|null, ip:string|null, until:number|null, at:number, lifted?:number}`.
- `RecordQueue.add(key, doc)`, `.flush() -> Promise`, `.start()`, `.stop() -> Promise` (one last flush), `.dropped`.
- Firestore documents store plain fields (no nested arrays), so no `encode` is needed.

- [ ] **Step 1: Write the failing tests.**
  - `dailyBudget` gives the same caps as before, and `openStore({db: fakeDb, budget})` uses the passed budget: `store`'s writes book on the shared object.
  - `RecordQueue` with the budget at the guest cap:
    - a guest doc is dropped and `dropped === 1`;
    - an account doc is written;
    - with the budget fully spent, the account doc stays queued and is written after the day rolls (fake clock);
    - two `add`s of one key give one write;
    - a write that rejects is refunded and retried.
  - Each `pick*Record` picks Firestore / file / memory as `clan-record.cjs:54-59` does.
  - File and memory round-trips.
  - `visit-record` `page` returns the newest first and pages by `before`, and `since` returns only `end > endMs`. Run both on the memory adapter and on a fake Firestore (an in-memory `collection().where().orderBy().startAfter().limit().get()` double in `test-b0/helpers/fake-firestore.mjs`; create it if no such helper exists).
  - `visitId` sorts by start within one pid.
- [ ] **Step 2: Run** `cd ~/projects/game-requiem; node --test test-b0/daily-budget.test.mjs test-b0/record-queue.test.mjs test-b0/player-records.test.mjs`. Expect FAIL.
- [ ] **Step 3: Implement.** Each file is one adapter family or one service. The picks are `PICK` tables.
- [ ] **Step 4: Run** the Step 2 tests plus every `test-b0/*store*.test.mjs` (the world store must not change behaviour). Expect PASS.
- [ ] **Step 5: Commit** the named files with message `Players: shared write budget, directory/visit/ban records (players-admin T4)`.

---

### Task 5: Nickname kept on the server (server, store, client)

**Files:**
- Create: `server/players/player-directory.cjs`: `PlayerDirectory({ record, queue, clock })`.
  - `load()`, `get(pid)`, `rows()`, `nickOf(pid)`, `setNick(pid, nick, kind)`, `seedNick(pid, firstName)` (only when there is no nick), `visitEnded(visit)` (Task 9 uses it).
  - It owns the rows. It writes through the `RecordQueue`, only when a value changed.
- Create: `server/players/nick-rule.cjs`: `cleanNick(v) -> string | null` (trim, collapse whitespace, cut to `NICK_MAX`, strip control characters; non-string → `null`).
- Create: `server/players/nick-desk.cjs`: `NickDesk({ directory, perMin })`.
  - `onNick(ws, m)` handles `{t:"nick", value}`. It runs a refusal table: not identified → drop; rate (`RateLimiter`, `NICK_PER_MIN`) → `{t:"nick", k:"busy"}`; `cleanNick` is null → `{t:"nick", k:"bad"}`.
  - Otherwise `setNick(ws.cid, v, ws.kind)` → `{t:"nick", k:"ok", nick}`.
- Modify: `server/identity/identity-gate.cjs`:
  - constructor option `nickOf = () => ""`;
  - `accept` (line 58) replies `{k:"ok", id, nick: this.nickOf(id)}`;
  - the "already identified" reply (line 46) does the same.
- Modify: `server/identity/account-desk.cjs`:
  - the verdict `verified` becomes `(ws, r, tab) => this.login(ws, r.uid, tab, r.firstName)`;
  - `login` (line 68) takes `firstName`, calls `this.nickSeed(uid, firstName)` **after** `mover.move` (so a guest's typed nick is carried first and wins);
  - the reply (line 82) is `{k:"ok", id, key, nick: this.nickOf(uid)}`;
  - new options `nickOf = () => ""`, `nickSeed = () => {}`, `onTaken = () => {}` (called in `take`, line 84) and `onOut = () => {}` (called in `onLogout` before the cid is cleared).
- Modify: `server/compose/account-side.cjs:42` passes `nickOf`. `server/compose/login-side.cjs` passes `nickOf`, `nickSeed`, `onTaken: (ws) => events.emit("accountTaken", ws)` and `onOut: (ws) => events.emit("loggedOut", ws)`.
- Directory move: `PlayerDirectory.onMoved({from, to})` listens to `"playerMoved"` (emitted at `server/identity/player-move.cjs:66`). If `to` has no nick and `from` has one, it copies the nick. The guest row stays as it was: it is history.
- Modify: `server/compose/message-table.cjs:9-13` adds the param `nickDesk = { onNick: () => {} }` and a table row `nick: (ws, m) => nickDesk.onNick(ws, m)`.
- Client:
  - `src/adapters/net-relay/relay-protocol.js`: an `ECON_OUT`-style builder `nick: (v) => ({t:"nick", value: v})`. Put it in a new `ID_OUT` object if `ECON_OUT` is economy-only.
  - `src/adapters/net-relay/relay-presence.js:78-90` gets the method `nick: (v) => hold(tag(ID_OUT.nick(v)))`, so it waits for ident like `shop`.
  - `src/app/identity/id-client.js`: when an `ok` reply carries a `nick` string, `#emit("nick", m.nick)`.
  - `src/app/account/commands.js`: when the auth `ok` reply carries `nick`, emit it the same way.
  - `src/app/main.js` wires `idClient.on("nick", (n) => shell.setNick(n))` and the lobby view refresh.
  - `src/app/lobby/view.js`:
    - `#lobbyNick` gets a `change` listener → `cmd.saveNick({value})`;
    - `showNick(n)` sets the field only when it is not focused.
  - `src/app/lobby/commands.js:31` gets `saveNick({value})`: `shell.setNick(value)` and `lobbyLine().nick(shell.myNick())`.
- Numbers: `NICK_PER_MIN: 6`.
- Test: `test-b0/nick-rule.test.mjs`, `test-b0/nick-desk.test.mjs`, `test-b0/player-directory.test.mjs` (new); add cases to `test-b0/account-desk.test.mjs` and `test-b0/identity-gate.test.mjs` (or whichever file tests `IdentityGate`; find it with `grep -l IdentityGate test-b0`); `test-b0/lobby-nick.test.mjs` (new, client).

**Interfaces:**
- Server → client:
  - `{t:"ident", k:"ok", id, nick}`
  - `{t:"auth", k:"ok", id, key, nick}`
  - `{t:"nick", k:"ok"|"bad"|"busy", nick?}`
- Client → server: `{t:"nick", value:string}`
- `IdClient` event `"nick"` carries a string.

- [ ] **Step 1: Write the failing tests.**
  - `cleanNick("  Ana   Maria ")` → `"Ana Maria"`.
  - A 30-character input → 20 characters.
  - `"\u0007x"` → `"x"`.
  - `42` → `null`.
  - `PlayerDirectory`:
    - `setNick` writes once;
    - the same nick again does not write;
    - `seedNick` does nothing when a nick exists;
    - `onMoved` copies the guest nick only when the account has none.
  - `NickDesk`:
    - unidentified → nothing sent;
    - the 7th message in a minute → `busy`.
  - `AccountDesk`:
    - first Google login with `firstName:"Bo"` and no nick → the reply `nick === "Bo"`;
    - a guest with nick `"Zed"` logs in → `"Zed"` (carried, not overwritten);
    - `onTaken` is called for each mate;
    - `onOut` is called on logout.
  - `IdentityGate`: the `ok` reply carries `nick`.
  - Client: `id-client` emits `"nick"`, and the lobby view does not overwrite a focused field.
- [ ] **Step 2: Run** `cd ~/projects/game-requiem; node --test test-b0/nick-rule.test.mjs test-b0/nick-desk.test.mjs test-b0/player-directory.test.mjs test-b0/account-desk.test.mjs test-b0/lobby-nick.test.mjs`. Expect FAIL.
- [ ] **Step 3: Implement.** The directory is built in `server/compose/players-side.cjs` (new; Task 9 completes it). It is loaded before `listen` in the `net-server.js:278-281` chain: `.then(() => players.start())`.
- [ ] **Step 4: Run** the Step 2 tests plus `test-b0/account-takeover.test.mjs test-b0/account-sessions.test.mjs test-b0/account-page.test.mjs`. Expect PASS.
- [ ] **Step 5: Commit** the named files with message `Nickname kept on the server, seeded from Google (players-admin T5)`.

---

### Task 6: GeoPort, DB-IP adapter and the monthly update

**Files:**
- Modify: `package.json` / `package-lock.json`: `"mmdb-lib": "3.0.5"`, an exact pin with no caret. Use `npm install --save-exact mmdb-lib@3.0.5`.
  - Why `mmdb-lib` and not `maxmind`: `maxmind@5.1.1` is a thin wrapper over `mmdb-lib@3.0.5` that adds `tiny-lru` and file watching. Lookups happen once per visit start, so neither the cache nor the watcher earns a second dependency. `mmdb-lib` has zero runtime dependencies (a smaller supply chain), is MIT-licensed, is CommonJS (`main: lib/index.js`) and is maintained by the same authors.
- Create: `server/geo/geo-port.cjs`: `checkPlace(v) -> {country, city} | null`, the port's contract.
- Create: `server/geo/dbip-geo.cjs`: `DbipGeo({ path, fs, clock, Reader, recheckMs })`, with `lookup(ip)`.
  - The first call reads the file, `new Reader(buffer)`.
  - It re-checks the file's `mtimeMs` at most every `GEO_RECHECK_MS` and reopens it when the mtime changed.
  - A missing or bad file gives `null`, and logs one line without the IP.
  - It strips `::ffff:`.
  - It maps `r.country.iso_code` → `country` and `r.city.names.en` → `city`.
- Create: `server/geo/fake-geo.cjs`: `FakeGeo(table)`.
- Create: `server/geo/no-geo.cjs`: `{ lookup: () => null }`.
- Create: `tools/geo-update.cjs`: `node tools/geo-update.cjs --out <file>`.
  - It downloads `https://download.db-ip.com/free/dbip-city-lite-YYYY-MM.mmdb.gz` for the current UTC month, and the previous month on a 404 (the new month's file may not be out yet).
  - It gunzips with `node:zlib`, writes `<out>.tmp`, checks that `new Reader(buf)` can look up `"1.1.1.1"`, then renames over `<out>`.
  - It skips the download when `<out>` is younger than 25 days.
  - Node's own `fetch` is used because the `node:24-slim` image has no curl or wget.
  - It exits non-zero on failure and keeps the old file.
- Create: `deploy/geo-update.sh`: a thin `node /app/tools/geo-update.cjs --out "$PAC_GEO_DB"` wrapper, so the run is the same by hand and from the loop.
- Modify: `deploy/backup.sh`: in `loop`, before `backup_once`, run `sh /geo-update.sh || true` once a day. Because of the 25-day check, that makes it a monthly download.
  - **Ruling:** it runs in the backup container's existing loop, not from host cron. It needs no new host setup and is already a long-lived container with the relay image (node + mmdb-lib).
- Numbers: `GEO_RECHECK_MS: 3600000`.
- Test: `test-b0/geo.test.mjs` (new).

**Interfaces:**
- `GeoPort.lookup(ip: string) -> {country: string, city: string} | null`. It is synchronous after the first open, because the mmdb is in memory.

- [ ] **Step 1: Write the failing tests.**
  - `checkPlace`.
  - `DbipGeo` with a fake `Reader` class and a fake `fs`:
    - a lookup maps the fields;
    - `::ffff:1.2.3.4` is looked up as `1.2.3.4`;
    - a missing file → `null` with exactly one log line that has no IP in it;
    - a changed mtime after `recheckMs` → a new Reader.
  - `geo-update.cjs`, through an exported `updateGeo({fetchFn, fs, clock, Reader, out})`:
    - a 404 for this month → it tries last month;
    - a bad file → no rename;
    - a young file → no fetch.
  - No real network and no real mmdb file in the tests.
- [ ] **Step 2: Run** `cd ~/projects/game-requiem; node --test test-b0/geo.test.mjs`. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it again. Expect PASS.
- [ ] **Step 5: Commit:** `git add package.json package-lock.json server/geo/*.cjs tools/geo-update.cjs deploy/geo-update.sh deploy/backup.sh src/config/relay-numbers.cjs test-b0/geo.test.mjs` with message `GeoPort: offline DB-IP City Lite, monthly update (players-admin T6)`.

---

### Task 7: Visits and directory in the export and the backup

**Files:**
- Modify: `server/http/routes.cjs`:
  - the constructor (line 25) takes `exports = {}`, a table `section → async ({after, limit, since}) => {items, next}`;
  - `exportPage` (lines 97-111) dispatches `this.exports[section]` first, else `store.exportPage`;
  - `since` is read from the query when present;
  - the Basic-auth check is unchanged and comes first.
- Create: `server/players/player-exports.cjs`: `playerExports({ directory, bans, visits }) -> { directory, bans, visits }`.
  - `directory` and `bans` page the in-memory rows sorted by key, with 0 Firestore reads.
  - `visits` calls `visitRecord.since(since, after, limit)`.
- Modify: `tools/export-db.cjs:25`: `OPTIONAL` gains `"directory"` and `"bans"`. Visits are **not** part of the nightly snapshot.
- Create: `tools/export-visits.cjs`: `node tools/export-visits.cjs --url … --cursor /backups/visits.since --out /backups/visits-YYYY-MM.jsonl`.
  - It pages `section=visits&since=<cursor>` and appends JSON lines.
  - It writes the new cursor (the largest `end` seen) only after the append is fsynced.
  - The password comes from the same places as `export-db.cjs`.
- Modify: `deploy/backup.sh`: after a good `backup_once`, run `node /app/tools/export-visits.cjs …`. `prune` keeps matching only `pac-*.json`, so the visit files are never pruned (history is kept forever).
- Modify: `tools/import-db.cjs`: a table `SIDE_SECTIONS = { directory: "directory", bans: "bans" }` writes those sections to their collections, budget-aware like `PLAYER_SECTIONS`.
  - A visits restore is `tools/import-visits.cjs --in <jsonl>`, idempotent through `visitId`.
- Test: `test-b0/player-exports.test.mjs` (new); add cases to the existing export-db / import-db tests (find them with `grep -l export-db test-b0`).

**Interfaces:**
- `GET /export?section=visits&since=<ms>&after=<id>&limit=<n>` → `{items: [[id, visit]], next}`. It needs Basic auth. An unknown section is still a 400.

- [ ] **Step 1: Write the failing tests.**
  - `/export?section=directory` without a password → 401.
  - With the password → the rows.
  - `section=visits&since=X` → only visits with `end > X`.
  - `export-visits` with a fake fetch:
    - it appends and moves the cursor;
    - a failed page leaves the cursor and the file unchanged;
    - a second run with the same cursor appends nothing new.
  - `import-db` of `directory` → `put` per row.
- [ ] **Step 2: Run** `cd ~/projects/game-requiem; node --test test-b0/player-exports.test.mjs`. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the Step 2 test plus `test-b0/backslash-path.test.mjs` and the export/import tests. Expect PASS.
- [ ] **Step 5: Commit** the named files with message `Players: directory/bans in the nightly export, visits appended monthly (players-admin T7)`.

---

### Task 8: Bans — the book, the gates and the kick

**Files:**
- Create: `server/players/ban-book.cjs`: `BanBook({ record, queue, clock, ids })`.
  - `load()`;
  - `add({pid, ip, days}) -> ban`, where `days ∈ N.BAN_DAYS` and `0` means forever (`until: null`);
  - `lift(id) -> ban | null`, which sets `lifted: now` and never deletes;
  - `activeFor({pid, ip}) -> ban | null`, which counts `!lifted && (until === null || until > now)`;
  - `list() -> ban[]`, newest first.

  Account bans write as kind `"account"`; a ban is the owner's act, so it must not be lost to the guest reserve.
- Create: `server/players/ban-gate.cjs`: `BanGate({ bans })` with `refuses(ws) -> boolean` (`activeFor({pid: ws.cid, ip: ws.addr})`) and `refusesAddr(addr)`.
- Create: `server/players/ban-kick.cjs`: `kick({ clients, ban }) -> number`.
  - It sends `{t:"ident", k:"banned"}` to every open socket whose `cid === ban.pid` or `addr === ban.ip`, then closes it.
  - It never touches `ws.admin` sockets.
- Modify: `server/identity/identity-gate.cjs`: the constructor gets `banned = () => false`; `onIdent` checks `banned(ws, id)` before the verdict table and replies `{k:"banned"}`.
- Modify: `net-server.js:270-276` (the connection handler): right after `ws.addr = clientKey(req)`, `if (players.gate.refusesAddr(ws.addr)) { ws.send('{"t":"ident","k":"banned"}'); ws.close(); return; }`. This is one wiring line plus the call; the logic stays in `BanGate`.
- Modify: `server/http/routes.cjs` (`POST /ident`, line 113): an optional `banned(addr)` → 403 `{"error":"banned"}`.
- Client:
  - `src/app/identity/id-client.js` `#replies` (line 31) gets `banned: () => { this.#emit("banned"); return false; }`;
  - `src/app/main.js` shows the key `net.banned`;
  - `src/lang/en/net.js` adds `"net.banned": "You can't play right now: this account or connection was stopped by the game's owner."`;
  - `src/lang/bg.js` adds `"net.banned": "Не можеш да играеш в момента: този профил или връзка е спрян от собственика на играта."`.
- Numbers: `BAN_DAYS: Object.freeze([1, 7, 0])`.
- Test: `test-b0/ban-book.test.mjs`, `test-b0/ban-gate.test.mjs` (new); add a case to the `IdentityGate` test and to `test-b0/backslash-path.test.mjs` (or the routes test) for 403.

**Interfaces:**
- Server → client: `{t:"ident", k:"banned"}`.
- `BanBook.add({pid: string|null, ip: string|null, days: number}) -> ban`. It throws on a `days` value not in `BAN_DAYS`, or when both `pid` and `ip` are null.

- [ ] **Step 1: Write the failing tests** for every case in Review Focus 4. With the fake clock:
  - a 1-day ban stops biting after `86400000 + 1` ms;
  - `lift` keeps the record with `lifted` set;
  - `kick` closes the right sockets and skips admin sockets;
  - the gate's ident reply is `banned` for a guest pid as well as an account pid.
- [ ] **Step 2: Run** `cd ~/projects/game-requiem; node --test test-b0/ban-book.test.mjs test-b0/ban-gate.test.mjs`. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the Step 2 tests plus the `IdentityGate` and routes tests. Expect PASS.
- [ ] **Step 5: Commit** the named files with message `Bans: player or player+IP, at ident, at connect and at /ident (players-admin T8)`.

---

### Task 9: VisitTracker and the players-side wiring

**Files:**
- Create: `server/players/visit-tracker.cjs`: `VisitTracker({ geo, directory, visits, queue, clock, graceMs })`. Its methods:
  - `enter(ws)`:
    - `key = ws.cid + "|" + ws.tab`;
    - if `ws.visitKey && ws.visitKey !== key`, it runs `leave(ws, "switch")` first;
    - when a visit for `key` is open or in grace, it adds the socket and cancels the grace timer;
    - otherwise it opens `{pid, kind, nick: directory.nickOf(pid), ip: ws.addr, country, city, start: now}`, with the place taken from `geo.lookup(ws.addr) || {country:"", city:""}`;
    - it sets `ws.visitKey = key`.
  - `leave(ws, why)`: it removes the socket. When none are left:
    - `why === "switch"` ends the visit now (the guest visit ends at the login time);
    - `"close"` starts the grace timer. When the timer fires, the visit ends with `end` = the time of the last close (not close + grace).
  - `end(visit)`: `ms = end - start`, then `visits` is appended through the queue with kind `visit.kind`, then `directory.visitEnded(visit)`.
  - `live() -> [{pid, nick, kind, ip, country, city, start}]`.
  - `stop()`: every open or grace visit ends with `end = now` and is flushed.
- Modify: `server/players/player-directory.cjs`: `visitEnded(v)` updates `first`/`last`/`ip`/`country`/`city`/`kind`, adds `totalMs += v.ms` and `visits++`, and queues one write.
- Create: `server/compose/players-side.cjs`: `buildPlayersSide({ db, dataPath, fs, clock, log, budget, events, clients, geoPath })`.
  - It builds the records (Task 4), `PlayerDirectory`, `NickDesk`, `BanBook`/`BanGate`, `VisitTracker` (the geo comes from `geoPath ? new DbipGeo(...) : noGeo`) and the exports (Task 7).
  - It subscribes `"identified"` → `enter`, `"accountTaken"` → `enter`, `"loggedOut"` → `leave(ws,"switch")`, `"socketClosed"` → `leave(ws,"close")`, and `"playerMoved"` → `directory.onMoved`.
  - It returns `{ directory, nickDesk, gate, bans, tracker, visits, exports, start(), stop() }`.
  - Admin sockets are never tracked: `enter` ignores `ws.admin`. Side sockets (the clans page, `ws.side`) are not tracked either.
- Modify: `net-server.js`:
  - after line 157: `const budget = dailyBudget({clock, log})`, and `openStore({…, budget})`;
  - `const players = buildPlayersSide({ …, budget, geoPath: process.env.PAC_GEO_DB || "" })`;
  - pass `players.directory.nickOf`, `players.directory.seedNick` and `players.gate` into the account/login sides;
  - `nickDesk: players.nickDesk` goes into `messageTable` (line 264);
  - `exports: players.exports` and `banned` go into `HttpRoutes` (line 256);
  - `players.stop()` goes into `srv.on("close")` (line 254);
  - the start chain (lines 278-281) runs `.then(() => players.start())` before `listen`.
- Numbers: `VISIT_GRACE_MS: 60000`, `PLAYERS_FLUSH_MS: 60000`.
- Test: `test-b0/visit-tracker.test.mjs`, `test-b0/players-side.test.mjs` (new).

- [ ] **Step 1: Write the failing tests** for every case in Review Focus 2, plus:
  - the place comes from `FakeGeo`; no geo → `""`;
  - `ip` is stored in full in the record, but the tracker's log lines (if any) use `maskIp`;
  - Review Focus 3: a guest visit at the guest cap is dropped, while an account visit is written;
  - `players-side` with a memory store: the events drive `enter`/`leave`; `stop()` flushes;
  - an admin socket's `"identified"` (it never happens, but guard it) is ignored.
- [ ] **Step 2: Run** `cd ~/projects/game-requiem; node --test test-b0/visit-tracker.test.mjs test-b0/players-side.test.mjs`. Expect FAIL.
- [ ] **Step 3: Implement.** The grace timers use the injected `clock.setTimeout`/`clearTimeout`.
- [ ] **Step 4: Run** the Step 2 tests plus `test-b0/carrier-reminder.test.mjs` and the wallet-teller test, so the existing `"identified"` listeners stay unchanged. Expect PASS.
- [ ] **Step 5: Commit** the named files with message `Visits: one per player tab, grace for reconnects, written once (players-admin T9)`.

---

### Task 10: Admin Players messages on the relay

**Files:**
- Create: `server/admin/admin-players-desk.cjs`: `AdminPlayersDesk({ directory, tracker, bans, visits, clients, clock, nums })`. Its `table()` returns `{ adminPlayers, adminVisits, adminBan, adminUnban }`, which goes into `AdminFeed`'s `more` (Task 2).
- Create: `server/admin/player-stats.cjs`: `statsOf({ rows, live, now, days }) -> {now, today, week, countries}`. It is pure.
- Modify: `server/compose/admin-side.cjs` passes `more: players ? new AdminPlayersDesk({...}).table() : {}`.
- Numbers: `ADMIN_PLAYERS_MAX: 2000`, `VISITS_PAGE: 20`, `STATS_DAYS: 7`.
- Test: `test-b0/admin-players-desk.test.mjs`, `test-b0/player-stats.test.mjs` (new).

**Interfaces (exact shapes):**
- `{t:"adminPlayers", q?: string}` → `{t:"adminPlayers", stats, rows, bans, more, geoNote:true}`:
  - `stats = {now: number, today: number, week: number, countries: [[cc: string, n: number]]}`:
    - `now` = distinct pids in `tracker.live()`;
    - `today` = rows with `last` since the start of the UTC day, or live;
    - `week` = the same over `STATS_DAYS`;
    - `countries` = the `week` set grouped by `country` (`""` becomes `"?"`), sorted by `n` desc.
  - `rows = [{pid, nick, kind, first, last, ip, country, city, totalMs, visits, live: boolean, ban: string|null}]`:
    - sorted by `last` desc (live rows first);
    - at most `ADMIN_PLAYERS_MAX`;
    - filtered by `q` when given: a case-insensitive substring of `nick`, `pid`, `ip`, `country` or `city`, with `q` cut to `NICK_MAX * 2`.
  - `bans = [{id, pid, ip, until, at, lifted}]`, newest first.
  - `more: boolean` is true when the cap cut rows.
- `{t:"adminVisits", pid: string, before?: string}` → `{t:"adminVisits", pid, items: [{start, end, ms, ip, country, city, nick, kind}], next: string|null}`.
  - The page size is `VISITS_PAGE`, newest first. It is read from the store **on demand**.
  - A bad `pid` gives `{t:"adminVisits", pid, items: [], next: null}`.
- `{t:"adminBan", pid: string, scope: "player"|"playerIp", days: number}` → `{t:"adminBan", ok: true, ban, kicked: number}` or `{t:"adminBan", ok: false, why: "bad"|"noPlayer"|"noIp"}`.
  - `"playerIp"` uses the directory row's last `ip`.
  - After a ban, the desk re-sends `adminPlayers` (the same reply as an empty `q`).
- `{t:"adminUnban", id: string}` → `{t:"adminUnban", ok: boolean, id}`, then a fresh `adminPlayers`.
- A refusal table checks every message's fields; there are no nested ifs.

- [ ] **Step 1: Write the failing tests.**
  - `statsOf` with a fixed `now`: today/week boundaries, `"?"` grouping, and the order.
  - The desk:
    - `adminPlayers` shape, sorting, `q` filter and the cap with `more`;
    - `adminVisits` pages through a memory `visits` record (two pages, then `next: null`);
    - `adminBan` "player" → the pid's sockets are closed and `kicked` counts them;
    - `adminBan` "playerIp" without an ip → `noIp`;
    - `days: 3` → `bad`;
    - `adminUnban` → the ban has `lifted` and stays in `bans`.
  - Review Focus 5: a non-admin socket gets nothing (through `AdminFeed.handles` plus the router, as in Task 2).
- [ ] **Step 2: Run** `cd ~/projects/game-requiem; node --test test-b0/admin-players-desk.test.mjs test-b0/player-stats.test.mjs`. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the Step 2 tests plus `test-b0/admin-feed.test.mjs`. Expect PASS.
- [ ] **Step 5: Commit** the named files with message `Admin: players, visits, ban and unban messages (players-admin T10)`.

---

### Task 11: Admin Players tab (UI)

**Files:**
- Modify: `admin.html` (the sections around line 100; script at line 191). Add:
  - a `<section id="admPlayers">` with a stats block (now, today, week, by country), a search `<input type="search">`, a `<table>` whose sortable headers are `<button>`s (nick, kind, place, last seen, total time, visits), a bans list, and the attribution line `IP geolocation by <a href="https://db-ip.com">DB-IP</a>` (CC BY 4.0, which requires it);
  - `<template id="admPlayerRowTpl">`, `<template id="admPlayerCardTpl">` (a `<dialog>` with the visits list, a "More" button, a Stop form with two radio groups — scope: player / player + IP; duration: 1 day / 7 days / forever — and a Stop button), `<template id="admVisitRowTpl">` and `<template id="admBanRowTpl">` (with a Lift button).
- Create: `src/app/admin/players/model.js`: pure functions.
  - `sortRows(rows, key, dir)`;
  - `filterRows(rows, q)` (local filter over the received rows);
  - `fmtDuration(ms)`;
  - `placeOf(row)` → `"BG · Sofia"`, or `"?"` when empty;
  - `banLabel(ban, now)`.
- Create: `src/app/admin/players/view.js`: clones the templates and fills `textContent`. Its events go to `cmd`. It paints `stats`, `rows`, `card(visits)` and `bans`. It never builds HTML strings.
- Create: `src/app/admin/players/commands.js`: `PlayersCommands({ send })` with `refresh(q)`, `visits(pid, before)`, `ban(pid, scope, days)` and `unban(id)`.
  - Its `onMsg(m)` dispatch table (`adminPlayers` / `adminVisits` / `adminBan` / `adminUnban`) calls the view.
- Modify: `src/app/admin/main.js`: after login, `openAdmin({…, onMsg: players.onMsg})`, then `players.refresh()`. The view's "Players" refresh button and a `ADMIN_LIST_MS`-style timer (an existing number) refresh it; refreshes are skipped while the card is open.
- Modify: `src/lang/en/admin.js`: keys `admin.players.*`:
  - `title`, `now`, `today`, `week`, `byCountry`, `search`, `col.nick`, `col.kind`, `col.place`, `col.last`, `col.total`, `col.visits`, `guest`, `account`, `live`, `more`, `card.visits`, `card.more`, `stop.title`, `stop.player`, `stop.playerIp`, `stop.day`, `stop.week`, `stop.forever`, `stop.go`, `bans.title`, `bans.lift`, `bans.forever`, `bans.until`, `bans.lifted`, `why.noIp`, `why.noPlayer`, `why.bad`, `geo.credit`.
- Test: `test-b0/admin-players-model.test.mjs`, `test-b0/admin-players-view.test.mjs` (new). The view test reads `admin.html` the way `test-b0/admin-view-paint.test.mjs` does.

- [ ] **Step 1: Write the failing tests.**
  - The model: the sorts (default `last` desc), filter, `fmtDuration(3723000)` = `"1h 2m"`, `placeOf` → `"?"`, and `banLabel` (forever / until / lifted).
  - The view (with the existing DOM helper of `admin-view-paint.test.mjs`):
    - `paintRows` makes one row per item from the template;
    - a click on a sort header calls `cmd.sort`;
    - the card's Stop sends `{pid, scope, days}` from the radios;
    - Lift calls `cmd.unban(id)`;
    - the attribution text is present;
    - every `admin.players.*` key used exists in `src/lang/en/admin.js`.
  - The commands: `onMsg` dispatches by type, and an unknown type is ignored.
- [ ] **Step 2: Run** `cd ~/projects/game-requiem; node --test test-b0/admin-players-model.test.mjs test-b0/admin-players-view.test.mjs`. Expect FAIL.
- [ ] **Step 3: Implement.** Follow `modern-web-guidance`:
  - a native `<dialog>` for the card;
  - `<button>` sort headers with `aria-sort`;
  - the search is a `<search>` element or `role="search"`;
  - the table is keyboard-usable.
- [ ] **Step 4: Run** the Step 2 tests plus `test-b0/admin-view-paint.test.mjs test-b0/admin-model.test.mjs`. Expect PASS.
- [ ] **Step 5: Commit** the named files with message `Admin page: Players tab — live, history, places, stop (players-admin T11)`.

---

### Task 12: Deploy wiring and the full check

**Files:**
- Modify: `deploy/compose.prod.yml`:
  - `relay.environment` (after line 25) gets:
    - `PAC_ADMIN_EMAIL: ${PAC_ADMIN_EMAIL:-}`;
    - `PAC_GEO_DB: /geo/dbip-city-lite.mmdb`.
  - `relay.volumes` gets `geo:/geo:ro`.
  - `backup.environment` (line 123) gets `PAC_GEO_DB: /geo/dbip-city-lite.mmdb`.
  - `backup.volumes` gets `geo:/geo` and `./geo-update.sh:/geo-update.sh:ro`.
  - The top-level `volumes:` gets `geo:`.
  - **Ruling:** a separate `geo` volume, not the `data` volume. The backup container needs write access to place the file, and it must not get write access to the world data. The relay mounts it read-only.
- Modify: `deploy/Dockerfile.relay:13`: `mkdir -p /data /backups /site /geo && chown node:node … /geo`.
- Modify: `deploy/.env.example`: add a commented `PAC_ADMIN_EMAIL=` line with the note "your Google account's e-mail; only this account can open admin.html; empty = admin login off". **No value.**
- Modify: `deploy/compose.dev.yml` and `deploy/dev.env`: the same two env names. In dev, `PAC_GEO_DB` stays empty → no geo, and the place shows "?".
- Verify only (no change expected): the CSP at `deploy/nginx/site.conf.template:56` covers the admin page's Google sign-in. `admin.html` has no meta CSP, and the site's CSP hash include (`tools/export-site.cjs`) also covers `admin.html`'s inline scripts. Check that the new `<template>`s add no inline script or style. If they do, move them to files.
- Modify: `docs/server.md` (if it lists env names): `PAC_ADMIN_EMAIL`, `PAC_GEO_DB`, the geo volume and the visit backup files.
- Create: `test-b0/players-privacy.test.mjs`, a static check over `server/players/**`, `server/geo/**`, `server/admin/admin-identity.cjs` and `server/admin/admin-players-desk.cjs`:
  - no `log(`/`console.` call whose arguments mention `email`, `token`, `name` or a bare `ip`/`addr` without `maskIp`;
  - no `@` e-mail literal in the repo's tracked files outside the test fixtures `@example.test`. Use `git ls-files | xargs grep -l "@gmail"`, which must be empty.

- [ ] **Step 1: Write** `players-privacy.test.mjs` and run it. Expect FAIL if any log leaks; fix any it finds.
- [ ] **Step 2: Compose sanity:** `cd ~/projects/game-requiem; docker compose -f deploy/compose.prod.yml --env-file deploy/.env.example config >/dev/null`. It must exit 0. This only parses the file; nothing is started.
- [ ] **Step 3: Full unit run:** `cd ~/projects/game-requiem; node --test test-b0/`. Expect everything green except the known `admin-relay.test.mjs` 404, which was failing before this work. Record that in the commit message if it still fails.
- [ ] **Step 4: Golden replay:** run the golden check the way the repo runs it. Find the runner with `grep -rn "tools/golden" package.json test-b0/*.mjs | head`. It must be green with no hash change, because the core was not touched.
- [ ] **Step 5: Commit:** `git add deploy/compose.prod.yml deploy/compose.dev.yml deploy/dev.env deploy/Dockerfile.relay deploy/.env.example docs/server.md test-b0/players-privacy.test.mjs` with message `Deploy wiring: PAC_ADMIN_EMAIL, geo volume, privacy check (players-admin T12)`.
- [ ] **Step 6: Hand off, not deploy.** Report to the owner what they must do on the server:
  - put `PAC_ADMIN_EMAIL` in `deploy/.env`;
  - redeploy at a quiet time (it throws live players out of their room);
  - run `docker compose … exec backup sh /geo-update.sh` once for the first geo file;
  - add the privacy-policy lines the spec asks for (IP, place and play times are kept indefinitely, for security and the game's history).

---

## Self-review

- **Spec coverage:**
  - Google-only admin login: T2, T3.
  - Nickname from Google and kept: T1, T5.
  - Who plays, when and for how long, kept forever: T4, T7, T9.
  - Guests by nick or id: the directory row holds both, T5 and T10.
  - IP and place: T6, T9.
  - Stop a troublemaker: T8, T10, T11.
  - Admin page fixed: T3, T11.
  - Free-tier limits: T4 (shared budget, guest reserve), T9 (one write per visit end), T10 (visits read on demand only).
  - The admin e-mail only in `deploy/.env`: T2, T12.
  - `/export`, `/debug` and `/drop` keep their password: T2.
  - The privacy-policy text is the owner's task (T12, Step 6), because there is no policy page yet.
- **Placeholders:** none. Every file, message shape and number is named. Two "find with grep" steps (the `IdentityGate` test file and the golden runner) are lookups, not open design.
- **Type consistency:**
  - `visit`, `row` and `ban` are defined once (T4) and used unchanged in T7–T11.
  - The events `"accountTaken"` and `"loggedOut"` are defined in T5 and consumed in T9.
  - `more` is defined in T2 and filled in T10.
  - `onMsg` is defined in T3 and used in T11.
- **Order:** T1→T2→T3 (login) is independent of T4→T11 (players). T5 creates `players-side.cjs` minimally, and T9 completes it. T8's connect gate needs `players` from T9's wiring, so implement T8's `net-server.js` line in T9's wiring step if T8 runs first; the T8 tests are unit tests and do not need it.
