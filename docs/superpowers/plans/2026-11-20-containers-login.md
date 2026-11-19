# Containers, Login and Firestore Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every player gets a server-issued id (guests too). Players can log in with Google or email+password through Firebase Authentication, and a logged-in player's world data and profile live in Firestore. The whole thing runs behind nginx with https, started with one docker compose command, with a nightly JSON export.

**Architecture:** Identity is a new relay layer (`server/identity/`): HMAC tickets prove an id, AccountSessions keep one live tab per id, and PlayerMove moves a guest's holdings to an account. Login goes through an `AuthPort` (Firebase and fake adapters). Storage keeps the `relay-store` port, which grows profiles, an atomic `commit(ops)` and paged `exportPage`, and gets a Firestore adapter beside memory and JSON. The page gets an id book (localStorage + sessionStorage), an auth port with a Firebase adapter, and an account MVC in the lobby. With no Firebase settings, the relay behaves exactly as today.

**Tech Stack:** Node 24 (CommonJS relay, ESM page), `ws`, `firebase-admin` (new), the Firebase JS SDK (gstatic ESM, version pinned in config), node:test, Firebase emulators (auth + firestore), docker compose, nginx, certbot.

**Spec:** `docs/superpowers/specs/2026-11-20-containers-login-design.md`

## Global Constraints

- **Hexagonal.**
  - `AuthPort.verify(token) -> Promise<{uid, verified} | null>` has a Firebase adapter (firebase-admin) and a fake adapter for tests.
  - Storage stays the `relay-store` port (`openStore`), with a new Firestore adapter.
  - Nothing under `src/core`, `server/rooms`, `server/world`, `server/transit` or `server/join` requires a `firebase*` module.
  - Leaving Firebase means one new store adapter plus one new auth adapter.
- **SOLID.**
  - Small single-purpose classes; every dependency comes through the constructor.
  - Classes never read `process.env`. `net-server.js` reads every new env value at module load, beside the other `PAC_*` values (Ruling R1).
  - No module-level mutable state. No file over ~300 lines; split instead.
- **Page code style.**
  - No HTML in JS: markup lives in `<template>`s in `index.html`.
  - MVC on the page (model / commands / view, as in `src/app/lobby/`).
  - `{key: handler}` dispatch tables instead of nested ifs.
- **Text.** Player-facing text is English, through `src/lang/en.js` (`bg.js` optional). The relay sends keys or kinds, never text.
- **Numbers.**
  - Page numbers go in `src/config/numbers.js`.
  - Relay-only numbers go in `src/config/relay-numbers.cjs`, because keys in `numbers.js` enter the rules hash.
  - Deploy numbers (rate limits) go in `deploy/limits.env`.
- **Maps** come only from data files; nothing here generates a maze.
- **Secrets.**
  - The admin password lives only in `PAC_ADMIN_PASS`, `~/.pacman-admin-pass`, or the container secret `admin_pass`. Never in the repo, a URL, the browser or logs.
  - The Firebase service-account credential lives only in the container secret `firebase_sa` (dev: a git-ignored path).
  - The id-ticket key (`PAC_ID_KEY` / `PAC_ID_KEY_FILE`) is a secret too.
  - The page gets only Firebase's public web config (`/auth-config`). Passwords go only to Firebase and never reach the relay.
- **Firestore rules** deny every client (`allow read, write: if false;`). The browser never talks to Firestore.
- **Database load.**
  - No store call happens on the lockstep path (`I`, `N`, `F`, `H`, `p`, `X`).
  - Writes are batched at most once per `WORLD_FLUSH_MS`. Login's move is one `commit`.
- **No Firebase settings = today.**
  - With `PAC_FIREBASE_PROJECT` unset: memory store or `PAC_DATA` JSON, raw `m.id` identities accepted, no login button.
  - Every existing test and gate stays green.
  - Existing tests are never edited; new behaviour gets new test files.
- **Tests.**
  - Every task adds `test-b0/*.test.mjs` (node:test), run with `node --test test-b0/<file>`.
  - Emulator tests skip with the message `"skipped: set FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST"` when the env is absent.
  - The full check `PAC_DEBUG_OPEN=1 zsh _v9-work/checkall.sh` runs only in Task 15.
- **Privacy.** Others see only `tagOf(id)`, never a Google name or an email. The relay keeps only `uid` and `verified` from a token.
- **Commits.** Local only, on `conquest-a`; never push. Every message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A raw `m.id` (or an `ident` with no or a bad key) that equals another player's uid or a `g-` id must never become `ws.cid`. The player gets their own fresh guest id instead (test in Task 2).
2. Logging in while seated in a live room: the room keeps running, the seat's cid becomes the uid, and the other seats see no break (test in Task 7).
3. Two tabs on the same account must not evict each other forever. The evicted tab shows a notice and does not reconnect by itself (tests in Task 3 and Task 11).
4. Firestore failing mid-game: play continues, dirty data stays and is retried on the next flush. Firestore unreachable at startup: the relay refuses to start (tests in Task 9).
5. Blocked, full or corrupt localStorage/sessionStorage: the page still gets a fresh guest id and plays (test in Task 10).

---

## Coverage map

| Spec item | Task |
|---|---|
| Goal 1: Google + email login, confirm mail, forgot password | T4, T8, T11 |
| Goal 2: guest play as today, guest square freed | T2, T5 (`keeps` only for accounts), T15 |
| Goal 3: profile (home, wallet+ledger, known, mazes won/lost, record, achievements, last seen) | T1, T5, T6, T9 |
| Goal 4: guest logs in mid-session and keeps holdings | T7, T8 |
| Goal 5: Firestore adapter behind the store port | T1, T9 |
| Goal 6: production containers, one command, subdomain, Oracle/VPS | T13 |
| Goal 7: dev setup with emulators | T14 |
| Goal 8: export command, nightly backup, accounts export doc | T12, T13 |
| D1: server-issued ids for all, one JSON record per id in the browser, per-tab entry, secret, copy only | T2, T10 |
| D2: account wins, guest home freed, points added in one ledger entry | T7 |
| D3: unverified = guest + notice; port returns uid + verified | T4, T8, T11 |
| C1: newest connection takes over, the older gets a notice and goes to the lobby | T3, T11 |
| C2: public web config only, credential in a secret, rules deny all | T8, T13 |
| C3: logout = lobby as the browser's guest; anonymous tag only | T11 |
| C4: last seen on every player document | T5 |
| C5: start empty, Spark-sized batching, paged export | T9, T12 |

Unmapped: none.

---

### Task 1: Store port grows profiles, atomic commit and paged export

