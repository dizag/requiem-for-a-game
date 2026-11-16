# Ghost Types Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner of a maze can give each ghost one of four types — GUARD (today's `ghost.patrol`), PATROL (route), HUNT, AMBUSH (stalker).

**Architecture:** Each new type is its own plugin beside `src/plugins/ghost-patrol` with a template (`check / make / valid`) and hooks, found by the existing `{k:"tpl", kind}` command. The core gets two small hook points (a per-ghost speed factor, a "stay" answer) and the View gets a per-ghost hidden flag; with no new template in use nothing in the simulation changes.

**Tech Stack:** Plain JS ESM (pure core + plugins), `node --test`, Playwright gates.

**Spec:** `docs/superpowers/specs/2026-11-16-ghost-types-design.md`

## Global Constraints

- A default game, and every world whose ghosts use only `ghost.patrol`, behaves and hashes exactly as today: `node --test test-b0/` all green (golden-old, golden-new, wire-hash, patrol.test.mjs included); `zsh _v9-work/checkall.sh` shows only the known reds (probe-take-seat, probe-reseat, probe-scope, probe-seatpick, test-conquest-net); `PAC_PAGE=index.html ~/projects/.venvs/playwright/bin/python -I _v9-work/pw.py test-b0/test-siege.py` and `.../pw.py test-b0/test-b0-owned.py` GREEN.
- Core and plugins stay pure: no DOM, no Math.random (use `w.rnd()`), no time, no fetch, no fs in `src/core`, `src/plugins`, `src/config`.
- Every tunable number is in `src/config/numbers.js` and read as `w.numbers.NAME`: HUNT_GSPD 850 (‰ of normal ghost speed), AMBUSH_SENSE 7 (BFS cells), AMBUSH_CREEP 450 (‰), AMBUSH_RANGE 3 (BFS cells), AMBUSH_WAKE_TICKS 200 (ticks, 10 s). Command-shape limits (route 2..6 points, range 1..8) stay in code.
- Template state (route index, AMBUSH `awakeUntil`) rides in the template entry `w.tpl[ghost]` (serialized by the ownership layer); each template's `valid()` checks it on restore.
- "Intruder" = alive hero with `id !== w.ownerSeat`. Touch/kill rules are not changed (siege rows decide).
- Player-visible text in English through `src/lang/en.js` (and `bg.js` keys mirrored); the core hands keys, never strings.
- Adding plugins to STD_PLUGINS changes `sessionHash` for standard rooms: old and new code cannot share a room. Accepted (relays get restarted by the owner after merge). Do not stop or restart relays on :8766/:8776; tests use their own ports; kill only your own PIDs.
- Old core `pacman-core.js`, `golden/` untouched. `_v9-work/` read/run only. No localStorage/sessionStorage/cookies. Local commits only, message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- A HUNT ghost and an AMBUSH ghost in the same maze as a GUARD: the GUARD's moves are identical to a run without them (the new hooks answer only for their own kind).
- AMBUSH snapshot taken while awake (`awakeUntil > tick`) and restored: same wake end, same hidden flag, same tickHash as the uninterrupted run.
- Intruder dies or leaves while AMBUSH is creeping / awake: the ghost goes home or keeps its wake timer, never freezes forever or throws.
- AMBUSH at its home cell with no intruder stands still (the "stay" answer), it does not wander off.
- The owner's tab (playing, or as siege commander) sees its lurking AMBUSH; an attacker's tab gets `hidden: true` for it and the renderer draws nothing there.

---

### Task 1: Core hook points and the new numbers

**Files:**
- Modify: `src/config/numbers.js` (5 entries above, with notes), `test-b0/numbers.test.mjs` (defaults list)
- Modify: `src/core/plugins.js` (HOOKS: add `ghostSpeed`, `ghostHidden`)
- Modify: `src/core/sim.js` (substep ghost speed ~1023; `decideGhost` owned branch ~745; `ghostTarget`)
- Modify: `src/core/view.js` (ghost entries ~156)
- Modify: `src/plugins/ghost-patrol/index.js` (export `bfs`, `detect`, `key` — no behaviour change)
- Test: `test-b0/ghost-hooks.test.mjs` (with a fixture plugin under `test-b0/fixtures/ghost-hook-plugin/index.js`)

