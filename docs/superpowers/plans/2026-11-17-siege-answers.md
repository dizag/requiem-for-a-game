# Siege answers (Q2, Q4, Q6, Q7) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Apply the owner's four siege rulings: one away number (15 s), a powered hero eats a plain hero it is pressed against, the 30 s attack wait counts from death, and an undelivered owner command expires after 60 s.

**Architecture:** Q6 is a numbers change (`AWAY_TICKS` reads the same config entry as `RESUME_MS`). Q2 is a core change in `src/core/sim.js`, limited to owned mode. Q4 touches the page's leave path (`loop.js` → `main.js` → `relay-net.js`) and the relay's `coolSeat`. Q7 is a relay timer in `net-server.js`.

**Tech Stack:** Plain ES modules, `node --test`, the relay `net-server.js` (ws), Python Playwright for browser checks.

**Spec:** `docs/superpowers/specs/2026-11-17-siege-answers-design.md`

## Global Constraints

- Repo `~/projects/pacman-conquest`, branch `conquest-a`. Local commits only; never push. Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Do not modify `golden/`, `pacman-core.js`, `multiplayer-hotjoin/`, or anything whose name starts with `_` (`_v9-work/` may be read and run).
- Classic play must keep its hash: the golden tests stay green unchanged.
- Never start, stop or restart the relays on :8766 / :8776.
- No localStorage / sessionStorage / cookies. No HTML in JS. No nested `if` chains: use tables, lists of checks, or `switch`.
- Balance numbers live in `src/config/config.json` and `src/config/numbers.js` (owner units in config, internal integers via `CONV`).
- Do not change code or tests only to turn a red green; a red you cannot explain is reported, not silenced.
- Fast tests: `node --test test-b0/` (505/505 before this plan). Full: `zsh _v9-work/checkall.sh` — known reds: probe-take-seat, probe-reseat, probe-scope, probe-seatpick, test-conquest-net.

## Review Focus

1. Q2 in classic or conquest (not owned): two heroes pressed together must behave exactly as before — test pins classic unchanged (Task 2).
2. Q2 with both heroes still powered, or both plain, while pressed: nobody dies — test pins it (Task 2).
3. Q4 with a bogus `dead` (negative, huge, not a number): the relay must not shorten the wait by more than `DEAD_MAX_MS` nor crash — test pins it (Task 3).
4. Q4 an attacker who leaves alive (no `dead`): wait counts from the leave, as now — test pins it (Task 3).
5. Q7 a command stamped normally inside 60 s must not get a late `ok:false` — test pins it (Task 4).

---

### Task 1: Q6 — one away number

**Files:**
- Modify: `src/config/numbers.js` (the `AWAY_TICKS` entry), `src/config/config.json` (drop `siege.away`), `src/plugins/siege/index.js` (comments that say 10 s / AWAY_MS 10000)
- Test: `test-b0/numbers.test.mjs`, plus any test that hard-codes 200 for `AWAY_TICKS` or reads `siege.away`

**Interfaces:**
- Produces: `DEFAULTS.AWAY_TICKS === 300` (= `relay.resume` 15 s in ticks); `DEFAULTS.RESUME_MS === 15000`. The `AWAY_TICKS` override name in `worldOpts.numbers` stays.

- [ ] **Step 1: Failing test** in `numbers.test.mjs`: change the expected `AWAY_TICKS` to 300, and add a test `"AWAY_TICKS comes from relay.resume"` asserting `NUMBERS.AWAY_TICKS.at === "relay.resume"`, `NUMBERS.AWAY_TICKS.conv === "secTicks"`, and `DEFAULTS.AWAY_TICKS * 50 === DEFAULTS.RESUME_MS`.
- [ ] **Step 2: Run** `node --test test-b0/numbers.test.mjs` — FAIL (200 vs 300 / `siege.away`).
- [ ] **Step 3: Implement.** `AWAY_TICKS: N("relay.resume", "secTicks", 0, 72000, "ticks", "How long an away player's seat waits before it counts as out — the relay's resume time, in ticks.")`. Remove `"away": 10` from `siege` in `config.json`. If `checkConfig` refuses two entries on one path or flags `siege.away` as missing, adjust `checkConfig` minimally so one config value may feed several entries — explain in the report. Update siege comments (10 s → 15 s, `relay.resume`).
- [ ] **Step 4: Run** `node --test test-b0/` — all green. Tests that step exactly `AWAY_TICKS` ticks read the constant and need no change; fix only literals that encoded 200 / 10 s, and list them in the report.
- [ ] **Step 5: Commit** `Обсада В6: едно число за изгубена връзка (relay.resume, 15 s)`.