**Files:**
- Create: `server/store/store-data.cjs` (VERSION, SECTIONS, OPTIONAL `["profiles"]`, DATA_CHECKS, `checkData`, `table()`, `checkOp(op)`)
- Create: `server/store/store-port.cjs` (`makeStore`, moved out of `relay-store.cjs` and extended)
- Modify: `relay-store.cjs` (keeps `memoryStore`, `fileStore`, `openStore`, and requires the two files above)
- Modify: `src/config/relay-numbers.cjs` (add `HISTORY_KEEP: 200`, `ACHIEVEMENTS_KEEP: 500`, `EXPORT_PAGE_MAX: 1000`)
- Test: `test-b0/store-port.test.mjs`

**Interfaces:**
- Consumes: today's `openStore({path, flushMs, ledgerKeep, fs})`.
- Produces: these store methods, added to every adapter:
  - `loadProfiles() -> Promise<{[pid]: Profile}>`
  - `getProfile(pid) -> Promise<Profile|null>`
  - `putProfile(pid, p) -> Promise<void>`
  - `commit(ops) -> Promise<void>`: all-or-nothing; it rejects with `"bad op <i>"` and changes nothing.
  - `exportPage(section, after, limit) -> Promise<{items: [[key, value]], next: string|null}>`: keys in sorted order, `limit` capped at `EXPORT_PAGE_MAX`.
- Produces: the op shapes `{k:"square", sq}`, `{k:"record", rec}`, `{k:"dropRecord", code}`, `{k:"known", pid, cells}`, `{k:"points", pid, delta, why, ref}`, `{k:"dropPlayer", pid}` and `{k:"profile", pid, p}`.
- Produces: `Profile = {lastSeen:number, stats:{games, wins, deaths, conquests, defended, transitsPaid, transitsEarned}, history:[{code, x, y, kind:"won"|"lost", at}], achievements:[{id, at}]}`.
- Unchanged: `loadAll()` still returns exactly `{squares, records, known, wallets}`. The file section `profiles` is optional in v1 (absent means empty) and is written only when non-empty, so today's files and tests are byte-identical.

- [ ] **Step 1: Write the failing test** in `test-b0/store-port.test.mjs`, for both the memory store and a file store in a tmp dir:

```js
test("profiles round-trip and stay out of loadAll", async () => {
  await s.putProfile("u1", P);
  assert.deepEqual(await s.getProfile("u1"), P);
  assert.deepEqual(Object.keys(await s.loadAll()).sort(), ["known","records","squares","wallets"]);
});
test("file without profiles loads; file written without profiles has no profiles key", ...);
test("commit applies all ops", async () => { await s.commit([{k:"square",sq},{k:"points",pid:"u1",delta:5,why:"login",ref:"g-x"}]);
  assert.equal(await s.getWallet("u1"), 5); assert.equal((await s.getLedger("u1")).at(-1).why, "login"); });
test("commit with one bad op changes nothing", async () => {
  await assert.rejects(s.commit([{k:"points",pid:"u1",delta:1,why:"w",ref:"r"},{k:"nope"}]), /bad op 1/);
  assert.equal(await s.getWallet("u1"), 0); });
test("dropPlayer removes known, wallet and profile", ...);
test("exportPage pages in key order", async () => { /* 5 squares, limit 2 */
  const a = await s.exportPage("squares", null, 2); assert.equal(a.items.length, 2); assert.ok(a.next);
  const c = await s.exportPage("squares", (await s.exportPage("squares", a.next, 2)).next, 2);
  assert.equal(c.items.length, 1); assert.equal(c.next, null); });
test("exportPage caps limit at EXPORT_PAGE_MAX and refuses unknown sections", ...);
test("profile history is capped at HISTORY_KEEP, achievements at ACHIEVEMENTS_KEEP", ...);
```

- [ ] **Step 2: Run it.** `node --test test-b0/store-port.test.mjs`. Expected: FAIL, `s.putProfile is not a function`.
- [ ] **Step 3: Implement.** Split the files as listed. `commit` validates every op with `checkOp` first, then applies the ops to the tables, then makes one `onChange()`. The file adapter writes `profiles` only when its table is non-empty.
- [ ] **Step 4: Run it, plus the old store tests.** `node --test test-b0/store-port.test.mjs test-b0/store.test.mjs test-b0/relay-foundations.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit.** `git add server/store relay-store.cjs src/config/relay-numbers.cjs test-b0/store-port.test.mjs && git commit -m "Store port: profiles, atomic commit, paged export"`

### Task 2: Server-issued ids and tickets

**Files:**
- Create: `server/identity/id-tickets.cjs`, `server/identity/identity-gate.cjs`, `server/config/secrets.cjs`
- Modify:
  - `server/protocol/message-router.cjs`: optional `identity` dependency; without it, today's step 4.
  - `server/http/routes.cjs`: `POST /ident` in the table, only when `idents` is given.
  - `net-server.js`: read `PAC_ID_KEY` / `PAC_ID_KEY_FILE` and wire everything.
- Modify: `src/config/relay-numbers.cjs` (`GUEST_ID_BYTES: 16`, `ACCOUNT_TICKET_MS: 43200000`, `TAB_MAX: 64`, `KEY_MAX: 200`, `IDENT_PER_MIN: 30`)
- Test: `test-b0/identity.test.mjs`

**Interfaces:**
- Produces `secretOf(env, name, fs) -> string|null`. It returns `env[name]`, or else the trimmed contents of the file at `env[name + "_FILE"]`, or else null. It never logs the value.
- Produces `new IdTickets({key, clock, accountTtlMs, idBytes})` with:
  - `issueGuest() -> {id: "g-" + base64url(idBytes random), key}`;
  - `forAccount(uid) -> {id: uid, key, exp}`;
  - `check(id, key) -> "guest"|"account"|null`.
  - `key = exp + "." + base64url(HMAC-SHA256(key, id + "|" + exp))`. A guest key has `exp = 0`, which means it never expires. The check uses `timingSafeEqual`.
- Produces `new IdentityGate({tickets, rawIds, idMax, sessions})` with:
  - `onIdent(ws, m)`, for `{t:"ident", id, key, tab}`.
    - A valid key sets `ws.cid = id`, `ws.kind`, `ws.tab`, calls `sessions.claim(id, tab, ws)` and replies `{t:"ident", k:"ok", id}`.
    - An expired account key replies `{t:"ident", k:"expired"}` and leaves no cid.
    - Anything else issues a guest and replies `{t:"ident", k:"new", id, key}`.
  - `rawId(ws, m)`, for today's raw `m.id`. It sets `ws.cid` only when `rawIds` is true and the id does not start with `"g-"`.
- Produces: `MessageRouter({..., identity?})`. When `identity` is given, step 4 becomes `identity.rawId(ws, m)` and `t:"ident"` is handled before `before`.
- Produces `POST /ident -> 200 {id, key}`, a new guest, limited to `IDENT_PER_MIN` per remote address.
- `net-server.js`:
  - `rawIds = !FIREBASE_PROJECT`;
  - when no id key is set, it uses `crypto.randomBytes(32)` and logs `"id key: random per start (guest ids reset on restart)"`.

- [ ] **Step 1: Write the failing test.**

```js
test("guest ticket checks; tampered id or key fails", () => {
  const g = t.issueGuest(); assert.match(g.id, /^g-[A-Za-z0-9_-]{22}$/);
  assert.equal(t.check(g.id, g.key), "guest");
  assert.equal(t.check("g-other", g.key), null); assert.equal(t.check(g.id, g.key + "x"), null); });
