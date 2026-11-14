# Track 1 — Shared-maze FFA rules in the sim — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the deterministic core into the owner's game — one shared maze for 2–16 heroes with regenerating dots, PvP respawn, crowd-scaled ghosts and an ownership win — without breaking the lockstep contract or the 21 existing gates.

**Architecture:** All new rules live in `pacman-core.js` behind `createWorld({rules:"ffa"})`; the default (`"classic"`) keeps today's behaviour bit-for-bit, so every existing gate keeps testing what it tests today. New state lives in one `w.ffa` block plus per-hero fields; it goes into `snapshot()`, `tickHash()` and `serialize()/restore()` only in ffa mode. The relay carries the rules choice exactly like it carries the map today (`r.map` → `r.rules`), so late-join bundles build the same world. The page gets only the minimum UI (leader line, respawn countdown); the visual overhaul is Track 2.

**Tech Stack:** plain JS (UMD core, node + browser), node gate scripts in the `test-*.js` style (PASS/FAIL lines, exit code = fail count), Playwright (Python) for page gates.

**Spec:** `docs/superpowers/specs/2026-11-14-shared-maze-3d-ffo-design.md` (approved 2026-11-14). Executors read both.

## Global Constraints

- `pacman-core.js`: no `Math.random` in ffa paths, no `Date.now`, no DOM, no float in sim state; only the seeded `rnd()`. All timers count in TICKS (1 tick = 50 ms; 20 ticks = 1 s).
- Classic mode must stay bit-identical: same `tickHash()` sequence for the same seed/opts/inputs as before this track.
- Any state the ffa sim reads goes into `snapshot()`/`tickHash()` AND `serialize()/restore()`. `deadTo` stays a screen-only marker (not read by physics, not hashed).
- Room cap 16 seats (`PAC_N`), default create 4 — unchanged.
- Never edit product code or a gate just to turn a red gate green — prove the contract first (project rule). A gate may be pinned to `?rules=classic` / `rules:"classic"` only when it tests classic behaviour, and the commit says so.
- Restart the relay on :8766 after any `net-*.js` edit before running page gates. Playwright gates bring their own relay and kill it by PID.
- Playwright python: `~/.hermes/installs/e79c24d1e8eec07c/environments/d4d9fc954e5441be965193b4a2b03e32/venv/bin/python3 -I`.
- Commits only when the owner says so; message ends with the attribution line from the session.
- Don't touch `multiplayer-hotjoin/` or the `_`-prefixed reference files.

## Constants (pinned values; all in `pacman-core.js`, ffa only)

| Name | Value | Meaning |
|---|---|---|
| `FFA_ZX`, `FFA_ZY` | 4, 2 | zone grid → 8 zones; zone of cell = `((x*FFA_ZX/COLS)|0) + FFA_ZX*((y*FFA_ZY/ROWS)|0)` |
| `REFILL_ARM_PCT` | 25 | zone arms a refill when live < 25% of its home dots |
| `REFILL_MARK_PCT` | 90 | drain clock starts when live first drops below 90% |
| `REFILL_MIN`, `REFILL_MAX`, `REFILL_DEF` | 200, 1800, 700 | cycle clamp 10–90 s, default 35 s when no 90% mark |
| `REFILL_PER_TICK` | 2 | staggered reappearance rate per zone |
| `ENERG_RESPAWN` | 1800 | corner energizer returns 90 s after eaten |
| `HERO_RESPAWN` | 60 | dead hero returns after 3 s |
| `DAZE_TICKS`, `DAZE_SPD` | 40, 600 | 2 s at 60 % speed after respawn |
| `KILL_BONUS` | 100 | killer score for a PvP kill |
| `GHOST_PERIOD` | 400 | one ghost added every 20 s while under target |
| `GHOST_FEW`, `GHOST_MANY`, `GHOST_SPLIT` | 3, 5, 6 | target 3 ghosts when on-scene heroes < 6, else 5 |
| `MATCH_TICKS` | 7200 | 6 min cap → "drained, no owner" |
| `OWN_LEAD_X` | 2 | leader needs ≥ 2× the second's dots |
| ownership share | `X(N) = clamp(75 − 2.5·(N−2), 40, 75)` % | integer form: `X10 = clamp(750 − 25·(N−2), 400, 750)` (per-mille); win needs `h.dots*1000 >= X10*eatenTotal` |

