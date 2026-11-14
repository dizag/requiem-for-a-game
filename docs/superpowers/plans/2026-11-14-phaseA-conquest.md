# Phase A — Conquer your own maze — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A player opens their own hidden one-seat maze, must take the 4 corner towers and every dot without dying; death fails the attempt (30 s wait, full reset, retry); success marks the maze as theirs.

**Architecture:** All rules live in `pacman-core.js` behind `createWorld({mode:"conquest"})`; the default `"classic"` stays bit-identical so the 21 existing gates keep testing what they test. Conquest state (towers, attempt, cool timer, start-of-attempt copy) goes into `snapshot()/tickHash()` and `serialize()/restore()` only in conquest mode. The relay gets a private 1-seat room kind that is not listed and refuses strangers, carries `mode` like it carries `map`, gives each tab (CID) a home seed in memory, and records `owner` on a reported win. The page gets a "MY MAZE" entry and a minimal HUD/overlay; visuals are a later phase.

**Tech Stack:** plain JS UMD core (node + browser), node gate scripts in the `test-*.js` style (PASS/FAIL lines, exit code = fail count), Playwright (Python) for page gates.

**Spec:** `docs/superpowers/specs/2026-11-14-conquest-first-design.md` (§3 is this plan). Vision: `game_design_document.md`. Executors read the spec.

## Global Constraints