test("account ticket expires after ACCOUNT_TICKET_MS", () => { const a = t.forAccount("u1");
  assert.equal(t.check("u1", a.key), "account"); clock.now += 43200001; assert.equal(t.check("u1", a.key), null); });
test("secretOf reads NAME, then NAME_FILE, else null", ...);
test("router without identity keeps raw m.id (today)", ...);
test("raw id equal to a g- id is ignored even with rawIds", () => {
  gate.rawId(ws, {id: "g-abc"}); assert.equal(ws.cid, undefined); });            // Review Focus 1
test("raw id ignored when rawIds is false (auth on)", () => {
  gate.rawId(ws, {id: "u1"}); assert.equal(ws.cid, undefined); });               // Review Focus 1
test("ident with a bad key yields a new guest, never the asked id", () => {
  gate.onIdent(ws, {t:"ident", id:"u1", key:"0.bad", tab:"t1"});
  assert.equal(sent[0].k, "new"); assert.notEqual(ws.cid, "u1"); assert.match(ws.cid, /^g-/); }); // Review Focus 1
test("ident with an expired account key answers expired and sets no cid", ...);
test("tab and key longer than TAB_MAX / KEY_MAX are refused as bad", ...);
```

- [ ] **Step 2: Run it.** `node --test test-b0/identity.test.mjs`. Expected: FAIL, `Cannot find module '../server/identity/id-tickets.cjs'`.
- [ ] **Step 3: Implement** the three files with the signatures above. In the gate, use a `{guest, account}` table keyed by the `check` result.
- [ ] **Step 4: Run it, plus the old router test.** `node --test test-b0/identity.test.mjs test-b0/message-router.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Identity: server-issued ids with HMAC tickets"` (adding the files listed above).

### Task 3: AccountSessions, the newest tab wins (C1)

**Files:**
- Create: `server/identity/account-sessions.cjs`
- Modify: `net-server.js` (pass `sessions` to the gate; on close call `sessions.release(ws)`)
- Test: `test-b0/account-sessions.test.mjs`

**Interfaces:**
- Produces `new AccountSessions({send, closeCode: 4001})` with:
  - `claim(id, tab, ws)`. Every open socket of `id` whose `ws.tab !== tab` gets `{t:"ident", k:"elsewhere"}` and is closed with code 4001. Sockets of the same tab (its room socket plus its lobby socket) stay.
  - `release(ws)`;
  - `tabOf(id) -> string|null`.
- Seat takeover reuses today's resume: the older socket's close starts `ResumeWindow`, and the newer tab resumes the seat as after a reload.

- [ ] **Step 1: Write the failing test.**

```js
test("second tab of same id evicts the first with 4001 and elsewhere", () => {
  s.claim("u1","A",a1); s.claim("u1","A",a2); s.claim("u1","B",b1);
  assert.deepEqual(closed, [[a1,4001],[a2,4001]]); assert.equal(sent[0][1].k, "elsewhere"); assert.equal(s.tabOf("u1"), "B"); });
test("same tab's room and lobby sockets coexist", ...);
test("evicted sockets that close later do not release the new tab", () => {   // Review Focus 3
  s.claim("u1","A",a1); s.claim("u1","B",b1); s.release(a1); assert.equal(s.tabOf("u1"), "B"); });
test("different ids never evict each other", ...);
```

- [ ] **Step 2: Run it.** `node --test test-b0/account-sessions.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** with a `Map<id, {tab, sockets:Set}>`, held per instance.
- [ ] **Step 4: Run it.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Identity: newest tab of an id takes over"`

### Task 4: AuthPort with Firebase and fake adapters

**Files:**
- Create: `server/auth/auth-port.cjs` (JSDoc contract plus `checkAuthResult(r)`), `server/auth/fake-auth.cjs`, `server/auth/firebase-auth.cjs`, `server/firebase/firebase-app.cjs`
- Modify: `package.json` (add the `firebase-admin` dependency, exact version)
- Test: `test-b0/auth-port.test.mjs`, `test-b0/firebase-emulator.test.mjs` (gated)

**Interfaces:**
- Produces `AuthPort.verify(token:string) -> Promise<{uid:string, verified:boolean} | null>`. It returns null for any bad, expired or revoked token and never throws.
- Produces `new FakeAuth(table)`: `{token: {uid, verified}}`; unknown tokens give null.
- Produces `new FirebaseAuth({auth})`. It calls `auth.verifyIdToken(token, true)`. `verified = decoded.email_verified === true || decoded.firebase.sign_in_provider === "google.com"`. It returns only `{uid, verified}`; email and name are dropped.
- Produces `openFirebase({projectId, credentialsPath, fs, admin}) -> {auth, db}`.
  - It uses `admin.initializeApp({projectId, credential}, "pac-" + projectId)`.
  - The credential is read from `credentialsPath` when given.
  - The emulator hosts are read by firebase-admin itself from its own env (no class reads env).
- **node_modules:** today `node_modules` is a symlink to the old folder, which must not be touched. Before `npm install`, replace the symlink with a real directory: `rm node_modules && npm install`. Removing a symlink does not touch its target.

- [ ] **Step 1: Write the failing tests.**

```js
test("fake auth maps tokens, unknown -> null", ...);
test("firebase adapter keeps only uid and verified", async () => {
  const a = new FirebaseAuth({auth:{verifyIdToken: async () => ({uid:"u1", email:"x@y", name:"N", email_verified:false, firebase:{sign_in_provider:"google.com"}})}});
  assert.deepEqual(await a.verify("t"), {uid:"u1", verified:true}); });
test("unverified password account -> verified false", ...);
test("verifyIdToken throwing -> null", ...);
// firebase-emulator.test.mjs
const on = process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST;
test("emulator: real token verifies", {skip: on ? false : "skipped: set FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST"}, async () => {
  /* create user via admin.auth().createUser({emailVerified:true}), sign in via the emulator REST
     signInWithPassword, verify -> {uid, verified:true} */ });
```