### Task 2: Q2 — a powered hero eats a plain hero pressed against it (owned only)

**Files:**
- Modify: `src/core/sim.js` (the hero×hero loop in `killCheck`, around lines 968-980; `heroWall` around 432)
- Test: `test-b0/siege-touch.test.mjs` (create; or add to the existing siege hero-touch test file if one exists — name it in the report)

**Interfaces:**
- Consumes: `heroPowState`, `heroTouch`, `KILL2`, `w.mode`.
- Produces: in owned mode only, the hero×hero kill check treats a pair as touching at `dist² < CONTACT2`, where `CONTACT_MC = KILL_MC + (the largest distance a hero can move in one substep in this world)`. Derive that step from the world's existing hero speed and `SUB_MS` (no new config number). Classic and conquest keep `KILL2`.

Why: `heroWall` forbids a step ending closer than `KILL_MC`, so two blocked heroes stop at a distance in `[KILL_MC, KILL_MC + one step)`; the kill check needs `< KILL_MC`, so they never touch. Widening only the kill check by one step in owned makes "pressed against" count, and leaves blocking unchanged.

- [ ] **Step 1: Failing tests** (owned world, 2 heroes, attacker seat ≠ `w.ownerSeat` and owner; find a straight corridor by search, as `rushSetup` in `ghost-mods.test.mjs` does):
  - `"pressed powered heroes: when one power ends, the other eats it"` — both given `pow` > 0 with the second's `pow` shorter, both wanting toward each other; step until both stopped (positions unchanged for 3 ticks), assert both alive; step until the shorter power ends + 2 ticks; assert the plain one `alive === false` and `deadTo`/`by` names the powered seat; the powered one alive.
  - `"pressed heroes, both powered or both plain: nobody dies"` — same set-up, 100 ticks, both alive in each case.
  - `"classic: pressed heroes keep the old rule"` — the same corridor scenario in a classic (non-owned) 2-hero world: after the power ends, both still alive (the old behaviour). Plus `node --test test-b0/` golden tests unchanged.
- [ ] **Step 2: Run** the new file — first test FAILS (victim still alive).
- [ ] **Step 3: Implement** the owned-only `CONTACT2` in the hero×hero loop of `killCheck` via a small table keyed by mode (`{owned: CONTACT2}` with `KILL2` as the default), not an `if` chain.
- [ ] **Step 4: Run** `node --test test-b0/` — all green, golden included.
- [ ] **Step 5: Commit** `Обсада В2: опрян силен герой изяжда героя без сила`.

### Task 3: Q4 — the attack wait counts from death; an eaten owner always waits

**Files:**
- Modify: `src/app/loop.js` (expose time since own death), `src/app/main.js` (`leave()` passes it), `src/adapters/net-relay/relay-net.js` (`net.leave(opts)`, `net.close(opts)`), `src/ports/net.js` (JSDoc of `leave`/`close`), `net-server.js` (the `leave` handler ~line 2270, `coolSeat` ~1272, `expireAway` ~1053)
- Test: `test-b0/relay-siege.test.mjs` (relay), `test-b0/net-adapter.test.mjs` (the leave frame)

**Interfaces:**
- Produces:
  - `loop.deadMs(): number|null` — ms since the player's own hero died (the existing `deathAt`), `null` while alive or with no seat.
  - `net.leave(opts?: {dead?: number})` sends `{t:"leave"}` or `{t:"leave", dead}`; `net.close(opts?)` forwards `opts` to `leave`.
  - Relay: `coolSeat(r, cid, at, died)` — `at` = the death moment (ms), `died` = true when the seat died. An owner is cooled when `died` or `attackersIn(r)`; an attacker always.
  - Relay constant `DEAD_MAX_MS = 10000` (page `DEATH_EXIT_MS` 8000 + 2000 slack; a protocol limit, so not in numbers.js — say so in its comment). `dead` is used only if it is a finite number `>= 0`; it is clamped to `DEAD_MAX_MS`.