`N` (crowd size) = number of on-scene heroes = `h.alive || h.respawnAt > 0`, minimum 2.

## Review Focus

1. **A seat retires while its hero is dead** — the page/relay take the hero off the scene; the ffa respawn must NOT bring a vacant seat back. Expect: retired hero stays off-scene. (Test in Task 4.)
2. **Late join in the middle of a refill / a respawn / a daze** — `serialize()` at that tick, `restore()` into a fresh world, continue: hash sequence identical to the uninterrupted world. (Test in Task 7.)
3. **Classic worlds after this track** — same seed, same inputs → same hashes as before. (Golden test in Task 1.)
4. **Respawn next to a predator** — hero respawns where a powered rival or a ghost already stands. Expect: spawn picker maximises distance to powered heroes and live ghosts. (Test in Task 4.)
5. **Two clients disagree on rules** — a `?rules=ffa` page joining a classic room (or vice versa) must be refused with a clear banner, never play a different world. (Test in Task 8.)

---

### Task 0: Baseline (no code)

**Files:** none modified; result recorded in `_v9-work/TODO-v9.md` (new section "Track 1 — baseline").

- [ ] **Step 1:** Run `zsh _v9-work/checkall.sh`. Expected: 21 lines, `червени: (няма)`. Record the summary.
  - **Known on 2026-11-14:** 20/21; `probe-reseat.js` is flaky (1 of 4 runs red). Failing run: `разминавания: 1 (първо: тик 326: P0=0,0,2,0 ≠ P1=0,0,0,0 ≠ Pкъс2=0,0,2,0)` — seat 2's code at tick 326 reached P0 and D but not P1; D's revival tick is 330, so world hashes stayed equal. Contract question: is a code for a seat in the window before its revival tick allowed to be applied differently by peers? Debug with superpowers:systematic-debugging (run the probe in a loop of 20, capture the relay's per-peer forward of tick 326). Fix the relay/page so every peer applies the same frame (the probe's assertion stays as is). Done = 20/20 runs green.
- [ ] **Step 2:** Run `test-pvp-kill.py` with the Playwright python. Expected: no `ПРОБЛЕМ:` lines, exit 0. If red: stop and debug with superpowers:systematic-debugging before Task 1 — the uncommitted PvP diff (`pacman-core.js` victims/`deadTo`, `pac-loop.js` death overlay, `pac-io.js netExit/deathBeep`) is the base of Task 4.
- [ ] **Step 3:** Note in the TODO that G4 (stale link to an ended room) is already handled by `ended`/`ENDED_MS` in `net-server.js:370-392,560-570` and is dropped from this track.
- [ ] **Step 4:** Commit the in-flight PvP work + TODO note as one commit ("PvP kill: victim sees death, auto-exit; baseline green") once the owner OKs commits.

### Task 1: Rules switch + golden classic hash

**Files:**
- Modify: `pacman-core.js` (`createWorld` opts, `w` object, `snapshot`, `tickHash`, `serialize`, `restore`)
- Create: `test-ffa.js` (node gate; sections grow in later tasks)
- Modify: `_v9-work/checkall.sh` (add `test-ffa.js` to `FILES`)

**Interfaces:**
- Produces: `createWorld({rules})` where `rules ∈ {"classic","ffa"}`, default `"classic"`, anything else throws `Error("rules: ...")`. `w.rules` (string). `w.ffa` = `null` in classic; in ffa an object created by `initFfa()` (filled by later tasks). Per-hero ffa fields (always present, zero in classic): `dots`, `corners` (4-bit mask), `kills`, `deaths`, `respawnAt`, `daze`. Helper `ffaSnap()` returns the string appended to `snapshot()` in ffa (empty in classic).