- [ ] **Step 2: Run them.** `node --test test-b0/auth-port.test.mjs test-b0/firebase-emulator.test.mjs`. Expected: FAIL on the missing module. The emulator test reports skipped.
- [ ] **Step 3: Implement** the four files, and install the dependency as described.
- [ ] **Step 4: Run them.** Expected: PASS; the emulator test is skipped with the message.
- [ ] **Step 5: Commit.** `git commit -m "Auth port: Firebase and fake adapters"` (including `package.json` and `package-lock.json`).

### Task 5: ProfileBook, last seen and account squares that stay

**Files:**
- Create: `server/profile/profile-book.cjs`
- Modify:
  - `server/world/vacancy.cjs`: optional `keeps(pid) -> boolean` in the constructor, defaulting to `() => false`. `freeSquare` paths skip a square whose owner `keeps`. This covers the offline-owner rule and the grey rule for squares an account placed.
  - `server/compose/message-table.cjs`: `profile`.
  - `net-server.js`: load profiles right after `loadAll` and before `vacancy.ownersOfflineFrom(now)`, so account squares are kept from the first sweep; wire everything.
- Modify: `src/config/relay-numbers.cjs` (`SEEN_STEP_MS: 60000`)
- Test: `test-b0/profile-book.test.mjs`

**Interfaces:**
- Consumes: `store.loadProfiles/getProfile/putProfile` and the `Profile` type (Task 1); `ws.kind` (Task 2).
- Produces `new ProfileBook({store, clock, seenStepMs, historyKeep})` with:
  - `load(map)`;
  - `isAccount(pid)`: true when the profile exists;
  - `ensure(pid) -> Profile`, which creates it with zero stats;
  - `seen(pid)`: puts to the store only when `now - lastSeen >= SEEN_STEP_MS`;
  - `bump(pid, stat, n=1)`;
  - `addHistory(pid, {code, x, y, kind})`;
  - `view(pid) -> {stats, history, achievements, lastSeen}`.
- Produces message `{t:"profile"}`, which answers `{t:"profile", p: view(ws.cid)}` for an account and `{t:"profile", p:null}` for a guest.
- Produces Vacancy option `keeps: (pid) => profiles.isAccount(pid)`.
- Guests never get a profile. Profiles are created only by Task 8 on login.

- [ ] **Step 1: Write the failing test.**

```js
test("ensure creates zero stats and lastSeen", ...);
test("seen writes at most once per SEEN_STEP_MS", async () => { b.seen("u1"); clock.now += 59999; b.seen("u1");
  assert.equal(puts.length, 1); clock.now += 1; b.seen("u1"); assert.equal(puts.length, 2); });
test("history capped at HISTORY_KEEP keeping newest", ...);
test("vacancy without keeps frees as today", ...);
test("vacancy with keeps leaves an account's square after RESUME_MS offline", () => {
  /* owner u1 offline 2*RESUME_MS, room quiet */ v.sweepWorld(); assert.equal(grid.at(x,y).owner, "u1"); });
test("guest square still freed with keeps present", ...);
```

- [ ] **Step 2: Run it.** `node --test test-b0/profile-book.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it, plus the world tests.** `node --test test-b0/profile-book.test.mjs test-b0/vacancy*.test.mjs`. Expected: PASS. The old tests are untouched.
- [ ] **Step 5: Commit.** `git commit -m "Profiles: book, last seen, account squares stay"`

### Task 6: Stats from game events

**Files:**
- Create: `server/profile/profile-stats.cjs` (event listener to ProfileBook)
- Modify:
  - `server/world/conquest.cjs`: emit `mazeWon {cid, code, x, y, from}` and `mazeLost {cid, code, x, y}` on `RelayEvents`, next to today's `tellCid`;
  - `server/transit/transits.cjs`: emit `transitPaid {cid, owner, fee}` in `settleTransit`;
  - `server/rooms/lockstep.cjs` (`onLeave`) and `server/rooms/seats.cjs` (`expireAway`): emit `seatOut {r, seat, cid, dead}`;
  - `server/rooms/outcomes.cjs`: emit `defended {cid, code}` when the last attacker leaves an owned maze;
  - `net-server.js`: build `ProfileStats` with `events` and `profiles`.
- Test: `test-b0/profile-stats.test.mjs`

**Interfaces:**
- Consumes: `ProfileBook.bump/addHistory/isAccount` (Task 5); the existing `RelayEvents.on/emit`.
- Produces `new ProfileStats({events, profiles})`, a `{event: handler}` table that ignores non-accounts. It counts:
  - `games`: +1 on `seatOut`, and `deaths`: +1 when `dead`;
  - `wins` / `conquests`: on `mazeWon`, `wins` +1 when `from` is null (a grey maze) and `conquests` +1 when `from` is an owner; either way history gets `kind:"won"`;
  - on `mazeLost`, history gets `kind:"lost"`;
  - `defended` +1;
  - on `transitPaid`, `transitsPaid` +1 for the payer and `transitsEarned` +1 for the owner.
- The events are the only coupling; game modules never require profile code.

- [ ] **Step 1: Write the failing test.** Drive a fake `events` emitter:

```js
test("grey win counts wins and history won", ...);
test("taking an owned maze counts conquests for winner and history lost for loser", ...);
test("seatOut dead counts games and deaths", ...);
test("transitPaid counts payer and owner", ...);
test("guest events change nothing", ...);
test("conquest emits mazeWon with from", () => { /* real Conquest with stub deps */ });
```

- [ ] **Step 2: Run it.** `node --test test-b0/profile-stats.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** the emits (each one line beside existing code) and the table.
- [ ] **Step 4: Run it, plus the old tests.** `node --test test-b0/profile-stats.test.mjs test-b0/conquest*.test.mjs test-b0/transit*.test.mjs test-b0/lockstep*.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Profiles: stats and history from game events"`

### Task 7: PlayerMove, a guest's holdings to an account (D2, goal 4)

**Files:**
- Create: `server/identity/player-move.cjs`
- Modify: `relay-world.cjs` (`grid.moveOwner(from, to) -> sq[]`), `server/world/maze-records.cjs` (`moveOwner(from, to) -> rec[]`), `server/world/map-knowledge.cjs` (`moveList(from, to) -> cells`, a union), `relay-wallet.cjs` (`moveAll(from, to) -> delta`), `server/world/vacancy.cjs` (`forget(cid)`, which drops the `offSince` entry)
- Test: `test-b0/player-move.test.mjs`