- `pacman-core.js`: no `Math.random`, `Date.now`, DOM or floats in sim state on conquest paths; only the seeded `rnd()`. Timers count in TICKS (1 tick = 50 ms).
- Classic mode stays bit-identical: same `tickHash()` sequence for same seed/opts/inputs as at the start of this plan (golden test, Task 1).
- Any state the conquest sim reads is in `snapshot()`/`tickHash()` and `serialize()/restore()`. `deadTo` stays screen-only.
- "Nothing on disk" (owner's rule): no localStorage/cookies for identity, seed or ownership. Home seed and ownership live in relay memory per CID for the tab's life.
- Lobby/page UI strings in English (lobby rule); core `w.msg` strings in Bulgarian like the existing ones — exact strings in the tasks.
- Never edit product code or a gate just to turn a red gate green — prove the contract first. Pin a gate to classic only when it tests classic behaviour; the commit says so.
- Work ONLY in `~/projects/pacman-conquest` (branch `conquest-a`). Never edit `~/projects/pacman-scroll-maze` (the owner's working old version) and never restart/kill its relay on :8766.
- This folder's dev relay: `PAC_PORT=8776 node net-server.js` (page at http://localhost:8776). Restart it after any `net-*.js` edit before page gates. Playwright gates bring their own relay on a test port (not 8766/8776) and kill it by PID.
- `zsh _v9-work/checkall.sh` runs from this folder; summary in `/tmp/checkall-conquest/summary.txt`.
- Playwright python: `~/.hermes/installs/e79c24d1e8eec07c/environments/f21fa52142e742e99f8e9fdb833f5a27/venv/bin/python3 -I`. Its playwright wants chromium build 1248, only 1223/1234 are cached: launch with `executable_path` pointing to `~/Library/Caches/ms-playwright/chromium_headless_shell-1234/.../chrome-headless-shell` (see how Task 0 did it in the old folder's `.superpowers/sdd/2026-11-14-track1-ffa-rules/task-0-report.md`). Do NOT run `playwright install` (download = owner's call).
- Local commits on `v9-solo-start` per task; no push, no merge. Message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Don't touch `multiplayer-hotjoin/` or `_`-prefixed reference files.

## Constants (conquest only, in `pacman-core.js`)

| Name | Value | Meaning |
|---|---|---|
| `POW_SHORT_MS` | 4000 | power from a random (non-tower) energizer |
| `COOLDOWN_TICKS` | 600 | 30 s wait after a failed attempt |
| towers | 4 | tower *i* = reachable open cell with min Manhattan distance to corner *i* (0 TL `(0,0)`, 1 TR `(COLS-1,0)`, 2 BR `(COLS-1,ROWS-1)`, 3 BL `(0,ROWS-1)`); ties → first in row-major scan |
| win msg | `"ЛАБИРИНТЪТ Е ТВОЙ"` | `state="win"`, `w.conquered=true` |
| fail msg | `"ОПИТЪТ ПРОПАДНА"` | `state="cool"` |

## Review Focus

1. **Tower on a cell that already has a dot** — the picked tower cell must hold the tower, not a dot (dot removed from the start set before `dots0`), else 100% is unreachable or double-counted. (Task 2 test.)
2. **Hero dies on the same substep the last dot / last tower is eaten** — order of checks decides win vs fail; expected: win check runs in `decideHero` before `killCheck`, so the win stands and no fail follows. (Task 4 test.)
3. **Late watcher joins during `cool`** — `serialize()` mid-cooldown, `restore()`, continue: identical hashes through the reset and the next attempt. (Task 4 test.)
4. **Stranger guesses the conquest room code** — join/watch refused, room absent from `/rooms`, before and after the owner's win. (Task 5 test.)
5. **Reset repeats** — 3 failed attempts in a row each restore exactly the attempt-start state (dots set equal to start set, towers untaken, ghost count = start count). (Task 4 test.)

---

### Task 0: Baseline + reseat flake (already dispatched)

Brief `.superpowers/sdd/2026-11-14-track1-ffa-rules/task-0-brief.md` of the previous plan; unchanged scope: commit the in-flight PvP diff, fix `probe-reseat.js` flake (20/20), checkall 21/21. Ledger of that plan records it.

### Task 1: Mode switch + golden classic hashes

**Files:** Modify `pacman-core.js` (`createWorld`, `snapshot`, `serialize`, `restore`); Create `test-conquest.js`; Modify `_v9-work/checkall.sh` (add it to `FILES`).

**Interfaces:**
- Produces: `createWorld({mode})`, `mode ∈ {"classic","conquest"}`, default `"classic"`, other values throw `Error("mode: ...")`. `w.mode` (string). `w.cq` = `null` in classic; in conquest an object from `initConquest()` (filled by Tasks 2–4). `cqSnap()` → string appended to `snapshot()` only when `w.cq` (empty otherwise). `serialize()` adds `mo` (mode) and `cq`; `restore()` treats missing `mo` as classic.

- [ ] **Step 1:** In `test-conquest.js` section G1 (golden): seeds `[1, 11, 23]` × `{nHeroes:1}` and `{nHeroes:4}`, plus weave layout (`mazes/weave-50x70.txt`, seed 7, nHeroes 4); 600 ticks with inputs from `mulberry32(seed ^ 0x5eed)` (codes 0..3, 85 % zero); fold every `tickHash()` with `fnv1a`. Run on the CURRENT core (after Task 0), paste the 7 numbers as `GOLDEN`. Run → PASS 7/7.
- [ ] **Step 2:** Section G2: `mode:"conquest"` → `w.mode==="conquest" && w.cq!==null`; `mode:"bogus"` throws; classic `w.cq===null`. Run → FAIL.
- [ ] **Step 3:** Implement the switch. Run `node test-conquest.js` → G1+G2 PASS; `zsh _v9-work/checkall.sh` → 22 green.
- [ ] **Step 4:** Commit `core: mode switch (classic|conquest), classic golden hashes pinned`.

### Task 2: Towers

**Files:** Modify `pacman-core.js` (`initConquest`, start block near `:892`, `decideHero`); `test-conquest.js` section T.

**Interfaces:**
- Produces: `w.cq.towers = [{key /* x*1000+y */, taken: false}] × 4` in corner order. Tower cells are in `w.energ` at attempt start. `w.isTower(key) -> 0..3 | -1`.

- [ ] **Step 1: Failing tests (T):**
  - T1 generator map (seeds 1, 2, 3, 50×70): 4 towers, each reachable (`w.reach`), each the min-Manhattan reachable cell to its corner (brute-force check in the test), all distinct.
  - T2 pacman layout (`mazes/pacman-28x31.txt`) and weave: same rule; on pacman the 4 towers equal the file's 4 corner `o` cells.
  - T3 (Review Focus 1): no tower key is in `w.dots`; `w.dots0` excludes them.
  - T4 in conquest on a generator map the 4 initial random energizers are NOT spawned (`w.energ.size === 4` = towers only at tick 0); on a layout, file `o` cells that are not towers stay as energizers.
  - T5 eating tower 2 (`setPos` onto it, step): `towers[2].taken`, `h.pow===POW_MS`, score +100, tower gone from `w.energ`, never comes back during the attempt (2000 ticks).
  - Run → FAIL.
- [ ] **Step 2:** Implement. Tower state goes into `cqSnap()` as a 4-bit taken mask.
- [ ] **Step 3:** `node test-conquest.js` → T + G PASS.
- [ ] **Step 4:** Commit `conquest: four corner towers`.

### Task 3: Short random energizers + conquest win

**Files:** Modify `pacman-core.js` (`decideHero`); `test-conquest.js` section W.

- [ ] **Step 1: Failing tests (W):**
  - W1 a periodic (non-tower) energizer gives `pow === POW_SHORT_MS` in conquest, `POW_MS` in classic.
  - W2 all dots eaten (test clears `w.dots` except one, hero eats it) with 3 towers taken → `state` stays `"play"`.
  - W3 then taking the 4th tower → `state==="win"`, `msg==="ЛАБИРИНТЪТ Е ТВОЙ"`, `w.conquered===true`.
  - W4 4 towers taken, 1 dot left → `"play"`; eat it → win.
  - W5 classic all-dots win unchanged (`"ИЗХОД! ВСИЧКИ ТОЧКИ ОБРАНИ"`).
  - Run → FAIL.
- [ ] **Step 2:** Implement: in conquest the `w.dots.size===0` win block is replaced by "all towers taken && dots empty". `w.conquered` into `cqSnap()`.
- [ ] **Step 3:** Run → PASS. Commit `conquest: win needs 4 towers + all dots; short random power`.

### Task 4: Fail → cooldown → reset → retry

**Files:** Modify `pacman-core.js` (`killCheck`/`resolveEnd`, `tick`, `initConquest`, `serialize/restore`); `test-conquest.js` section F.

**Interfaces:**
- Produces: states `"cool"` (new). `w.cq.attempt` (int, starts 1), `w.cq.coolUntil` (tick or -1), `w.cq.start` = copy of attempt-start state taken once at `createWorld` end: dots keys (insertion order), energ keys, towers, hero spawn positions/headings, `spawnQueue`, ghost count `n0`. `tick()` in `"cool"`: only `w.tick++`; at `w.tick === coolUntil` runs `resetAttempt()` → state `"ready"`, `attempt++`. `w.start()` works from `"ready"` as today.
- `resetAttempt()` restores: `w.dots` (same insertion order), `w.energ`, towers untaken, heroes to spawn (`alive`, `pow 0`, `score 0`), ghosts cleared then `n0` × `spawnGhost()` (uses `rnd()`; `gsI` reset to 0), `spawnQueue` restored, `ct = CT0`, `w.frt=false`.

- [ ] **Step 1: Failing tests (F):**
  - F1 ghost kill in conquest (`ghostSet` onto hero) → `state==="cool"`, `msg==="ОПИТЪТ ПРОПАДНА"`, `coolUntil === tick + COOLDOWN_TICKS`; nothing moves during cool (hero/ghost positions constant).
  - F2 at `coolUntil` → `"ready"`, `attempt===2`, dots set equal (same order) to start, towers untaken, ghost count = start count, hero at spawn, score 0.
  - F3 (Review Focus 5) three fails in a row → each reset equals F2's expectations; `attempt===4`.
  - F4 (Review Focus 3) `serialize()` at `coolUntil - 100`, `restore()` into a fresh conquest world (same opts), run both 1500 ticks with the same inputs (incl. `start()` at the same tick) → identical `tickHash()` every tick.
  - F5 (Review Focus 2) last dot eaten with 4 towers taken on the same substep a ghost touches the hero → `"win"`, not `"cool"`.
  - F6 two worlds same seed + same scripted death → identical hashes through the reset.
  - Classic: death still gives `"over"` (`test-arena.js`, `test-pacman.js` stay green).
  - Run → FAIL.
- [ ] **Step 2:** Implement. `attempt`, `coolUntil` into `cqSnap()`; `start` copy into `serialize` (it is constant after create, so not hashed).
- [ ] **Step 3:** `node test-conquest.js` → all PASS; `zsh _v9-work/checkall.sh` → all green.
- [ ] **Step 4:** Commit `conquest: failed attempt waits 30 s, resets the maze, retries`.

### Task 5: Relay — home seed, private 1-seat conquest room, mode on the wire, owner

**Files:** Modify `net-server.js` (create/join `:538+`, `/rooms` `:271`, `mapOptsOf` `:417`), `net-catchup.js` (pass `mode` to every `createWorld`), `pac-net.js` (create/join message, mode check next to the map check `:302`), `pac-world.js` (`newWorld` takes `mode`, `seed`); Create `_v9-work/test-conquest-net.js` (node, real relay on a test port, `ws` clients like `test-rooms.js`).

**Interfaces:**
- Wire: `{t:"home"}` → reply `{t:"home", seed}`; seed = per-CID, made once by the relay with `crypto.randomInt(2**31)`, kept in a `Map` (≤ 1024 entries, oldest dropped), never persisted.
- Wire: `{t:"create", conquest:true, ...}` → room `r.kind="conquest"`, `r.N=1`, `r.seed=` that CID's home seed, `r.mode="conquest"`, `r.creator=CID`. Creator plays at once (existing solo-start path).
- `/rooms` skips `kind==="conquest"`. Any join/watch from another CID → refusal `{t:"refused", why:"PRIVATE MAZE"}`. The creator's own resume (same CID) still works.
- `mapOptsOf(r)` includes `mode` when set; join reply/bundle carries `mode`; page refuses with banner `DIFFERENT RULES: room plays "<mode>", you have "<mode>"` like the map mismatch.
- Wire: `{t:"conquered", tick, hash}` from the creator → relay sets `r.owner = CID`, `r.ownedAt = tick` (trust-on-client until the login server; comment says so). Owner not shown anywhere yet (phase D).

- [ ] **Step 1:** Write `_v9-work/test-conquest-net.js`: N1 `home` twice from one CID → same seed; two CIDs → different seeds. N2 conquest create → room absent from `/rooms`; creator gets seat 0, `N===1`, `mode==="conquest"`. N3 (Review Focus 4) another CID join and watch with the code → `PRIVATE MAZE`; after `conquered` → still refused and still unlisted. N4 creator `conquered` → relay dump (`PAC_DEBUG` or the existing inspect endpoint) shows `owner`. N5 normal create without `conquest` unchanged (listed, N ≥ 2). Run → FAIL.
- [ ] **Step 2:** Implement. Restart the :8776 dev relay. Run → PASS. `zsh _v9-work/checkall.sh` → all green.
- [ ] **Step 3:** Commit `net: private one-seat conquest room, home seed per tab, mode travels with the room`.

### Task 6: Page — MY MAZE entry, conquest HUD and overlays

**Files:** Modify `pac-rooms.js` (button), `pac-net.js` (send `conquered` on win), `pac-loop.js` (cool/ready handling, no end menu on `cool`), `pac-render.js` (HUD + overlays), `pac-keys.js` (start from `ready` after reset); Create `_v9-work/test-conquest-page.py`.

**Exact UI strings (English):**
- Room list button: `MY MAZE`.
- HUD line: `TOWERS <n>/4 · DOTS <pct>% · ATTEMPT <k>`.
- Cool overlay: `ATTEMPT FAILED — retry in <s> s` (s = ceil((coolUntil − tick) / 20)).
- Win overlay: `THE MAZE IS YOURS` (end menu opens as for a classic win).

- [ ] **Step 1:** Write the Playwright gate (own relay on a test port): P1 open the page, click `MY MAZE` → game starts within 3 s, URL has the room code, HUD shows `TOWERS 0/4`. P2 inject a ghost kill (test hook as in `test-pvp-kill.py`) → overlay `ATTEMPT FAILED` counts down; after it (shortened with `?cool=40`: Task 4 adds `createWorld({coolTicks})`, default `COOLDOWN_TICKS`, conquest only; `pac-world.js` passes `?cool=` through; it travels with the room like `mode` so all clients agree) HUD shows `ATTEMPT 2`, and the start key resumes play. P3 inject win (clear dots + take towers via hooks) → `THE MAZE IS YOURS`, relay shows `owner`. P4 a second browser context with the code → refused banner `PRIVATE MAZE`. Run → FAIL.
- [ ] **Step 2:** Implement. Run → PASS; `test-pvp-kill.py` and the existing `.py` gates in `_v9-work/` still PASS.
- [ ] **Step 3:** Commit `ui: MY MAZE — conquest HUD, failed-attempt countdown, win`.

### Task 7: Gate wiring + docs

**Files:** Modify `_v9-work/checkall.sh` (add `_v9-work/test-conquest-net.js`), `README.md` (short "Завладяване" block, plain Bulgarian), `_v9-work/TODO-v9.md` (phase A done, B next).

- [ ] **Step 1:** `zsh _v9-work/checkall.sh` → all green (23); run `test-conquest-page.py` → PASS.
- [ ] **Step 2:** Commit `docs: conquest phase A`.

---

## Out of this plan
- Phase B (bombs, shield, static bonus spots), Phase C (ghost orders), Phase D (shared play in owned mazes — the earlier `track1-ffa-rules` plan, re-cut), login/persistence, 3D.