- [ ] **Step 1: Write the golden test first (against the current code).** In `test-ffa.js` section G1: for seeds `[1, 11, 23]` × `{nHeroes:1}` and `{nHeroes:4}` and weave layout (`fs.readFileSync("mazes/weave-50x70.txt")`, seed 7, nHeroes 4): run 600 ticks with inputs from `mulberry32(seed^0x5eed)` (codes 0..3, 85 % zero), collect `fnv1a` of the concatenated per-tick `tickHash()` values. Run it once on the CURRENT core, paste the 7 numbers into the test as the `GOLDEN` table.
- [ ] **Step 2:** `node test-ffa.js` → PASS G1 (7/7) on the unchanged core.
- [ ] **Step 3: Add section G2:** `createWorld({rules:"ffa", seed:1})` gives `w.rules==="ffa"` and `w.ffa!==null`; `createWorld({rules:"bogus"})` throws; classic world has `w.ffa===null`; hero has `dots===0 && corners===0 && respawnAt===0`. Run → FAIL.
- [ ] **Step 4:** Implement the switch, the per-hero fields (added to the hero literal at `pacman-core.js:881`), `ffaSnap()` appended in `snapshot()` only when `w.ffa`, and `ffa` + rules in `serialize()` (key `ff`, `ru`) / `restore()` (absent `ru` = classic, so old bundles still restore). Per-hero fields ride in `he` already (spread copy).
- [ ] **Step 5:** `node test-ffa.js` → G1 + G2 PASS. `zsh _v9-work/checkall.sh` → 22 green.
- [ ] **Step 6: Commit** `core: rules switch (classic|ffa), classic golden hashes pinned`.

### Task 2: Dot zones + measured, staggered refill

**Files:** Modify `pacman-core.js` (`initFfa`, `decideHero`, `tick`), `test-ffa.js` (section R).

**Interfaces:**
- Produces: `w.ffa.zones[z] = { home: number[] /* dot keys, scan order */, live: int, mark: int /* tick of <90% or -1 */, armAt: int /* -1 */, fillAt: int /* -1 */ }`; `w.ffa.zoneOf(key) -> int` via a `Map` built once at init; `w.ffa.eatenTotal: int`. Function `refillTick()` called at the start of `tick()` (before inputs) in ffa.

- [ ] **Step 1: Failing tests (section R)**, all on weave layout, nHeroes 1, ffa:
  - R1 zones: 8 zones, `sum(home.length) === w.dots0`, every dot key in exactly one zone.
  - R2 no flood: empty zone 0 by deleting dots through the test hook `w.ffa.eatKey(key)` (same bookkeeping as a hero eating, credited to no hero) at tick `t0`; step ticks; assert no dot of zone 0 returns before `t0 + REFILL_MIN`, and on every tick after refill starts the zone gains ≤ `REFILL_PER_TICK` dots; zone ends with `live === home.length`.
  - R3 measured cycle: drain zone 0 from 100 % to 89 % at tick 100 and to 24 % at tick 600 → refill starts at `600 + 500` (cycle = 600−100 = 500, inside clamp). A zone drained straight to 0 in one tick with no 90 % mark → starts `REFILL_DEF` later.
  - R4 determinism: two worlds same seed run the R3 script → identical `tickHash()` every tick.
  - Run → FAIL.
- [ ] **Step 2: Implement.** Eating a dot in `decideHero` (ffa): `h.dots++`, `eatenTotal++`, zone `live--`, then: if `live*100 < home*REFILL_MARK_PCT` and `mark<0` → `mark=w.tick`; if `live*100 < home*REFILL_ARM_PCT` and `armAt<0` → `armAt=w.tick`, `fillAt = w.tick + clamp(mark<0 ? REFILL_DEF : w.tick-mark, REFILL_MIN, REFILL_MAX)`. `refillTick`: for each zone with `fillAt>=0 && w.tick>=fillAt`: add up to `REFILL_PER_TICK` missing home keys chosen by `rnd()` index into the zone's currently-missing list (built in home order), skipping a cell where an alive hero's rounded cell is; when `live===home.length` reset `mark=armAt=fillAt=-1`. Zone fields go into `ffaSnap()` as `z<live>,<mark>,<fillAt>` per zone. Classic `decideHero` path untouched.
- [ ] **Step 3:** `node test-ffa.js` → R1–R4 PASS, G1 still PASS.
- [ ] **Step 4: Commit** `ffa: dot zones with measured staggered refill`.