**Interfaces:**
- Consumes: `store.commit` (Task 1); `vacancy.freeSquare(sq, why)`; `homes.homeOf`; `rooms` (the registry); `clients` (the socket set).
- Produces `new PlayerMove({grid, records, knowledge, wallets, homes, vacancy, store, rooms, clients})` with `move(from, to) -> Promise<void>`. In order:
  1. If `homes.homeOf(to)` exists, free the guest's home with `vacancy.freeSquare(home, "login")`. Its own save path stays as today.
  2. In memory: `grid.moveOwner`, `records.moveOwner`, `knowledge.moveList`, `wallets.moveAll`.
  3. One `store.commit`: a `square` op per moved square, a `record` op per moved record, `known` for `to`, a single `{k:"points", pid:to, delta, why:"login", ref:from}` (left out when delta is 0), and `{k:"dropPlayer", pid:from}`.
  4. Every socket with `cid === from` gets `cid = to`. Every room has `r.owner` / `r.creator` / its seat cids rewritten. Then `vacancy.forget(from)`.
- On a commit failure, memory stays moved and the next flush retries (Task 9 semantics).

- [ ] **Step 1: Write the failing test.** Use the real grid, records, knowledge and wallet with a memory store:

```js
test("guest with no account home: home and points move to uid", async () => { await m.move("g-a","u1");
  assert.equal(homes.homeOf("u1").code, home.code); assert.equal(wallets.points("u1"), 7); assert.equal(wallets.points("g-a"), 0); });
test("account already has a home: guest home freed, account home kept, points added once", async () => {
  assert.equal(grid.at(gx,gy).owner, null); assert.equal(wallets.points("u1"), 10+7);
  assert.equal((await store.getLedger("u1")).filter(e => e.why === "login").length, 1); });
test("other guest squares and known cells move to the account", ...);
test("one commit call carries all ops", ...);
test("seated in a live room: room keeps going under the new id", () => {           // Review Focus 2
  /* room r, seat 0 cid g-a, owner g-a, two sockets */ await m.move("g-a","u1");
  assert.equal(r.owner, "u1"); assert.equal(r.seats[0].cid, "u1"); assert.equal(ws.cid, "u1");
  lockstep.onInput(ws, {t:"I", ...}); assert.equal(relayed.length, 1); });
```

- [ ] **Step 2: Run it.** `node --test test-b0/player-move.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Each `move*` helper sits in its own module beside today's methods.
- [ ] **Step 4: Run it, plus the world tests.** `node --test test-b0/player-move.test.mjs test-b0/relay-world*.test.mjs test-b0/wallet*.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Login move: a guest's holdings go to the account in one commit"`

### Task 8: AccountDesk, login over the socket (D3)

**Files:**
- Create: `server/identity/account-desk.cjs`
- Modify:
  - `server/compose/message-table.cjs`: `auth`, `logout`;
  - `server/http/routes.cjs`: `GET /auth-config` returns `PAC_FIREBASE_WEB` JSON, or 404 when unset;
  - `net-server.js`: read `PAC_FIREBASE_PROJECT`, `PAC_FIREBASE_CREDENTIALS`, `PAC_FIREBASE_WEB`. Build `openFirebase` / `FirebaseAuth` only when the project is set; otherwise `auth = null`.
- Modify: `src/config/relay-numbers.cjs` (`TOKEN_MAX: 4096`, `AUTH_PER_MIN: 10`)
- Test: `test-b0/account-desk.test.mjs`

**Interfaces:**
- Consumes: `AuthPort.verify` (Task 4); `IdTickets.forAccount` and `AccountSessions.claim` (Tasks 2–3); `ProfileBook.ensure/seen` (Task 5); `PlayerMove.move` (Task 7).
- Produces `new AccountDesk({auth, tickets, sessions, profiles, mover, clock, tokenMax, perMin})` with:
  - `onAuth(ws, {token, tab})`, which replies by a kind table:
    - `{t:"auth", k:"off"}` when `auth` is null;
    - `k:"busy"` when over `AUTH_PER_MIN` per socket;
    - `k:"bad"` for a token that is null or too long;
    - `k:"unverified"`: the socket stays a guest (D3);
    - otherwise `profiles.ensure(uid)`, then a move from the guest (`ws.kind === "guest"` only), then `sessions.claim(uid, tab, ws)`, then `{t:"auth", k:"ok", id:uid, key}`.
  - `onLogout(ws)`: the socket goes back to unidentified and replies `{t:"auth", k:"out"}`. The page then re-idents with its guest entry (C3).
- A re-auth with a refreshed token renews the 12 h ticket (no move when `ws.cid === uid`).

- [ ] **Step 1: Write the failing test.**

```js
test("no auth configured -> off", ...);
test("unverified email -> unverified, cid unchanged, no move", ...);
test("verified guest -> ok, move called g-a->u1, profile ensured, ticket checks as account", ...);
test("re-auth same uid renews key, no second move", ...);
test("token over TOKEN_MAX -> bad, verify not called", ...);
test("11th auth in a minute -> busy", ...);
test("/auth-config 404 without web config, JSON with it", ...);
```

- [ ] **Step 2: Run it.** `node --test test-b0/account-desk.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it, plus the HTTP and router tests.** `node --test test-b0/account-desk.test.mjs test-b0/http*.test.mjs test-b0/message-router.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Login: AccountDesk verifies tokens and moves the guest"`

### Task 9: Firestore store adapter (goal 5, C5)

**Files:**
- Create:
  - `server/store/firestore-store.cjs`: the adapter, `openFirestoreStore`;
  - `server/store/firestore-layout.cjs`: doc paths and to/from-doc mappers;
  - `server/store/write-budget.cjs`: the daily write counter.
- Modify:
  - `relay-store.cjs`: `openStore({db, ...})` chooses Firestore when `db` is given, else today's memory/file choice;
  - `net-server.js`: when the project is set, pass `db`. If `store.loadAll()` rejects, log `"store: unreachable, not starting"` and exit 1.
- Modify: `src/config/relay-numbers.cjs` (`FS_BATCH_MAX: 500`, `FS_PAGE: 300`, `FS_DAILY_WRITES: 20000`, `FS_WARN_PCT: 80`)
- Test: `test-b0/firestore-store.test.mjs` (fake db), `test-b0/firebase-emulator.test.mjs` (add a gated store case)