**Interfaces:**
- Produces:
  - hook `ghostSpeed(w, g) -> number|null`: ‰ factor on the ghost's normal speed. sim.js asks it only when `w.mode === "owned" && w.tpl[g.ci]`; first non-null answer wins; the substep speed becomes `(gspd * f / 1000) | 0` (gspd as today, fright/dot-slow included). No answer = today's speed.
  - `ghostTarget` may answer `-1` = "stay on this cell": the ghost sets `g.rest = TICK_MS` and decides again after it.
  - hook `ghostHidden(w, g) -> boolean`: any true = the ghost is lurking. View ghost entries gain `lurk: boolean` and `hidden: boolean`; `hidden = lurk && the viewer is not the owner` (viewer is the owner when `seat === w.ownerSeat` or the view extras say this tab is the owned maze's commander — find how loop.js:407 marks commander mode and pass it through extras).
  - ghost-patrol exports `bfs(w, sx, sy, r, maxDepth)`, `detect(w, gx, gy, range)`, `key(x, y)` unchanged.

- [ ] **Step 1: Write the failing tests** — `ghost-hooks.test.mjs`:
  - `DEFAULTS.HUNT_GSPD === 850`, `AMBUSH_SENSE === 7`, `AMBUSH_CREEP === 450`, `AMBUSH_RANGE === 3`, `AMBUSH_WAKE_TICKS === 200`;
  - an owned world (build it as patrol.test.mjs does) with the fixture plugin whose template kind `"test.slow"` answers `ghostSpeed` 500: after 200 ticks the templated ghost covered about half the path cells of the same run with factor null (compare total movement; same seed, same inputs);
  - fixture answering `ghostTarget` -1: the ghost's cell is the same after 100 ticks;
  - fixture answering `ghostHidden` true: `buildView` for a non-owner seat gives that ghost `hidden: true, lurk: true`; for `w.ownerSeat` `hidden: false, lurk: true`; other ghosts `lurk: false`;
  - a world with only `ghost.patrol` templates: tickHash after 600 ticks equals the value computed at BASE (record it in the test from a run of the unchanged code before Step 3).
- [ ] **Step 2:** `node --test test-b0/ghost-hooks.test.mjs` — FAIL.
- [ ] **Step 3:** Implement as in Interfaces; add the five numbers (min/max sane, one plain English note each).
- [ ] **Step 4:** run the new test, then `node --test test-b0/` — all green.
- [ ] **Step 5:** Commit `Призраци: куки за скорост, „стой“ и скрит дух; новите числа`.

### Task 2: PATROL — a route of cells

**Files:**
- Create: `src/plugins/ghost-route/index.js`
- Modify: `src/plugins/index.js` (STD_PLUGINS after ghostPatrol)
- Test: `test-b0/ghost-route.test.mjs`

**Interfaces:**
- Consumes: `bfs`, `detect`, `key` from ghost-patrol; `w.fleeCell`.
- Produces: plugin id `ghost-route`, template kind `"ghost.route"`; command `{k:"tpl", ghost, kind:"ghost.route", route:[[x,y],...], onDetect, range}`; entry `{kind, route, onDetect, range, i}` (`i` = index of the point it is heading to, starts 0).

Rules: `check` why-strings in this order: `"bad route"` (not an array of 2..6 `[x,y]` integer pairs inside the maze), `"bad point"` (a point not open or not in `w.reach`), `"same point"` (two consecutive points equal, last→first included), `"bad onDetect"`, `"bad range"` (1..8). `ghostTarget`: intruder within `range` BFS → aggressive: its cell, passive: `w.fleeCell`; else if the ghost is on `route[i]`, `i = (i+1) % n`; answer `route[i]` as a cell key. `valid` = check + `i` integer in [0, n).

- [ ] **Step 1: Write the failing tests** — check refusals (each why above); a ghost given route [[a],[b],[c]] visits a, b, c, a in that order within N ticks (record visited route points); an intruder within range: aggressive moves toward it, passive away (as patrol.test.mjs checks GUARD); serialize mid-route, restore with same opts → same tickHash after 300 more ticks as the uninterrupted run.
- [ ] **Step 2:** run — FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** run the new test, then `node --test test-b0/` — all green.
- [ ] **Step 5:** Commit `Призраци: патрул по маршрут`.

### Task 3: HUNT

**Files:**
- Create: `src/plugins/ghost-hunt/index.js`
- Modify: `src/plugins/index.js`
- Test: `test-b0/ghost-hunt.test.mjs`

**Interfaces:**
- Produces: plugin id `ghost-hunt`, kind `"ghost.hunt"`; command `{k:"tpl", ghost, kind:"ghost.hunt"}` (no other fields; any extra field is ignored); entry `{kind}`. `ghostSpeed` → `w.numbers.HUNT_GSPD` for its ghosts; `ghostTarget` → the cell of the intruder nearest by BFS over the whole maze (ties → lowest hero id); none → null (the core's owned wander).

- [ ] **Step 1: Write the failing tests** — the hunter's BFS distance to a far intruder (outside any GUARD range, e.g. 20 cells) shrinks over 200 ticks; with `numbers:{HUNT_GSPD:1000}` it covers more cells than with defaults in the same run; no intruder → it still moves (wander), no throw; snapshot/restore tickHash equal.
- [ ] **Step 2:** run — FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** run the new test, then `node --test test-b0/` — all green.
- [ ] **Step 5:** Commit `Призраци: ловец`.

### Task 4: AMBUSH — the stalker

**Files:**
- Create: `src/plugins/ghost-ambush/index.js`
- Modify: `src/plugins/index.js`
- Test: `test-b0/ghost-ambush.test.mjs`

**Interfaces:**
- Produces: plugin id `ghost-ambush`, kind `"ghost.ambush"`; command `{k:"tpl", ghost, kind:"ghost.ambush", home:[x,y]}` (why `"bad home"`: not an integer pair inside the maze, not open, or not in `w.reach`); entry `{kind, home, awakeUntil}` (`awakeUntil` = -1 at make).

Decision (`ghostTarget`, at a cell center; N = `w.numbers`):
1. awake (`awakeUntil > w.tick`): nearest intruder by BFS anywhere → its cell; none → home logic (step 4).
2. lurking, an intruder within `N.AMBUSH_RANGE` BFS → `awakeUntil = w.tick + N.AMBUSH_WAKE_TICKS`, answer its cell.
3. lurking, an intruder within `N.AMBUSH_SENSE` BFS → its cell (creep).
4. else: on home → `-1` (stay); not on home → home cell.
`ghostSpeed`: lurking → `N.AMBUSH_CREEP`; awake → null (normal). `ghostHidden`: lurking (`awakeUntil <= w.tick`). `valid`: home check + `awakeUntil` integer ≥ -1.

- [ ] **Step 1: Write the failing tests** — an intruder 10 cells away: the ghost stays home (`-1`), hidden; at 6 cells: it moves toward the intruder, still hidden, slower than a normal ghost; at ≤3: `awakeUntil === tick + 200`, `lurk` false in the View; after the wake with the intruder gone: lurking again and walking home, then standing on home; snapshot while awake → restore → same `awakeUntil`, same tickHash after 300 ticks; `numbers:{AMBUSH_SENSE:12}` starts creeping from farther.
- [ ] **Step 2:** run — FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** run the new test, then `node --test test-b0/` — all green.
- [ ] **Step 5:** Commit `Призраци: засада, която дебне`.

### Task 5: The owner's panel, the drawing and the texts

**Files:**
- Modify: `src/adapters/hud-dom/command-panel.js` (type picker GUARD / PATROL / HUNT / AMBUSH; GUARD = today's controls and still sends `kind:"ghost.patrol"`; PATROL: clicks on the maze add route points (2..6, a CLEAR-ROUTE button), plus passive/aggressive and range; HUNT: no extra controls; AMBUSH: one click sets home)
- Modify: `src/adapters/render-canvas2d/render.js` (skip ghosts with `hidden`; draw a `lurk` ghost faded for the owner)
- Modify: `src/plugins/ghost-route/` + `src/plugins/ghost-ambush/` (`viewData` + `view.js`, shown while the panel is open: the route as numbered points with lines, the ambush home as a mark — follow ghost-patrol's `viewData`/`view.js`)
- Modify: `src/lang/en.js`, `src/lang/bg.js` (keys for GUARD, PATROL, HUNT, AMBUSH, the hints "tap cells for the route", "tap the hiding cell", "CLEAR ROUTE")
- Test: extend `test-b0/owned-app.test.mjs` where it drives the panel; new Playwright gate `test-b0/test-ghost-types.py` modelled on `test-b0/test-b0-owned.py` (own relay port, own PIDs): owner A sets HUNT on ghost 0 and AMBUSH on ghost 1; attacker B's page never draws ghost 1 while it lurks (read the View the page exposes the way test-b0-owned.py does) and sees it after the strike; A's page shows it faded.

- [ ] **Step 1: Write the failing tests** (as above).
- [ ] **Step 2:** run — FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** run the new tests, then the full gates from Global Constraints.
- [ ] **Step 5:** Commit `Призраци: таблото на собственика, рисуване и надписи`.