### Task 3: Corner energizers that come back + per-hero stats

**Files:** Modify `pacman-core.js` (`initFfa`, `decideHero`, `tick`), `test-ffa.js` (section E).

**Interfaces:**
- Produces: `w.ffa.corners = [{key, at /* respawn tick or -1 */}]` — the layout's energizers in scan order (index = corner bit). Hero gets `corners |= 1<<i` on eating corner `i`.

- [ ] **Step 1: Failing tests (section E)**, weave, ffa: E1 eating corner 2 sets bit 2, `pow===POW_MS`, energizer gone; it reappears exactly at `eatTick + ENERG_RESPAWN`. E2 ffa never calls the periodic `spawnEnerg` (energizer count never exceeds 4 over 4000 ticks of random play). E3 `corners` mask stays 0b1111 after re-eating (cumulative, no reset). Run → FAIL.
- [ ] **Step 2: Implement:** in ffa skip `spawnEnerg` at `tick()` line `if (w.tick % RECHARGE_TICKS === 0)`; corner eat records `at = w.tick + ENERG_RESPAWN`; restore in the top-of-tick pass next to `refillTick()`. Corner `at` values go into `ffaSnap()`; hero `dots,corners,kills,deaths` go into the hero part of `ffaSnap()`.
- [ ] **Step 3:** `node test-ffa.js` → E + earlier PASS.
- [ ] **Step 4: Commit** `ffa: corner energizers respawn, cumulative corner mask`.

### Task 4: Death = respawn (PvP and ghost), daze, on-scene API

**Files:** Modify `pacman-core.js` (`killCheck`, `resolveEnd`, `substep`, `tick`, new `w.setOnScene`), `pac-net.js:176-180,370,374`, `net-catchup.js` (every place that writes `hero.alive`), `test-ffa.js` (section D).

**Interfaces:**
- Produces: `w.setOnScene(i:int, on:boolean)` — the ONLY way outside the core to take a seat's hero off/on the scene: sets `alive=on`, `moving=false`, `respawnAt=0`, `daze=0`. Works in both modes (classic: same effect as today's raw writes).
- Produces: `w.spawnCells` — fixed list computed once at init: `freeSpots(16)` around the start plus layout `pawns`, no `rnd()`.

- [ ] **Step 1: Failing tests (section D)**, weave, ffa, nHeroes 2:
  - D1 PvP: place P2 on P1 with `P1.pow=8000` (`setPos` + direct field write as `test-arena` T4 does) → after one tick P2 `alive===false`, `respawnAt === tick+HERO_RESPAWN`, P1 `score` +`KILL_BONUS`, `kills===1`, P2 `deaths===1`, `deadTo` set; at `respawnAt` P2 is alive on a `spawnCells` cell, `daze===DAZE_TICKS`, `w.state==="play"` throughout.
  - D2 ghost death also respawns; world never goes `"over"` from deaths in ffa.
  - D3 daze speed: over 40 ticks a dazed hero covers 60 % (±3 %) of an undazed hero's distance on the same straight corridor; powered+dazed uses the powered speed.
  - D4 spawn picker: with P1 powered standing on spawn cell A, P2 respawns on the cell with max min-Manhattan distance to powered heroes and live ghosts (ties → lowest index), never A.
  - D5 (Review Focus 1): kill P2, then `w.setOnScene(1,false)` before `respawnAt` → P2 stays off-scene through `respawnAt+100`.
  - Classic: `test-arena.js` T4 still passes (victim dies, no respawn).
  - Run → FAIL.