**Interfaces:**
- Consumes: every method of the Task 1 port. The validation is `store-data.cjs` `checkData`, applied to what is read back.
- Layout:
  - `squares/{x},{y}` = sq;
  - `records/{code}` = rec;
  - `players/{pid}` = `{known:[cells], wallet:{points, ledger:[…≤ledgerKeep]}, profile?:Profile}`.
- Produces `openFirestoreStore({db, flushMs, ledgerKeep, clock, pageSize, batchMax, budget, log})`, which returns a store with the full port.
  - `loadAll` does a paged read (`orderBy(documentId()).startAfter().limit(FS_PAGE)`), fills the in-memory mirror and runs `checkData`.
  - Every put marks a doc dirty. A timer flushes at most once per `flushMs`, in WriteBatches of at most `FS_BATCH_MAX`.
  - `commit(ops)` applies the ops to the mirror and writes their docs in one WriteBatch right away.
  - `exportPage` reads the mirror (no Firestore read).
- Produces `new WriteBudget({max, warnPct, clock, log})` with:
  - `take(n) -> boolean`: false at the cap; the count resets at UTC midnight;
  - one log line on reaching `FS_WARN_PCT`.
- On a failed batch, its docs stay dirty and are retried next flush, with a single log line per failure streak.

- [ ] **Step 1: Write the failing test** with a fake `db` that records batches and can be told to fail:

```js
test("loadAll pages FS_PAGE docs at a time and returns the 4 sections", ...);
test("loadAll on a corrupt doc rejects with the checkData reason", ...);
test("many puts -> one flush per flushMs, batches of at most 500", ...);
test("commit writes one batch immediately", ...);
test("batch failure keeps docs dirty and the next flush retries", async () => {   // Review Focus 4
  db.failNext = true; await s.putSquare(sq); await tick(flushMs); assert.equal(db.committed.length, 0);
  await tick(flushMs); assert.equal(db.committed.length, 1); });
test("unreachable at start -> loadAll rejects", async () => {                     // Review Focus 4
  db.down = true; await assert.rejects(s.loadAll()); });
test("write budget stops at FS_DAILY_WRITES, warns once at 80%, resets next UTC day", ...);
test("exportPage makes no db reads", ...);
```

- [ ] **Step 2: Run it.** `node --test test-b0/firestore-store.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** the three files, and the `openStore` choice.
- [ ] **Step 4: Run it, plus the old store tests.** `node --test test-b0/firestore-store.test.mjs test-b0/store.test.mjs test-b0/store-port.test.mjs`. Expected: PASS. The emulator case is skipped without the env.
- [ ] **Step 5: Commit.** `git commit -m "Store: Firestore adapter with batched writes"`

### Task 10: Page identity, the id book and the ident client (D1)

**Files:**
- Create:
  - `src/app/identity/id-book.js`: localStorage `"pac.ids"` = one JSON record `{[id]: {key, kind, copy}}`; sessionStorage `"pac.me"` = this tab's id plus a tab token;
  - `src/app/identity/id-client.js`: `POST /ident` and the `ident` reply handling.
- Modify:
  - `src/adapters/net-relay/relay-net.js`: `createRelayNet` and `openPresence` take `ident: () => ({id, key, tab})`. When it is given, they send `{t:"ident", …}` first on open; without it, they behave as today.
  - `src/app/shell.js`: `useId(id)` so `cid` / `myId` / `conquestCode` follow it;
  - `src/app/main.js`: await the id before opening presence; wire the id book.
- Test: `test-b0/id-book.test.mjs`

**Interfaces:**
- Consumes: `POST /ident -> {id, key}` and the `{t:"ident", k}` replies (Task 2).
- Produces `new IdBook({local, session, makeTab})` with:
  - `mine() -> {id, key, kind}|null`, which reads `pac.me`, then that entry in `pac.ids`;
  - `adopt({id, key, kind})`;
  - `drop(id)`;
  - `entries() -> [{id, kind}]`, for "pick an existing player";
  - `setCopy(id, copy)`, a display copy only, never sent to the relay;
  - `tab()`.
  - Every storage access is in try/catch. A corrupt or blocked store reads as empty, and writes fail silently.
- Produces `new IdClient({book, fetch, url})` with:
  - `ensure() -> Promise<{id, key, tab}>`: uses `mine()`, or POSTs `/ident` and adopts the result;
  - `onIdent(m)`: a `{k: handler}` table for `new` (adopt), `expired` (drop the account entry, fall back to the guest entry), `elsewhere` (emit `"evicted"`) and `ok`.
- With `/ident` returning 404 (an old relay), `ensure` falls back to today's `randomUUID` CID, kept in memory.

- [ ] **Step 1: Write the failing test** with fake storages:

```js
test("new tab with empty storage asks /ident and stores one entry", ...);
test("reload keeps the tab's entry via sessionStorage", ...);
test("two tabs get two different guest ids in one pac.ids", ...);
test("corrupt pac.ids JSON -> treated empty, fresh guest", async () => {         // Review Focus 5
  local.setItem("pac.ids", "{oops"); const me = await c.ensure(); assert.match(me.id, /^g-/); });
test("storage that throws on every call -> fresh guest, no throw", ...);         // Review Focus 5
test("quota error on write -> play continues with the in-memory id", ...);       // Review Focus 5
test("relay-net sends ident before anything else when given", ...);
```

- [ ] **Step 2: Run it.** `node --test test-b0/id-book.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it, plus the page tests.** `node --test test-b0/id-book.test.mjs test-b0/shell*.test.mjs test-b0/relay-net*.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Page identity: id book and ident client"`

### Task 11: Page account, login UI in the lobby (goal 1, D3, C1, C3)

**Files:**
- Create:
  - `src/ports/auth.js`: the contract `signInGoogle()`, `signInEmail(email, pass)`, `signUpEmail(email, pass)`, `resetPassword(email)`, `resendConfirm()`, `signOut()`, `onToken(cb)`, `user() -> {verified}|null`;
  - `src/adapters/auth-firebase/firebase-auth.js`: Firebase JS SDK from `https://www.gstatic.com/firebasejs/${FIREBASE_SDK}/…`. `FIREBASE_SDK` is an exact version string frozen in this adapter, a dependency pin like `package.json` and not a game number: `src/config/numbers.js` feeds the rules hash. Token refresh is the SDK's own `onIdTokenChanged`, so there is no refresh number;
  - `src/adapters/auth-none/none-auth.js`: does nothing;
  - `src/app/account/model.js`, `commands.js`, `view.js`, `wire.js`.
