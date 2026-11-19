# SOLID split of the relay and the page — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split `net-server.js` (~3380 lines, one `startServer` closure) and `src/app/main.js` (~420 lines) into single-responsibility classes with constructor-injected dependencies, with byte-identical behaviour.

**Architecture:** Each responsibility becomes a class in `server/` (CommonJS `.cjs`) or `src/app/` (ES modules). `net-server.js` and `main.js` become composition roots. Dependencies point downward; where a lower class must tell a higher one something, it emits on `RelayEvents` (observer). The room object `r` stays plain data.

**Tech Stack:** Node 24 (CommonJS for the relay, ESM for the page), `ws`, `node --test`, Python/Playwright gates.

**Spec:** `docs/superpowers/specs/2026-11-19-solid-split-design.md` (a4711e1, owner approved). Read it first.

## Global Constraints

- Branch `conquest-a` in `~/projects/pacman-conquest`. Commit locally only, never push, no worktree. Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Behaviour is byte-identical:** wire messages (fields, order of sends), `pushLog` entries, console lines, hashes and rules ids, the data file (`PAC_DATA`) format, refusal reasons and their order, timer periods.
- Never edit `src/core/**`, `pacman-core.js`, the old page (`pac-*.js`, `pacman-scroll-maze.html`), or the existing `relay-*.cjs` modules (use them as they are). If a task seems to need one of these, stop and report.
- **Never edit an existing test.** Only add new test files. A red guard test means the refactor changed behaviour: fix the refactor, never the test.
- `module.exports = { startServer, trimRecords }` stays; `startServer(port)` returns a Promise of the http server; `node net-server.js` starts the relay as today.
- **Every `process.env.PAC_*` read stays at `startServer` time** (in-process tests set env vars before calling it). Classes take values through their constructor; no class reads `process.env`.
- **No module-level mutable state** in any new file: tests start several relays in one process. All state lives on instances.
- One class per file; a file stays under ~300 lines (split if it grows). Stateless helpers may stay plain functions exported from the class's module.
- Public method names = today's function names, with today's parameters (including `r` where today's function takes it). Call sites switch to `instance.method(...)`; **no leftover alias functions** in `net-server.js`.
- A class receives its collaborators in its constructor as an object (`new Transits({ wallets, rooms, clock, send, events })`). No shared "context" bag holding everything. No cycles: when A needs B and B needs A, the lower one emits an event on `RelayEvents` and the higher one subscribes in the composition root.
- While a collaborator is not yet extracted (it lives later in the task order), pass today's closure function into the constructor as a named function dependency (e.g. `dropRoom`); the task that extracts it swaps in the instance method.
- Time comes in as `clock` (`{ now(), setTimeout, clearTimeout, setInterval, clearInterval }`); the composition root passes the real one. Sending is today's `ws.send(JSON.stringify(...))` — keep it inside the classes that send today, or behind a `send(ws, msg)` dependency where a test needs to see it.
- Numbers in config. The relay-only numbers go in `src/config/relay-numbers.cjs` (**not** `numbers.js`, which feeds `DEFAULTS` and the rules hash): `HOME_MAX: 1024`, `SWEEP_DIV: 3`, `SWEEP_MIN_MS: 50`, `SWEEP_MAX_MS: 1000`, `COOL_MIN: 20`, `COOL_MAX: 6000`.
- No HTML in JS; dispatch tables, not nested `if` chains; player texts through `src/lang/*`.
- **Tests per task:** run only the new test file plus the guard tests the task names. Do not run `node --test test-b0/` or `checkall` before the final task.

## Guard tests (the behaviour net; never edited)

- Node, in `test-b0/`: `admin-relay`, `admin-watch`, `envelope`, `lang`, `lag-cut`, `numbers-relay`, `net-adapter`, `outcome`, `relay-siege`, `relay-b0`, `steward`, `world-fee`, `world-open`, `world-via`, `world-relay`, `xc-hold` (all `.test.mjs`).
- Python in `test-b0/`: `test-admin.py`, `test-siege.py`, `test-probe-plugin.py`, `test-b0-owned.py`, `test-ghost-types.py`, `test-world.py`.
- Root and `_v9-work`: `PAC_DEBUG_OPEN=1 zsh _v9-work/checkall.sh` (25 gates), plus the Python page tests that start the relay (`test-3p-chain.py`, `test-drop-2tab.py`, `test-lan4.py`, `test-hotjoin-e2e.py`, `test-pvp-kill.py`, `test-lobby-chips.py`, `test-rejoin-url.py`, `test-rejoin-slow.py`, `test-solo-start.py`, `test-slow-solo.py`).
- They use only `startServer`, `trimRecords`, the HTTP routes and the socket protocol. A task that finds one reaching into moved code stops and reports.

## Review Focus

1. **Env read time:** a test sets `PAC_ENDED_MS` (or any `PAC_*`) after `require("./net-server.js")` and before `startServer`; the value must take effect. Pinned in Task 1 (`RoomRegistry` gets `endedMs` from the constructor) and checked by every reviewer.
2. **Two relays in one process:** two instances of any class share nothing. Pinned in Task 1 (`two registries are independent`) and Task 3.
3. **Saved data shape:** `recToStore` and the grid writes produce exactly today's JSON keys; a data file written before the split loads after it. Pinned in Task 3.
4. **Refusal order in join:** a request that fails two checks gets today's first refusal. Pinned in Task 13.
5. **Message order on a socket:** `admin` login is handled before identity, and an admin socket never gets a CID; an unknown `t` is ignored. Pinned in Task 14.

---

### Task 1: Foundations — relay numbers, events, room registry, archive ring

**Files:**
- Create: `src/config/relay-numbers.cjs`, `server/events.cjs`, `server/rooms/room-registry.cjs`, `server/rooms/archive-ring.cjs`
- Modify: `net-server.js` (the `rooms`, `ended`, `ENDED_MS`, `nickRooms`, `ARCH`, `archBytes`, `archPush` block, ~746-780; `HOME_MAX` 1458, `SWEEP_MS` 1606, `COOL_MIN/COOL_MAX` 1869 read from the new config)
- Test: `test-b0/relay-foundations.test.mjs`

**Interfaces:**
- Produces:
  - `relay-numbers.cjs` exports `{ HOME_MAX, SWEEP_DIV, SWEEP_MIN_MS, SWEEP_MAX_MS, COOL_MIN, COOL_MAX }` (frozen) and `sweepMs(resumeMs) -> clamp(round(resumeMs / SWEEP_DIV), SWEEP_MIN_MS, SWEEP_MAX_MS)`.
  - `class RelayEvents { on(name, fn); emit(name, ...args) }` — synchronous, listeners in subscription order.
  - `class RoomRegistry({ endedMs, clock })`: `rooms` (the Map, same object `net-server` used), `get(code)`, `set(code, r)`, `delete(code)`, `values()`, `has(code)`; `markEnded(code, info)`, `endedInfo(code)` (null after `endedMs`; `endedMs` 0 = never); `nickRoom(nick)`, `setNickRoom(nick, code)`, `dropNick(nick)`.
  - `class ArchiveRing({ maxRooms, maxBytes })`: `push(entry)` with today's two caps (`PAC_ARCH`, `PAC_ARCH_BYTES`) and exact byte accounting; `list()`; `bytes()`.

- [ ] **Step 1: Write the failing tests** — `sweepMs matches the old formula` (`sweepMs(15000) === 1000`, `sweepMs(90) === 50`, `sweepMs(1500) === 500`); `events fire in order`; `two registries are independent`; `ended expires after endedMs` (fake clock); `endedMs 0 keeps the old behaviour` (no refusal record); `nick maps to one room`; `archive ring keeps both caps` (count cap and byte cap each evict the oldest; `bytes()` equals the sum of kept entries).
- [ ] **Step 2: Run** `node --test test-b0/relay-foundations.test.mjs` — expected FAIL (modules missing).
- [ ] **Step 3: Implement** the four files; in `net-server.js` construct them inside `startServer` (env read there), replace every use of the old variables with the instances. The old `HOME_MAX`/`SWEEP_MS`/`COOL_MIN`/`COOL_MAX` literals read from `relay-numbers.cjs`.
- [ ] **Step 4: Run** the new test plus guards `relay-b0`, `world-relay`, `numbers-relay` — expected PASS.
- [ ] **Step 5: Commit** `Реле: основи — числата на релето, събития, регистър на стаите, оглед-пръстен`

### Task 2: RoomTimeline and RoomMaps

**Files:**
- Create: `server/rooms/room-timeline.cjs`, `server/rooms/room-maps.cjs`
- Modify: `net-server.js` (top-level `revivalTick`, `pushLog`, `pauseSend`, `spanOpen`, `cutOn`, `topOf`, `seedTop`, `spanClose`, `backKind`, `zeroInHole`, ~353-505; closure `MAZES`, `rulesMapOf`, `geoOf`, `oldMapOf`, `mapOnlyOf`, `mapOptsOf`, `bundleOf`, ~970-1027)
- Test: `test-b0/room-timeline.test.mjs`, `test-b0/room-maps.test.mjs`

**Interfaces:**
- Produces: `class RoomTimeline()` with the functions above as methods, same parameters (they take `r` already; no state of their own — a class so the composition root injects one instance). `class RoomMaps({ maps, mazesDir, newCore, pacCore })` with `rulesMapOf`, `geoOf`, `oldMapOf`, `mapOnlyOf`, `mapOptsOf`, `bundleOf`; the `MAZES` cache is instance state.

- [ ] **Step 1: Write the failing tests** — timeline: `pushLog appends with today's shape`, `spanOpen then spanClose records the hole`, `zeroInHole fills unfinalised ticks with 0`, `backKind tells a resume from a take-over`, `seedTop starts a returning seat at its BACK tick`. maps: `empty declaration on a rules room is the default map`, `WxH declaration is refused like a missing file`, `missing file is refused with a reason`, `bundleOf of a rules room carries mode next to the envelope`.
- [ ] **Step 2: Run** both files — FAIL.
- [ ] **Step 3: Implement** and switch call sites.
- [ ] **Step 4: Run** new tests plus guards `relay-b0`, `envelope`, `lag-cut`, `steward` — PASS.
- [ ] **Step 5: Commit** `Реле: RoomTimeline и RoomMaps`

### Task 3: MazeRecords and HomeSquares

**Files:**
- Create: `server/world/maze-records.cjs`, `server/world/home-squares.cjs`
- Modify: `net-server.js` (top-level `onSquare`, `trimRecords` — keep `trimRecords` exported from `net-server.js` by re-export; closure `HOME_MAX`, `cellOf`, `grid`, `homeSq`, `storeErr`, `saveGrid`, `placeHome`, `mazes`, `recCell`, `recAt`, `ownedBy`, `recToStore`, `saveRec`, `putRec`, `dropRec`, `mazeCodeOf`, `starterOk`, `ownedRec`, ~1458-1545, 1620; the load at the end of `startServer`)
- Test: `test-b0/maze-records.test.mjs`, `test-b0/home-squares.test.mjs`

**Interfaces:**
- Consumes: `relay-numbers.cjs` `HOME_MAX`; `relay-store.cjs` store; `relay-world.cjs` `createGrid`.
- Produces: `class MazeRecords({ store, homeMax, onStoreErr })`: `load(records, pluginsFor)`, `recAt(x, y)`, `ownedBy(cid)`, `ownedRec(r)`, `recToStore(rec)`, `putRec(rec)`, `dropRec(code)`, `mazeCodeOf(...)`, `starterOk(...)`, `get(code)`, `values()`; exports `trimRecords(recs, max)` and `onSquare(rec)`. `class HomeSquares({ store, world, rnd, onStoreErr })`: `load(squares)`, `cellOf(x, y)`, `homeSq(cid)`, `placeHome(cid)`, `saveGrid(...)`, `grid` (the `createGrid` result).

- [ ] **Step 1: Write the failing tests** — `recToStore keeps today's keys` (exact key list of a stored record, `pluginSet` dropped); `putRec trims to HOME_MAX oldest first`; `a record off the grid is kept but not on a cell`; `recAt finds by square`; `two MazeRecords are independent`; `placeHome gives the same square twice for one CID`; `placeHome writes through the store`; `a data file from before the split loads` (feed a fixture `{squares, records}` captured from today's store shape).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** and switch call sites (the startup load uses `records.load` / `homes.load`).
- [ ] **Step 4: Run** new tests plus guards `world-relay`, `world-open`, `world-fee` — PASS.
- [ ] **Step 5: Commit** `Реле: хранилище на лабиринтите и домовете`

### Task 4: MapKnowledge

**Files:**
- Create: `server/world/map-knowledge.cjs`
- Modify: `net-server.js` (`known`, `addKnown`, `forgetCell`, `mapOf`, `pushMap`, `knowersOf`, `pushKnowers`, `whoseOf`, `labelOf`, ~1470-1500, 1648-1680, 1982-1990)
- Test: `test-b0/map-knowledge.test.mjs`

**Interfaces:**
- Consumes: `HomeSquares`, `MazeRecords`, a `socketsOf(cid)` function (today's way of finding a CID's live sockets).
- Produces: `class MapKnowledge({ homes, records, store, socketsOf })`: `load(known)`, `addKnown(cid, cell)`, `forgetCell(cell)`, `mapOf(cid)`, `pushMap(cid)`, `knowersOf(cell)` backed by a reverse index kept in step with `known`, `pushKnowers(cell)`, `whoseOf(...)`, `labelOf(...)`.

- [ ] **Step 1: Write the failing tests** — `knowersOf matches a scan of known` (after adds and a forget, the index equals the brute-force answer); `mapOf marks mine, foreign, empty`; `pushMap sends one map message to each live socket of the CID`; `forgetCell removes the cell from every list and the index`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** and switch call sites.
- [ ] **Step 4: Run** new test plus `world-relay`, `world-open` — PASS.
- [ ] **Step 5: Commit** `Реле: MapKnowledge — кой какво знае за картата`

### Task 5: Vacancy

**Files:**
- Create: `server/world/vacancy.cjs`
- Modify: `net-server.js` (`quiet`, `seenRoom`, `offSince`, `sqOfRoom`, `roomLive`, `markRoom`, `cidOnline`, `freeSquare`, `sweepWorld`, `cidMaybeGone`, `SWEEP_MS`, `sweepTimer`, ~1547-1612; the startup `offSince` fill)
- Test: `test-b0/vacancy.test.mjs`

**Interfaces:**
- Consumes: `RoomRegistry`, `HomeSquares`, `MazeRecords`, `MapKnowledge`, `clock`, `sweepMs(resumeMs)`, and the not-yet-extracted `dropRoom` as a function dependency.
- Produces: `class Vacancy({ rooms, homes, records, knowledge, clock, resumeMs, dropRoom, cidOnline })`: `start()` (starts the sweep timer, period `sweepMs(resumeMs)`), `markRoom(r)`, `cidMaybeGone(cid)`, `ownersOfflineFrom(now)` (the startup fill), `freeSquare(sq)`, `sweepWorld()`.

- [ ] **Step 1: Write the failing tests** (fake clock) — `an owner offline longer than the limit loses the square`; `an owner back in time keeps it`; `a quiet room's square frees after the limit`; `freeSquare drops the room and tells the knowers`; `after a restart every owner counts as offline from start`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** and switch call sites; `start()` is called where `setInterval(sweepWorld, …)` runs today.
- [ ] **Step 4: Run** new test plus `world-relay`, `world-open` — PASS.
- [ ] **Step 5: Commit** `Реле: Vacancy — освобождаване на изоставени квадрати`

### Task 6: Cooldowns, Transits, PortalEntry

**Files:**
- Create: `server/transit/cooldowns.cjs`, `server/transit/transits.cjs`, `server/portal/portal-entry.cjs`
- Modify: `net-server.js` (`cools`, `coolSeat`, `coolLeft`, `COOL_MIN/MAX`; `toCid`, `entered`, `settleTransit`, `tellTransit`, `truceOffAt`, `endTransit`, `endTransits`, `onEarned`, `alertOwner`; `VIA_HOWS`, `VIA_FITS`, `viaCheck`, `foreign`, `onBeyond`, ~1636-1800, 1977-2035)
- Test: `test-b0/cooldowns.test.mjs`, `test-b0/transits.test.mjs`, `test-b0/portal-entry.test.mjs`

**Interfaces:**
- Consumes: `relay-wallet.cjs` wallets, `feeOf`, `RoomRegistry`, `MazeRecords`, `HomeSquares`, `MapKnowledge`, `RelayEvents`, `clock`.
- Produces:
  - `class Cooldowns({ clock, min, max })`: `coolSeat(...)`, `coolLeft(...)`.
  - `class Transits({ wallets, feeOf, records, rooms, events, clock })`: `entered`, `settleTransit`, `tellTransit`, `truceOffAt`, `endTransit(r, seat)`, `endTransits(r)`, `onEarned`, `alertOwner`, `toCid`. `endTransit` emits `events.emit("transitEnded", r, seat)` where today it calls `dropXC` on the queued commands aimed at the seat; the composition root subscribes today's closure code until Task 7.
  - `class PortalEntry({ homes, records, knowledge, rooms })`: `viaCheck(via, ...)`, `foreign(...)`, `onBeyond(ws, m)`; `VIA_HOWS`, `VIA_FITS` as instance-free module constants.

- [ ] **Step 1: Write the failing tests** — cooldowns: `cool is clamped to COOL_MIN..COOL_MAX`, `coolLeft counts down with the clock`. transits: `settle pays the owner the fee`, `endTransit emits transitEnded with the room and seat`, `earned is capped by WALLET_EARN_MAX`, `going back within the resume window pays no new fee`. portal entry: `unknown how is refused`, `own maze is not an attack`, `each VIA_FITS row accepts its case and refuses the others`, `beyond answers whose/code/map of the neighbour`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** and switch call sites.
- [ ] **Step 4: Run** new tests plus `world-fee`, `world-via`, `world-open` — PASS.
- [ ] **Step 5: Commit** `Реле: изчакване, транзит и проверка на портала`

### Task 7: OwnerCommands

**Files:**
- Create: `server/owner/owner-commands.cjs`
- Modify: `net-server.js` (`seatLive`, `reserved`, `carrierOf`, `carrierFor`, `noteSeatCid`, `holds`, `dropXC`, `carryXC`, `selfStampXC`, `XC_LANDED`, `xcLanded`, `armXC`, `holdXC`, `onXC`, ~787-907, 2176-2219; the `transitEnded` subscription)
- Test: `test-b0/owner-commands.test.mjs`

**Interfaces:**
- Consumes: `relay-xc.cjs` (`targetOf`, `aimedAt`, `aimOk`), `Transits` (`truceOffAt`), `RelayEvents`, `clock`, the `PAC_XC_HOLD` value.
- Produces: `class OwnerCommands({ transits, events, clock, xcHoldMs })` with the methods above (`XC_LANDED` is a per-kind dispatch table). In its constructor it subscribes `events.on("transitEnded", (r, seat) => …)` to drop the commands aimed at that seat, answering `ok:false` as today. `seatLive` and `reserved` go here only if no earlier class owns them; Task 9's `Seats` takes them over and this class then receives them from `Seats`.

- [ ] **Step 1: Write the failing tests** — `the carrier is the lowest live seat`; `the target never carries a command aimed at it`; `the relay stamps it itself when the target is the only live seat`; `a truceOff to a seat with no transit is refused at once`; `transitEnded drops queued commands aimed at the seat and answers ok:false`; `a landed truceOff tells the owner transitOff`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** and switch call sites.
- [ ] **Step 4: Run** new test plus `xc-hold`, `world-fee`, `world-via` — PASS.
- [ ] **Step 5: Commit** `Реле: OwnerCommands — заповедите на собственика`

### Task 8: Conquest

**Files:**
- Create: `server/world/conquest.cjs`
- Modify: `net-server.js` (`pinGhosts`, `seatAttacks`, `attackersIn`, and the ownership-change paths inside `settleO` and around ~2306-2447: grey-maze win, normal win, STARTER)
- Test: `test-b0/conquest.test.mjs`

**Interfaces:**
- Consumes: `MazeRecords`, `HomeSquares`, `MapKnowledge`, `RoomTimeline.pushLog`, `cidTag`.
- Produces: `class Conquest({ records, homes, knowledge, timeline, rooms })`: `pinGhosts(r)`, `seatAttacks(r, seat)`, `attackersIn(r)`, `winGrey(r, seat, ...)`, `winOwned(r, seat, ...)`, `starterFor(cid, r)`. Each `win*` keeps **its own** order of messages, log entries and console lines exactly as today (spec: no merge into one `handOver`).

- [ ] **Step 1: Write the failing tests** — `grey win: lost, then STARTER, then owned, in that order`; `owned win: OWNER, lost, owned, then STARTER only when the maze has a record`; `STARTER gives the loser a new home square`; `pinGhosts keeps one ghost set`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** and switch call sites.
- [ ] **Step 4: Run** new test plus `world-relay`, `relay-siege`, `outcome` — PASS.
- [ ] **Step 5: Commit** `Реле: Conquest — смяна на собственика`

### Task 9: Seats and SnapJudge

**Files:**
- Create: `server/rooms/seats.cjs`, `server/rooms/snapshots.cjs`
- Modify: `net-server.js` (top-level `releaseSeat`, `notePos`; closure `clearRoomTimers`, `seatLive`, `reserved`, `liveCount`, `seatsChanged`, `cutSeat`, `expireAway`, `lagSweep`, `lagIv`; `moveBase`, `noteH`, `judgeSnap`, `refuseSnap`, `acceptSnap`, `endSwap`, `siegeNow`, `onSnap`; the socket `close` handler's resume window ~3250-3330)
- Test: `test-b0/seats.test.mjs`, `test-b0/snapshots.test.mjs`

**Interfaces:**
- Consumes: `RoomTimeline`, `RoomRegistry`, `OwnerCommands`, `Transits`, `clock`, the env values `PAC_RESUME_MS`, `PAC_AWAY_MS`, `PAC_LAG_CUT`, `PAC_STALE_MS`, and the not-yet-extracted `sleepRoom`/`wipeRoom` as function dependencies.
- Produces: `class Seats({...})` with the seat methods above plus `onClose(ws)` (the close handler body) and `start()` (the lag interval). `class SnapJudge({ timeline, rooms, clock })` with the snap methods. `OwnerCommands` now receives `seatLive`/`reserved` from `Seats`.

- [ ] **Step 1: Write the failing tests** — seats: `a seat with a live socket is live, a hole is not`; `the owner's seat is never handed to another identity`; `a dropped seat gets the resume window, then becomes a hole`; `an away seat is cut at a common tick`; `lagSweep cuts a seat past the lag limit`. snapshots: `a snap matching the other seats is accepted`; `a mismatching snap is refused`; `a silent seat stops holding a final snap back`; `the swap guard ends at the socket's next bundle, leave or close`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** and switch call sites.
- [ ] **Step 4: Run** new tests plus `lag-cut`, `steward`, `relay-b0`, `relay-siege` — PASS.
- [ ] **Step 5: Commit** `Реле: Seats и SnapJudge`

### Task 10: Outcomes and Lockstep

**Files:**
- Create: `server/rooms/outcomes.cjs`, `server/rooms/lockstep.cjs`
- Modify: `net-server.js` (`oFrontier`, `oLowest`, `stalled`, `oState`, `noteTop`, `noteFrom`, `onOutcome`, `settleO`; top-level `relayOnly`, `relayCmd`, `doStart`, `joinFeasible`; the `start`, `resume`, `leave`, `X`, `I`, `N`, `F`, `H`, `p` handling ~2955-3250)
- Test: `test-b0/outcomes.test.mjs`, `test-b0/lockstep.test.mjs`

**Interfaces:**
- Consumes: `Seats`, `RoomTimeline`, `Conquest`, `OwnerCommands`, `Transits`, `ArchiveRing`.
- Produces: `class Outcomes({...})` with the outcome methods; `class Lockstep({...})` with `doStart(r)`, `joinFeasible(r)`, `relayCmd(r, tick, seat, ws)`, and one handler per message type: `onStart(ws, m)`, `onResume(ws, m)`, `onLeave(ws, m)`, `onX(ws, m)`, `onI(ws, m)`, `onN(ws, m)`, `onF(ws, m)`, `onH(ws, m)`, `onP(ws, m)`. `RELAY_ONLY` stays shared with the page through the module it is in today.

- [ ] **Step 1: Write the failing tests** — outcomes: `the outcome waits for the lowest frontier`; `a stalled seat does not block the outcome`; `a win in a conquest room hands over through Conquest`. lockstep: `start begins the round for all seats`; `a relay-only command is not forwarded`; `resume returns the seat at its BACK tick`; `leave frees the seat and ends its transit`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** and switch call sites (the socket handler calls the `on*` methods).
- [ ] **Step 4: Run** new tests plus `outcome`, `relay-b0`, `relay-siege`, `steward` — PASS.
- [ ] **Step 5: Commit** `Реле: Outcomes и Lockstep`

### Task 11: RoomSleep

**Files:**
- Create: `server/rooms/room-sleep.cjs`
- Modify: `net-server.js` (`killRoom`, `canSleep`, `sleepRoom`, `allGone`, `wipeRoom`, `restRoom`, `sleepBundleOf`, `wakeRoom`, `buildOwnedRoom`, `reviveOwned`, `dropRoom`, `watchAsleep`, `watchRunning`, ~933-969, 1186-1240, 1371-1457, 1801-1868, 1883-1935); swap the function dependencies given to `Vacancy` and `Seats` for this instance's methods
- Test: `test-b0/room-sleep.test.mjs`

**Interfaces:**
- Consumes: `RoomRegistry`, `RoomMaps`, `MazeRecords`, `Seats`, `ArchiveRing`, `clock`.
- Produces: `class RoomSleep({...})` with the methods above.

- [ ] **Step 1: Write the failing tests** — `the last seat gone: a room with a snap sleeps, else it is forgotten`; `wake rebuilds the room from its sleep bundle`; `buildOwnedRoom from a stored record gives today's room fields`; `killRoom marks the code ended`; `a watcher of a sleeping room gets today's answer`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** and switch call sites.
- [ ] **Step 4: Run** new test plus `world-relay`, `relay-b0`, `steward`, `admin-watch` — PASS.
- [ ] **Step 5: Commit** `Реле: RoomSleep — сън и събуждане на стаите`

### Task 12: AdminFeed and HttpRoutes

**Files:**
- Create: `server/admin/admin-feed.cjs`, `server/http/routes.cjs`
- Modify: `net-server.js` (top-level `onAdmin`; closure `adminH`, `adminListOut`, `adminListening`, `adminSend`, `adminIv`, `adminWatch`, `namesOut`, `sendNames`, `ADMIN_MSG`; the `http.createServer` handler ~619-745 and `debugAllowed`)
- Test: `test-b0/admin-feed.test.mjs`, `test-b0/http-routes.test.mjs`

**Interfaces:**
- Consumes: `relay-admin.cjs`, `relay-roommap.cjs`, `RoomRegistry`, `RoomSleep`, the admin password source as today (never logged).
- Produces: `class AdminFeed({...})`: `onAdmin(ws, m)`, `adminSend(c)`, `adminWatch(ws, m)`, `sendNames(r)`, `handles(t)`, `handle(ws, m)` (the `ADMIN_MSG` table), `start()` (the list interval). `class HttpRoutes({ root, debugOpen, rooms, ... })`: `handle(req, res)` dispatching on a `{path: handler}` table; static files as today.

- [ ] **Step 1: Write the failing tests** — admin: `a wrong password is refused and the socket stays non-admin`; `an admin socket gets the list right after login`; `an admin message type is ignored on a non-admin socket`. routes: `/rooms lists live rooms with today's fields`; `/room-map?code= returns only the map name`; `/debug needs the admin password unless debugOpen`; `an unknown path falls through to static files`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** and switch call sites.
- [ ] **Step 4: Run** new tests plus `admin-relay`, `admin-watch`, `world-open` — PASS.
- [ ] **Step 5: Commit** `Реле: AdminFeed и HttpRoutes`

### Task 13: JoinFlow

**Files:**
- Create: `server/join/join-flow.cjs`, `server/join/steps.cjs`
- Modify: `net-server.js` (the `join` and `create` handling ~2497-2955, `giveSeat` ~2045-2175, `sendX`, `refuse`, `refuseC`, `keyed`)
- Test: `test-b0/join-flow.test.mjs`

**Interfaces:**
- Consumes: everything above that join touches today.
- Produces: `steps.cjs` exports an **ordered array** of steps `{ name, kind: "check" | "act", run(ctx) -> null | { refuse: reasonKey } }`, where `ctx` is the per-request object `{ ws, m, r, ... }` built for one join (not a shared bag). `class JoinFlow({ steps, ...collaborators })`: `onJoin(ws, m)`, `onCreate(ws, m)` — run the steps in order, stop at the first refusal and send it exactly as today. A `check` step must not change state; an `act` step may.
- **Before writing code**, list today's order as it actually is in the code (revive from record, portal `via`, cooldown, fee, private, proto, rules, map, `worldOpts`, close a dead/old room, create/seat — in the code's real order, which differs from the spec's list) at the top of `steps.cjs` as a comment, and keep it.

- [ ] **Step 1: Write the failing tests** — `steps run in today's order` (names array equals the documented list); `a request failing two checks gets today's first refusal` (e.g. a bad proto and a bad rules hash: the refusal today's code gives first); `the fee is taken before the refusals that follow it today`; `a check step changes nothing` (snapshot of collaborators before/after each check on a refusing input); `create on a dead code makes a new room`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** and switch the socket handler to `JoinFlow`.
- [ ] **Step 4: Run** new test plus `world-via`, `world-fee`, `world-open`, `relay-b0`, `envelope`, `net-adapter` — PASS.
- [ ] **Step 5: Commit** `Реле: JoinFlow — влизането като верига от стъпки`

### Task 14: MessageRouter and the composition root

**Files:**
- Create: `server/protocol/message-router.cjs`
- Modify: `net-server.js` → only `startServer(port)` (build the instances in dependency order, subscribe events, load data, wire `wss` to the router and `srv` to the routes, listen) plus the `require.main` block and exports. Target ≤ ~250 lines. The top-level helpers still left (`feeOf`, `deadOf`, `rulesHexOf`, `coreOf`, `isPlainOpts`, `cidTag`) move to the module of the class that uses them, or to `server/util.cjs` if used by several.
- Test: `test-b0/message-router.test.mjs`

**Interfaces:**
- Produces: `class MessageRouter({ admin, identity, table })`: `onMessage(ws, buf)` — parse JSON (bad JSON ignored), then today's fixed order: `admin` login → `admin.handles(t)` on an admin socket → identity (`m.id` → `ws.cid`, sliced to 40, never on an admin socket) → `table[m.t]` (`home`, `snap`, `O`, `XC`, `beyond`, `map`, `earned`, `wallet`, `join`, `create`, `start`, `resume`, `leave`, `X`, `I`, `N`, `F`, `H`, `p`); an unknown type is ignored.

- [ ] **Step 1: Write the failing tests** — `admin login is handled before identity and never sets a CID`; `the id is cut to 40 characters`; `each listed type reaches its handler once`; `an unknown type is ignored`; `bad JSON is ignored`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** the router and reduce `net-server.js` to the composition root. Check: `wc -l net-server.js` ≤ ~250; `grep -c "function " net-server.js` small; no leftover alias functions.
- [ ] **Step 4: Run** new test plus all Node guard tests listed above (one `node --test` call naming them) — PASS.
- [ ] **Step 5: Commit** `Реле: MessageRouter; net-server.js е само сглобяване`

### Task 15: Page — PageState, SignalRouter, SessionHooks

**Files:**
- Create: `src/app/session/page-state.js`, `src/app/signals.js`, `src/app/session/session-hooks.js`
- Modify: `src/app/main.js` (the variables `cur`, `owned`, `lastSnap`, `mine`, `homeCode`, `curCode`, `presence`, `lobby`, `warm`; `takeWarm`, `ensurePresence`, `onSignal`; `hooks(net)`)
- Test: `test-b0/page-state.test.mjs`, `test-b0/signals.test.mjs`, `test-b0/session-hooks.test.mjs`

**Interfaces:**
- Produces:
  - `class PageState` — owns those variables; getters/setters plus `takeWarm()`, `addMine(code)`, `dropMine(code)`, `isMine(code)`. No services inside.
  - `class SignalRouter({ state, alertBar, portal, lobby, openPresence })`: `onSignal(m)` via a `{t: handler}` table for `home`, `owned`, `lost`, `alert`, the `TRANSIT_T` types → `portal.onTransit`; after a handled signal, `ensurePresence()` and the lobby update, exactly as today.
  - `class SessionHooks({ state, portal, lobby, panel, doc, play, exitRoom, exitPick })`: `for(net)` returns today's hooks object (`onEnd`, `onExit`, `commander`, `onDead`, `owned`, `panelOpen`, `hidden`, `frame`, `away`). (My call: `hooks(net)` is its own responsibility, so its own class.)

- [ ] **Step 1: Write the failing tests** (fakes, no DOM) — state: `takeWarm hands the warm socket once`. signals: `home sets the home code and owned`; `lost of my home clears it and asks presence for a new home`; `alert for the room I am in shows no bar`; `a transit type goes to the portal and skips the lobby update`; `an unknown type does nothing`. hooks: `onEnd keeps the tab on my won maze`; `onExit in a foreign square goes home`; `commander is true only in my maze`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** and wire in `main.js`.
- [ ] **Step 4: Run** new tests plus `portal-app`, `lang` — PASS.
- [ ] **Step 5: Commit** `Страницата: PageState, SignalRouter и SessionHooks`

### Task 16: Page — SessionOpener, PortalWiring, WorldMapWiring, thin main.js

**Files:**
- Create: `src/app/session/session-opener.js`, `src/app/portal/wiring.js`, `src/app/worldmap/wiring.js`
- Modify: `src/app/main.js` → composition root only (create adapters and classes, wire them, open the lobby or a room by URL, `window.__PAC_APP` unchanged). Target ≤ ~150 lines.
- Test: `test-b0/session-opener.test.mjs`, `test-b0/portal-wiring.test.mjs`

**Interfaces:**
- Consumes: Task 15's classes.
- Produces: `class SessionOpener({ state, shell, lobby, alertBar, createLoop, createRelayNet, ... })`: `play(pick)`, `leave()`, `exitRoom()`, `soloNow(seed)`, `devVisit()`, `saveOwned(c)`; `forgetRoomUrl` and `soloSeed` stay module functions. `class PortalWiring({ state, ... })`: `readout(net)` (today's `portalReadout`) and the portal controller/view construction. `class WorldMapWiring({ ... })`: the world-map controller/view construction and `onMap(m)`.

- [ ] **Step 1: Write the failing tests** — opener: `maze pick opens the home square on its own map`; `a pick by code loads the room's map from the relay`; `leave reports the stay before closing`; `solo starts without a relay`. portal wiring: `readout gives code, home, seat, parked and score of the current session`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** and thin `main.js`. Check `wc -l src/app/main.js` ≤ ~150.
- [ ] **Step 4: Run** new tests plus `portal-app`, `lang` — PASS.
- [ ] **Step 5: Commit** `Страницата: SessionOpener, PortalWiring, WorldMapWiring; main.js е само сглобяване`

### Task 17: The final gate (once)

**Files:** none changed unless a gate is red (then fix the refactor, never a test).

- [ ] **Step 1:** `node --test test-b0/` — expected all pass (today 958 + the new files), 0 fail.
- [ ] **Step 2:** `PAC_DEBUG_OPEN=1 zsh _v9-work/checkall.sh` — expected 25/25 green.
- [ ] **Step 3:** the Python gates in `test-b0/` (`test-siege.py` GREEN, `test-world.py` WORLD OK, `test-admin.py`, `test-probe-plugin.py`, `test-b0-owned.py`, `test-ghost-types.py`) and the root Python page tests listed under Guard tests — expected green as before the split.
- [ ] **Step 4:** `wc -l net-server.js src/app/main.js server/**/*.cjs src/app/**/*.js` — every new file ≤ ~300 lines, `net-server.js` ≤ ~250, `main.js` ≤ ~150.
- [ ] **Step 5: Commit** any fix found here with its reason.