- [ ] **Step 2: Implement** in ffa: victims get `respawnAt`, `deaths++`, killer `kills++`/`score+=KILL_BONUS` (ghost kills credit nobody); `resolveEnd` is skipped; top-of-tick pass revives due heroes on the picked spawn cell with `h = 0, want = 0, moving = true, daze = DAZE_TICKS`; `substep` speed: `pow>0` → HPOW path, else `daze>0` → bacc path with `DAZE_SPD`; `daze` decrements once per tick. `respawnAt`, `daze` go into the hero part of `ffaSnap()`.
- [ ] **Step 3:** Replace raw `alive=` writes in `pac-net.js` and `net-catchup.js` with `world.setOnScene(seat, on)` / `w.setOnScene(...)`. Classic behaviour is identical (same fields set).
- [ ] **Step 4:** `node test-ffa.js` → D + earlier PASS; `zsh _v9-work/checkall.sh` → all green (net code changed: restart :8766 first).
- [ ] **Step 5: Commit** `ffa: respawn after death, daze; setOnScene replaces raw alive writes`.

### Task 5: Ghost population by crowd + target seam

**Files:** Modify `pacman-core.js` (`initFfa`, `decideHero` spawn block, `tick`, `decideGhost`), `test-ffa.js` (section H).

**Interfaces:**
- Produces: `ghostTarget(g, gx, gy) -> hero|null` — the single seam for ghost target selection; today returns `nearestHero(gx, gy)` for every ghost. Ghost objects get `owner: -1` ("room"); `owner` is constant this track, so it is serialized (spread) but NOT hashed — add a comment that it joins `snapshot()` the day it can change (spec §5.6).

- [ ] **Step 1: Failing tests (section H)**, weave, ffa: H1 ffa world starts with 1 ghost, `spawnQueue` empty, `maxGhosts===GHOST_MANY`. H2 with 3 on-scene heroes the count reaches 3 by tick `2*GHOST_PERIOD` and never exceeds 3; with 8 heroes it reaches 5 by `4*GHOST_PERIOD`. H3 `setOnScene` 6 of 8 heroes off → no new ghosts above 3 (existing ones stay). Run → FAIL.
- [ ] **Step 2: Implement:** in ffa the eaten-count spawn block in `decideHero` is skipped; at the top of tick, when `w.tick % GHOST_PERIOD === 0` and `ghosts.length < target(N)` → `spawnGhost()`. `decideGhost` calls `ghostTarget` instead of `nearestHero` (classic too — pure refactor, G1 golden must stay PASS).
- [ ] **Step 3:** `node test-ffa.js` → H + G1 PASS.
- [ ] **Step 4: Commit** `ffa: crowd-sized ghost pool; ghostTarget seam`.

### Task 6: Ownership, match cap, standings

**Files:** Modify `pacman-core.js` (`tick`, `decideHero` win block, new `w.standings`), `test-ffa.js` (section O).

**Interfaces:**
- Produces: `w.ffa.winner: int` (-1 none). End states: owner → `w.state="win"`, `w.msg="P<n> OWNS THE MAZE"`; cap → `w.state="over"`, `w.msg="DRAINED — NO OWNER"`, `winner=-1`.
- Produces: `w.standings() -> [{id, dots, corners /* 0..4 popcount */, sharePct /* floor(dots*100/eatenTotal), 0 if total 0 */, kills, deaths, onScene}]` sorted by `dots` desc, ties by lower `id`. Read-only; render and HUD use only this.