- Modify:
  - `index.html`: templates `accountPanelTpl`, `accountFormTpl`, `accountProfileTpl`, `accountNoticeTpl`;
  - `src/lang/en.js` (and `bg.js` optional): the `account.*` keys;
  - `src/app/lobby.js`: mount the account panel;
  - `src/app/main.js`: fetch `/auth-config` and choose the adapter: 404 gives none-auth and no button.
- Test: `test-b0/account-page.test.mjs`

**Interfaces:**
- Consumes: `IdClient`, `IdBook` (Task 10); the `{t:"auth"}` replies and `{t:"profile"}` (Tasks 5, 8).
- Produces `AccountModel` with states `guest | signingIn | unverified | account | evicted`.
- Produces `AccountCommands({model, auth, net, book})`, which handles the commands `login`, `logout`, `resend`, `reset`, `profile`.
  - On `auth.onToken(token)` it sends `{t:"auth", token, tab}`.
  - It handles the replies with a `{k: handler}` table:
    - `ok`: adopt the account entry, state `account`;
    - `unverified`: state `unverified`, notice `account.confirmEmail`;
    - `bad` / `busy` / `off`: notice;
    - `out`: re-ident with the guest entry, state `guest` (C3).
  - On the `evicted` event: state `evicted`, notice `account.elsewhere`. The sockets do not reconnect by themselves; only the "Play here" button re-idents (C1).
- Produces `FIREBASE_ERR = {"auth/wrong-password": "account.err.wrong", "auth/user-not-found": "account.err.wrong", "auth/email-already-in-use": "account.err.taken", "auth/weak-password": "account.err.weak", "auth/too-many-requests": "account.err.busy", "auth/popup-closed-by-user": null}`. Any other code maps to `account.err.other`.
- The new lang keys (English wording):
  - `account.login` "Log in";
  - `account.google` "Continue with Google";
  - `account.email` "Email";
  - `account.password` "Password";
  - `account.signup` "Create account";
  - `account.forgot` "Forgot password?";
  - `account.resetSent` "Check your email to reset your password.";
  - `account.confirmEmail` "Confirm your email to keep your maze. Until then you play as a guest.";
  - `account.resend` "Send the email again";
  - `account.logout` "Log out";
  - `account.elsewhere` "You are playing in another tab or device.";
  - `account.playHere` "Play here";
  - `account.profile` "Your record";
  - the `account.stat.*` keys for the 7 stats;
  - the `account.err.*` keys.
- Guests are never asked to log in: the panel is one small button, and no screen blocks play.

- [ ] **Step 1: Write the failing test** with a fake auth port, net and DOM-free model/commands:

```js
test("ok reply -> account state, book adopts uid entry", ...);
test("unverified reply -> unverified state with confirmEmail notice", ...);
test("logout -> out -> guest entry re-idented", ...);
test("evicted tab does not reconnect until playHere", () => {                    // Review Focus 3
  cmds.onEvent("evicted"); clock.run(60000); assert.equal(net.opens, 0);
  cmds.run("playHere"); assert.equal(net.opens, 1); });
test("firebase error codes map to lang keys, unknown -> account.err.other", ...);
test("every account.* key the view uses exists in en.js", ...);
test("index.html has the four account templates", ...);
```

- [ ] **Step 2: Run it.** `node --test test-b0/account-page.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it, plus the lang and lobby tests.** `node --test test-b0/account-page.test.mjs test-b0/lang.test.mjs test-b0/lobby*.test.mjs`. Expected: PASS. If `lang.test` requires `KEYS` to equal the `en` keys, add the new keys to `KEYS` (a source file, not a test).
- [ ] **Step 5: Commit.** `git commit -m "Page: login, logout and profile in the lobby"`

### Task 12: Export command (goal 8, C5)

**Files:**
- Create: `tools/export-db.cjs`
- Modify: `server/http/routes.cjs` (`GET /export?section=&after=&limit=` → `store.exportPage`, always behind admin Basic auth even when `debugOpen`, because it is the whole database)
- Test: `test-b0/export-db.test.mjs`

**Interfaces:**
- Consumes: `store.exportPage` (Task 1); `Admin`'s Basic-auth check.
- Produces `node tools/export-db.cjs --url http://127.0.0.1:8787 --out file.json`.
  - The password comes from `PAC_ADMIN_PASS`, else `~/.pacman-admin-pass`, else the file named by `PAC_ADMIN_PASS_FILE`. It is never accepted as an argument.
  - It pages every section (`squares`, `records`, `known`, `wallets`, `profiles`) until `next` is null.
  - It writes `{v:1, squares, records, known, wallets, profiles?}` through `.tmp` and a rename.
  - Exit codes: 0 ok, 2 no password, 3 http error.
- The output loads with `PAC_DATA=file.json` (the JSON adapter), which is the round trip.
- Reads from the Firestore adapter cost 0 Firestore reads, because the export reads the relay's mirror. That keeps it inside Spark limits.

- [ ] **Step 1: Write the failing test.** Start a relay on an ephemeral port with a memory store and a known pass:

```js
test("/export without auth is 401 even with debugOpen", ...);
test("export-db pages 2500 squares with limit 1000 and writes a file openStore loads equal", ...);
test("export-db refuses to run with no password, exit 2", ...);
test("password never appears in argv or stdout", ...);
```

- [ ] **Step 2: Run it.** `node --test test-b0/export-db.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Export: paged JSON dump of the game database"`

### Task 13: Production containers (goal 6, goal 8 backup, C2)