- Cool start: leave with valid `dead` → `now − min(dead, DEAD_MAX_MS)`; leave without it → `now` (as today); away expiry (`expireAway`) → the expiry moment (`now`), with `died = true` (today it is `pd.cutAt`).

- [ ] **Step 1: Failing tests** in `relay-siege.test.mjs`, following `"cool refuses re-entry for 30 s"` (it uses `PAC_ATTACK_COOL`):
  - `"cool counts from the death: leave with dead"` — attacker leaves with `{t:"leave", dead: D}`; re-entry refused with `ms` ≈ `ATTACK_COOL − D` (±300 ms).
  - `"a bogus dead does not shorten the wait past DEAD_MAX_MS"` — `dead` = `1e9`, `-5`, `"x"`: refused `ms` ≈ `ATTACK_COOL − 10000`, `ATTACK_COOL`, `ATTACK_COOL` respectively; relay still serves.
  - `"an attacker leaving alive is cooled from the leave"` — no `dead`: `ms` ≈ `ATTACK_COOL`.
  - `"an eaten owner waits even after the attackers left"` — attacker in, attacker leaves, then owner leaves with `dead`: owner's re-entry refused `refused.cool`. And the peaceful owner leave (no `dead`, no attackers) is still not cooled.
  - In `net-adapter.test.mjs`: `net.close({dead: 1234})` sends `{t:"leave", dead:1234}`; `net.close()` sends `{t:"leave"}` with no `dead` key.
- [ ] **Step 2: Run** both files — the new tests FAIL.
- [ ] **Step 3: Implement** relay (validation as a list of checks, not nested `if`), adapter, `loop.deadMs`, and `main.leave()` passing `{dead: c.loop.deadMs()}` only when it is not `null`.
- [ ] **Step 4: Run** `node --test test-b0/` — all green. Then `PAC_PAGE=index.html ~/projects/.venvs/playwright/bin/python -I _v9-work/pw.py test-b0/test-siege.py` — no new reds (report the result).
- [ ] **Step 5: Commit** `Обсада В4: чакането почва от смъртта; изяден собственик чака винаги`.

### Task 4: Q7 — a held owner command expires after 60 s

**Files:**
- Modify: `src/config/config.json` (`relay.xcHold: 60`), `src/config/numbers.js` (`XC_HOLD`), `net-server.js` (`armXC`/`carryXC`/`dropXC`, the stamp path ~2311, the onXC path ~1504)
- Test: `test-b0/steward.test.mjs` (or the file that already tests XC drops — name it in the report), `test-b0/numbers.test.mjs`, `test-b0/numbers-relay.test.mjs` if it lists the relay numbers

**Interfaces:**
- Produces: `XC_HOLD: N("relay.xcHold", "secMs", 1000, 600000, "ms", "An owner command a player holds this long without playing it is dropped.")`, default 60000. Relay reads it like `ATTACK_COOL_MS`, with env override `PAC_XC_HOLD` for tests.
- Rule: each time an XC is handed to a live carrier, a hold timer of `XC_HOLD` starts (restarted on re-hand). When it fires and the XC is still in `r.xc`, `dropXC(r, e)` — the commander gets `{t:"XC", id, ok:false}`, log `XC-`. Stamping or dropping clears the timer. A stamp arriving after the drop is already ignored (the `r.xc.get(m.ref)` check) — a test pins that.

- [ ] **Step 1: Failing tests:**
  - `"a live carrier that never stamps: the XC drops after XC_HOLD"` — relay with `PAC_XC_HOLD=400`; a raw-ws carrier seat that ignores `XR`; commander sends XC; commander receives `{t:"XC", ok:false}` within ~400–1500 ms.
  - `"a stamp after the hold drop is not relayed"` — the carrier then sends `{t:"X", ref:id, ...}`; no other seat receives it.
  - `"a timely stamp gets no late ok:false"` — carrier stamps at once; no `ok:false` arrives within 2×`XC_HOLD`.
  - `numbers.test.mjs`: `DEFAULTS.XC_HOLD === 60000`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** the hold timer beside the existing TTL timer (`e.hold`), cleared in `dropXC` and on stamp.
- [ ] **Step 4: Run** `node --test test-b0/` — all green.
- [ ] **Step 5: Commit** `Обсада В7: заповед, задържана 60 s, пада`.