- [ ] **Step 1: Failing tests (section O)**, weave, ffa, using `eatKey`-style credit hook `w.ffa.credit(i, nDots)` (test-only, same bookkeeping as eating) and corner mask writes:
  - O1 N=2: P1 corners 0b1111, P1 76 dots, P2 24 → win at the next tick end, `winner===0`. P1 74/26 → no win (share < 75 %).
  - O2 N=16 (16 on-scene): P1 4 corners, 41 % share, 2.1× second → win; 39 % → no win; 41 % but 1.9× second → no win.
  - O3 3 corners + 99 % share → no win.
  - O4 nobody qualifies → at tick `MATCH_TICKS` state `"over"`, msg `"DRAINED — NO OWNER"`.
  - O5 classic world: all-dots-eaten still gives `"win"` with the old message (`"ИЗХОД! ВСИЧКИ ТОЧКИ ОБРАНИ"`).
  - O6 `standings()` order and `sharePct` on a hand-built case.
  - Run → FAIL.
- [ ] **Step 2: Implement:** ffa skips the `w.dots.size===0` win; ownership check runs once per tick after the substeps (integer math from the Constants table); cap check after it. `winner` goes into `ffaSnap()`.
- [ ] **Step 3:** `node test-ffa.js` → O + earlier PASS.
- [ ] **Step 4: Commit** `ffa: ownership win, 6-min cap, standings()`.

### Task 7: 16-hero soak + late-join determinism gate

**Files:** Create `test-ffa-soak.js`; modify `_v9-work/checkall.sh` (add it).

- [ ] **Step 1: Write the gate:** weave, ffa, nHeroes 16, seeds `[3, 17, 42, 99, 1234]`. Bots: per hero `mulberry32(seed*31+i)` codes (90 % 0, else 1/2/3) — deterministic, no omniscience needed. For each seed: world A and world B fed the same frames for `MATCH_TICKS` ticks (or until state ≠ play) → `tickHash` equal every tick. At ticks 1500, 3000, 4500: `serialize()` A → `restore()` into fresh C (same opts), run C alongside → equal hashes to the end (Review Focus 2; pick the 3000 snapshot so at least one zone is mid-refill — assert it). Also assert per seed: no `loopErr`, ≥ 1 completed refill, ≥ 1 respawn, ghost count ≤ 5, the run ends (`win` or `over`) by `MATCH_TICKS`. Print wall time per seed (expect < 30 s each on node).
- [ ] **Step 2:** `node test-ffa-soak.js` → all PASS. If any hash differs: superpowers:systematic-debugging — `layerChecksums()` points at the layer; never loosen the assertion.
- [ ] **Step 3: Commit** `gate: 16-hero ffa soak with mid-run restore`.

### Task 8: Rules over the wire (relay + page)

**Files:** Modify `net-server.js` (room create ~`:610`, `mapOptsOf` `:417`, `/rooms` dump), `net-catchup.js:188-190,275,323`, `pac-world.js` (`newWorld`, new `RULESDECL`), `pac-net.js:111,302`; create `_v9-work/test-ffa-net.py`.

**Interfaces:**
- Consumes: `createWorld({rules})` (Task 1).
- Produces: wire field `rules` on create/join (`"ffa"` or absent = classic); relay room field `r.rules` (whitelist: `"ffa"` else `""`); `mapOptsOf(r)` also returns `{rules:"ffa"}` when set; `/rooms` rows get `rules`. Page constant `RULESDECL` from `?rules=` (`"ffa"` or `""`).

- [ ] **Step 1: Write `_v9-work/test-ffa-net.py`** (own relay on `PAC_TEST_PORT`, kill by PID): F1 two tabs `?maze=weave&rules=ffa` play 200 ticks, `tickHash` equal; F2 third tab joins mid-match (late join through `giveSeat`/bundle) and its hash matches within 100 ticks; F3 (Review Focus 5) a tab WITHOUT `rules=ffa` joining the ffa room gets the banner text `DIFFERENT RULES` and `NET.dead`; F4 PvP inject (as in `test-pvp-kill.py`) → victim respawns within 4 s, URL still has `room`, no `netExit` call.
- [ ] **Step 2:** Run it → FAIL.
- [ ] **Step 3: Implement** the field through create → room → `mapOptsOf` → `Catchup.buildBundle` → join reply; page compares `m.rules` with `RULESDECL` next to the map check at `pac-net.js:302` (`netDead("DIFFERENT RULES: the room plays \"" + (m.rules||"classic") + "\", you have \"" + (RULESDECL||"classic") + "\" — share one link")`); `newWorld` passes `rules`.
- [ ] **Step 4:** Restart :8766; run `test-ffa-net.py` → PASS; `zsh _v9-work/checkall.sh` → all green.
- [ ] **Step 5: Commit** `net: rules travel with the room like the map`.