**Files:**
- Create:
  - `deploy/Dockerfile.relay`: `node:24-slim`, `npm ci --omit=dev`, non-root user, `CMD ["node","net-server.js"]`.
  - `deploy/compose.prod.yml` with these services:
    - `relay`: secrets `admin_pass`, `firebase_sa`, `id_key`. Env `PAC_ADMIN_PASS_FILE`, `PAC_FIREBASE_CREDENTIALS=/run/secrets/firebase_sa`, `PAC_ID_KEY_FILE`, `PAC_FIREBASE_PROJECT`, `PAC_FIREBASE_WEB`. No published port.
    - `nginx`: `nginx:1.27-alpine` with the template.
    - `certbot`: webroot plus a 12 h `certbot renew` loop.
    - `backup`: the relay image running `tools/export-db.cjs` nightly into the `backups` volume, keeping `BACKUP_KEEP` files.
  - `deploy/nginx/site.conf.template`: `${PAC_DOMAIN}`; port 80 has only the ACME path plus a 301; on 443:
    - HSTS, `X-Content-Type-Options`, `Referrer-Policy`, and a CSP allowing gstatic and the Firebase auth hosts;
    - `limit_req` zones from `deploy/limits.env`;
    - `/room` proxied with `Upgrade`;
    - `/export`, `/drop` and `/debug` → 404 from outside;
    - static page from the `site` volume.
  - `deploy/nginx/init-cert.sh`: a dummy self-signed cert so nginx starts, then `certbot certonly --webroot`, then an nginx reload.
  - `deploy/limits.env`: `RATE_HTTP=10r/s`, `BURST_HTTP=40`, `RATE_IDENT=30r/m`, `BACKUP_KEEP=14`.
  - `deploy/.env.example`: `PAC_DOMAIN=`, `PAC_EMAIL=`, `PAC_FIREBASE_PROJECT=`, `PAC_FIREBASE_WEB=`. No secrets.
  - `deploy/firestore.rules`: `rules_version = '2'; service cloud.firestore { match /databases/{db}/documents { match /{d=**} { allow read, write: if false; } } }`.
  - `docs/server.md`, which covers:
    - Oracle VM setup (open 80/443);
    - DNS A record for the subdomain;
    - `cp deploy/.env.example deploy/.env`;
    - putting the secrets in `deploy/secrets/` (git-ignored);
    - deploying the rules with `firebase deploy --only firestore:rules`;
    - the one command `docker compose -f deploy/compose.prod.yml --env-file deploy/.env up -d`;
    - the same steps on a paid VPS;
    - restoring a backup with `PAC_DATA`;
    - exporting accounts with `firebase auth:export accounts.json --format=json --project <id>`, which includes password hashes; keep that file private.
- Modify: `.gitignore` (`deploy/.env`, `deploy/secrets/`)
- Test: `test-b0/deploy-files.test.mjs`

**Interfaces:**
- Consumes: the env names from Tasks 2, 4, 8 and 9; `tools/export-db.cjs` (Task 12).
- Produces the one command `docker compose -f deploy/compose.prod.yml --env-file deploy/.env up -d`.

- [ ] **Step 1: Write the failing test.** It checks files only (no docker needed):

```js
test("compose has relay, nginx, certbot, backup and no secret values", () => {
  for (const s of ["relay:", "nginx:", "certbot:", "backup:"]) assert.ok(y.includes(s));
  assert.doesNotMatch(y, /PAC_ADMIN_PASS=\S/); assert.match(y, /\/run\/secrets\/firebase_sa/); });
test("relay publishes no port; nginx publishes 80 and 443", ...);
test("nginx template uses ${PAC_DOMAIN} and no hard-coded domain", ...);
test("nginx blocks /export /drop /debug and upgrades /room", ...);
test("firestore.rules denies all", () => assert.match(rules, /allow read, write: if false/));
test(".gitignore covers deploy/.env and deploy/secrets/", ...);
test("docs/server.md has the one command and firebase auth:export", ...);
```

- [ ] **Step 2: Run it.** `node --test test-b0/deploy-files.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Write the files.**
- [ ] **Step 4: Run it.** Expected: PASS. If docker is present, also run `docker compose -f deploy/compose.prod.yml --env-file deploy/.env.example config -q`, which must exit 0.
- [ ] **Step 5: Commit.** `git commit -m "Deploy: nginx https, relay, certbot and nightly backup"`

### Task 14: Dev compose with the Firebase emulators (goal 7)

**Files:**
- Create:
  - `deploy/compose.dev.yml`: `emulators` (a `node:24-slim` image with `firebase-tools` pinned, running `firebase emulators:start --project demo-pacman --only auth,firestore`, ports 9099 and 8080) and `relay` (env `PAC_FIREBASE_PROJECT=demo-pacman`, `FIRESTORE_EMULATOR_HOST=emulators:8080`, `FIREBASE_AUTH_EMULATOR_HOST=emulators:9099`, `PAC_FIREBASE_WEB` pointing to the emulator, port 8787);
  - `firebase.json`: emulator ports, `firestore.rules` → `deploy/firestore.rules`;
  - `tools/dev-smoke.cjs`, which:
    1. creates a verified emulator user and signs it in through the emulator REST API;
    2. connects to the relay: ident, then auth;
    3. expects `{t:"auth", k:"ok"}`;
    4. asks for `profile` and expects non-null;
    5. exits 0.
- Modify: `src/adapters/auth-firebase/firebase-auth.js` (`connectAuthEmulator` when the web config carries `emulator`), `docs/server.md` (a "Dev" section)
- Test: `test-b0/dev-files.test.mjs`; the gated `test-b0/firebase-emulator.test.mjs` gets the relay-level case.

**Interfaces:**
- Consumes: everything above.
- Produces `docker compose -f deploy/compose.dev.yml up` and `node tools/dev-smoke.cjs --url ws://127.0.0.1:8787/room`.
- The `demo-` project id guarantees the emulators never reach real Firebase.

- [ ] **Step 1: Write the failing test:** `test("dev compose uses a demo- project and both emulator hosts", ...)`, `test("firebase.json points rules at deploy/firestore.rules", ...)`, and the gated `test("emulator: ident + auth + profile over a real relay", {skip: …})`.
- [ ] **Step 2: Run it.** `node --test test-b0/dev-files.test.mjs test-b0/firebase-emulator.test.mjs`. Expected: FAIL; the emulator test is skipped.
- [ ] **Step 3: Write the files.**
- [ ] **Step 4: Run it.** Expected: PASS. Then, with the dev compose up, run `node tools/dev-smoke.cjs`; it must print `ok` and exit 0.
- [ ] **Step 5: Commit.** `git commit -m "Dev: compose with Firebase emulators and smoke"`

### Task 15: Final verification

**Files:**
- Test: none new; this runs everything.

**Interfaces:**
- Consumes: all tasks.

- [ ] **Step 1: Run all unit tests.** `node test-b0/index.js`. Expected: all pass. Emulator tests report skipped.
- [ ] **Step 2: Run the emulator suite.** With `docker compose -f deploy/compose.dev.yml up -d emulators` running, set `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080` and `FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099`, then run `node --test test-b0/firebase-emulator.test.mjs`. Expected: PASS, none skipped.
- [ ] **Step 3: Run the full check with no Firebase env (today's mode).** `PAC_DEBUG_OPEN=1 zsh _v9-work/checkall.sh`. Expected: every gate green, the same count as before this plan.
- [ ] **Step 4: Check the core never knows Firebase.** `grep -rl "firebase" src/core server/rooms server/world server/transit server/join`. Expected: no output.
- [ ] **Step 5: Commit** any gate log the house style keeps: `git commit -m "Containers + login: final verification green"` (skip it when nothing changed).