### Task 9: Minimal in-game UI for ffa (canvas renderer)

**Files:** Modify `pac-loop.js:56-71` (death handling), `pac-render.js:~350-370` (overlay) + HUD line; extend `_v9-work/test-ffa-net.py` (F5).

**Interfaces:** Consumes `w.standings()`, `w.ffa.winner`, hero `respawnAt`, `daze`.

- [ ] **Step 1: Add F5 to `test-ffa-net.py`:** HUD text (read through `window.__PAC` render hook or `get_page_text` on the HUD element if it is DOM) contains `LEADER P` and `/4`; after a kill the victim overlay reads `RESPAWN IN` and counts down to 0; at a forced win (test inject `credit` + corners on both tabs) both tabs show `P1 OWNS THE MAZE` and the end menu opens. Run → FAIL.
- [ ] **Step 2: Implement:** in ffa `pac-loop` does NOT auto-exit on death (classic keeps the 8 s `netExit`); death overlay text `RESPAWN IN <s>` from `(respawnAt - world.tick) * 50 ms`, dazed hero drawn at 50 % alpha; HUD top line `LEADER P<id+1> — <corners>/4 corners, share <sharePct>%  ·  YOU #<rank>` (English, per lobby UI rule). Style stays the current canvas look — the real visual pass is Track 2.
- [ ] **Step 3:** Run F1–F5 → PASS; `test-pvp-kill.py` (classic) still PASS.
- [ ] **Step 4: Commit** `ui: ffa HUD leader line, respawn countdown`.

### Task 10: Make ffa the default for new rooms

**Files:** Modify `pac-world.js` (`RULESDECL` default `"ffa"`, `?rules=classic` opt-out), `pac-rooms.js` (create sends `rules`), any page gate that asserts classic-only behaviour (add `rules=classic` to its URL, one line each, commit message lists them).

- [ ] **Step 1:** Flip the default; run `zsh _v9-work/checkall.sh` + every `.py` gate in `_v9-work/` and the root `test-pvp-kill.py`.
- [ ] **Step 2:** For each red gate: decide by reading it whether it tests classic behaviour (all-dots win, death = out, 8 s exit). Yes → pin `rules=classic` in its URL. No → it is a real ffa bug: debug, don't pin.
- [ ] **Step 3:** All gates green. Update `README.md` "Идеята"/"Духове" sections with a short FFA rules block (Bulgarian, plain).
- [ ] **Step 4: Commit** `ffa is the default room rule`.

### Task 11: Probe the 100 %-loss-at-join hole (investigation only)

**Files:** Create `_v9-work/probe-join-loss.py` (uses `test-lan4.py`'s clamp-FIFO transport with loss 100 % on one link during join).

- [ ] **Step 1:** Write the probe: joiner's link at 100 % loss for 5 s from the join click, then 0 %. Record: does the joiner's hero move without inputs being acknowledged; does `pac-net.js:265` reconnect path fire twice (count `resume` sends in relay log).
- [ ] **Step 2:** Run 3×. Write the result (fact vs. guess, plain Bulgarian) into `_v9-work/TODO-v9.md`. No product change in this task — a fix becomes its own plan if the probe confirms the hole.

---

## Out of this plan (next plans)

- Track 2: Three.js renderer (camera spike first, owner plays it), lobby/HUD visual overhaul.
- Track 3: backend (login, match results, leaderboard), room restock-after-win (needs a relay "next match" message — it is a lobby/protocol feature, not a sim rule), transport seam for WebRTC.
- Ghost aggression curve for big crowds: tuned in playtest after Track 2, constants only.
