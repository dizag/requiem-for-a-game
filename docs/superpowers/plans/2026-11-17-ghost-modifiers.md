# Ghost Modifiers (STEALTH, RUSH) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner can give a templated ghost one modifier: STEALTH (not shown on an attacker's minimap, through a JSON visibility table ready for fog of war) or RUSH (faster with an attacker within 3 cells). The old "lurking ghost" path and unused code are removed.

**Architecture:** A new plugin `src/plugins/ghost-mods` owns the `{k:"mod"}` command, the RUSH speed and the STEALTH tag. Each modifier lives in its own file, reached through a table `{stealth, rush}`. A new core module `src/core/visibility.js` decides, from `src/config/decisions/visibility.json`, whether a viewer sees a ghost in the maze and on the minimap. The View passes `see: {maze, minimap}` to the renderer. The hook `ghostTags` replaces `ghostHidden`.

**Tech Stack:** plain ES modules, `node --test`, Playwright (python) browser tests, CodeGraph for code search (`codegraph sync .`, then `codegraph explore "<symbols>"`).

**Spec:** `docs/superpowers/specs/2026-11-17-ghost-modifiers-design.md`

## Global Constraints

- Work only in `~/projects/pacman-conquest`, branch `conquest-a`. Local commits only, **never push**. Every commit ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Do not modify: `golden/`, `pacman-core.js`, `multiplayer-hotjoin/`, anything starting with `_` (`_v9-work/` is read/run only).
- Never stop or restart the servers on :8766 / :8776. Tests use their own ports; stop only your own processes.
- No HTML in JS: no tag strings, no `innerHTML` with markup; no inline `<script>` or `on*=` in HTML. Markup goes in `<template>` in `index.html`, and JS clones and fills it.
- MVC + hexagonal: model = pure state, view = DOM only, controller = command table. Ports and adapters.
- No nested if-chains: use a function table `{a: fn}` or `switch`. Decision rows `[if, do]` in JSON (through `src/core/decide.js`) where they pay off.
- Player-facing text is English, through the language files (`src/lang/en.js`, `src/lang/bg.js`). Every tunable number goes in `src/config/config.json` + `src/config/numbers.js`.
- No localStorage, sessionStorage or cookies.
- **A world with no modifier must hash exactly as today.** `node --test test-b0/` golden tests stay green, and `golden/` is untouched.
- Do not change code or tests only to turn a red green. Tests of the removed "lurk" feature are removed or rewritten for `see` (Task 3). That removes a feature; it is not hiding a failure.
- Search code with CodeGraph first (`codegraph sync .` once, then `codegraph explore`), then grep.

## Review Focus

1. **A `mod` field on a restored snapshot with an unknown value**: restore must refuse it with why `"bad mod"`, never crash. Task 1 test `restore refuses an unknown mod`.
2. **Changing the ghost type drops the modifier**: `{k:"tpl"}` on a ghost with `mod` stores a fresh entry with no `mod` key. Task 1 test `tpl replaces the entry and drops mod`.
3. **RUSH ghost under an ambush order**: it goes at normal speed (the core's ghostSpeed already returns null for an ordered ghost). Task 2 test `an ordered RUSH ghost has normal speed`.
4. **The owner in commander mode (watching after its hero fell)**: it still sees its STEALTH ghost on the minimap. Task 3 test `commander sees stealth on the minimap`.
5. **An eaten STEALTH ghost or a mod on a non-templated ghost**: `{k:"mod"}` on a ghost with no template is refused, and a STEALTH ghost stays drawn in the maze for everyone. Task 1 test `mod needs a template`; Task 3 test `stealth ghost is drawn in the maze for a foreign viewer`.

---

### Task 1: The `ghost-mods` plugin and the `{k:"mod"}` command

**Files:**
- Create: `src/plugins/ghost-mods/index.js`
- Modify: `src/plugins/index.js` (add `ghostMods` to `STD_PLUGINS` right after `siege`, before `ghostPatrol`, so its hooks answer before the type plugins)
- Modify: `src/core/plugins.js` (the loader collects each plugin's `mods: [names]` into `bundle.mods`, a frozen list)
- Modify: `src/core/sim.js:708` `w.templateValid` (an entry with its own `mod` key must have a value in `bundle.mods`, otherwise why `"bad mod"`; checked before `t.valid`)
- Test: `test-b0/ghost-mods.test.mjs`

**Interfaces:**
- Produces: plugin `{id:"ghost-mods", version:1, mods:["stealth","rush"], cmds:{mod}, hooks:{…}}`. Entry field `w.tpl[i].mod: "stealth"|"rush"` exists only when set. Export `MODS` (the table `{stealth: {...}, rush: {...}}`) and `modOf(w, g) -> string|null` (the `mod` of `w.tpl[g.ci]`, or null).
- The command: `{k:"mod", ghost, mod: "stealth"|"rush"|null}`. Check: owned, `seat === w.ownerSeat`, integer ghost index in range, `w.tpl[ghost]` not null, `mod === null` or a key of `MODS`. Apply: set `entry.mod`, or `delete entry.mod` for null. No `w.rnd()` draw.

- [ ] **Step 1: Write the failing tests** in `test-b0/ghost-mods.test.mjs` (style as `test-b0/ghost-hunt.test.mjs`: `Core.createWorld({seed, mode:"conquest", owned:true, nHeroes})`):
  - `ghost-mods is in STD_PLUGINS right after siege`: `ids.indexOf("ghost-mods") === ids.indexOf("siege") + 1`.
  - `mod needs a template`: `w.applyCmd(w.ownerSeat, {k:"mod", ghost:0, mod:"rush"}) === false` while `w.tpl[0]` is null.
  - `mod is set and cleared`: after a `{k:"tpl", ghost:0, kind:"ghost.hunt"}`, `{k:"mod", ghost:0, mod:"stealth"}` returns true and `w.tpl[0].mod === "stealth"`; `{… mod:null}` returns true and `"mod" in w.tpl[0] === false`.
  - `mod refuses others`: refused for an unknown name `"bait"`, for a non-owner seat, and for ghost index `-1` and `w.ghosts.length`.
  - `tpl replaces the entry and drops mod`: set stealth, then send `tpl` hunt again; `"mod" in w.tpl[0] === false`.
  - `no modifier, same hash`: two worlds with the same seed and the same `tpl` commands, one with a mod set and then cleared and one never touched; `serialize()` is equal and the wire hash is equal after 300 ticks.
  - `restore refuses an unknown mod`: take a serialized world with a hunt ghost, set its entry's `mod` to `"bait"` in the JSON, then `w.templateValid(entry) === "bad mod"`; with `"rush"` it is `null`.
  - `mod draws no w.rnd()`: the `rn` in `serialize()` is unchanged by the command.
- [ ] **Step 2: Run them, expect FAIL**: `node --test test-b0/ghost-mods.test.mjs` fails because the plugin is missing.
- [ ] **Step 3: Implement** the plugin, the loader's `mods` list and the `templateValid` check. `MODS` entries are empty objects for now; Tasks 2 and 3 fill them. Write the check/apply as table rows (as in ghost-patrol's `cmds`), not nested ifs.
- [ ] **Step 4: Run** `node --test test-b0/`. Expected: all green. `sessionHash` changes (new plugin id + new command): this is expected, and the owner restarts the relays later (not you).
- [ ] **Step 5: Commit** `Модификатори T1: плъгин ghost-mods и команда mod`.

### Task 2: RUSH

**Files:**
- Create: `src/plugins/ghost-mods/rush.js`
- Modify: `src/plugins/ghost-mods/index.js` (hook `ghostSpeed` dispatches through `MODS[mod].speed` when present)
- Modify: `src/config/config.json` (new `ghosts.rush: {range: 3, speed: <value>}`), `src/config/numbers.js` (new `RUSH_RANGE` "ghosts.rush.range", unit cells, limits 1..10; `RUSH_GSPD` "ghosts.rush.speed", the same unit and limits as `HUNT_GSPD`, with English descriptions)
- Test: `test-b0/ghost-mods.test.mjs`

**Interfaces:**
- Consumes: `modOf` and `MODS` from Task 1. `nearestIntruder(w, gx, gy, range) -> {h, d}|null` from `src/plugins/ghost-patrol/index.js`.
- Produces: `rush.speed(w, g) -> number|null`: `w.numbers.RUSH_GSPD` when `nearestIntruder(w, cellX, cellY, w.numbers.RUSH_RANGE)` is non-null, else null (the type's own speed then applies).

- [ ] **Step 1: Write the failing tests:**
  - `rush ghost is faster with an intruder within RUSH_RANGE`: place a hero 3 BFS steps from a RUSH hunt ghost; the `ghostSpeed` hook of ghost-mods returns `w.numbers.RUSH_GSPD`. At 4 steps it returns null.
  - `rush beats the type's speed`: a hunt ghost with RUSH within range; the core's speed (`w.ghostSpeed` if exposed, else measure the distance moved over N ticks against a plain hunt ghost with the same seed) uses RUSH_GSPD, not HUNT_GSPD.
  - `an ordered RUSH ghost has normal speed`: give the ghost an order through ghost-orders' `newEvent`/`give`; the core's speed for it is null.
  - `the owner's own hero does not trigger rush`: only `hero.id !== w.ownerSeat` counts.
  - `numbers`: `RUSH_RANGE` defaults to 3; both appear in `numbers.js` with limits and description.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** For `RUSH_GSPD`, choose a value that makes the ghost about 1.3× its normal speed, using the same conversion as `HUNT_GSPD`. Say the value and why in the commit message.
- [ ] **Step 4: Run** `node --test test-b0/`. Expected: all green.
- [ ] **Step 5: Commit** `Модификатори T2: RUSH`.

### Task 3: Visibility table, STEALTH, removal of the lurk path

**Files:**
- Create: `src/config/decisions/visibility.json`, `src/core/visibility.js`
- Modify: `src/core/plugins.js` (hook `ghostTags` replaces `ghostHidden` in `HOOKS` and the comment block)
- Modify: `src/core/sim.js:757-761` (remove `w.ghostLurks`; add `w.ghostTags(g) -> string[]`: owned + templated only, the union of every `ghostTags` hook's array, else `[]`)
- Modify: `src/core/view.js` (each ghost gets `see: {maze, minimap}` from `visibility.js`; remove `lurk` and `hidden` and their JSDoc; the `owner` flag stays: own seat or `extras.commander`)
- Modify: `src/adapters/render-canvas2d/render.js` (main draw and the near-ghost frame skip `!g.see.maze`; minimap skips `!g.see.minimap`; remove `LURK_ALPHA`, the fade and the `"~"` mark)
- Modify: `src/plugins/ghost-mods/index.js` (+ `stealth.js`: hook `ghostTags` returns `["stealth"]` for a STEALTH ghost)
- Modify tests that assert the removed lurk path: `test-b0/ghost-hooks.test.mjs`, `test-b0/ghost-types-view.test.mjs`, `test-b0/ghost-ambush.test.mjs:285`, `test-b0/test-ghost-types.py:71`. Rewrite each for `see` / `ghostTags` where the behaviour still exists; delete only the asserts about fading and full hiding.
- Test: `test-b0/visibility.test.mjs`

**Interfaces:**
- `visibility.json`: `{"ghost": [ {"if":"owner","do":"show"}, {"if":"stealthOnMinimap","do":"hide"}, {"do":"show"} ]}`
- `visibility.js` exports `seeGhost(ctx) -> boolean`, with ctx `{owner: boolean, place: "maze"|"minimap", tags: string[]}`. Tests and acts are named functions compiled with `compileTable("visibility.ghost", …)` once at load. Pure; knows no plugin, only tag strings.
- View ghost: `{x, y, h, ci, eaten, see: {maze: boolean, minimap: boolean}}`.

- [ ] **Step 1: Write the failing tests** in `test-b0/visibility.test.mjs`:
  - `table`: `seeGhost({owner:true, place:"minimap", tags:["stealth"]}) === true`; `seeGhost({owner:false, place:"minimap", tags:["stealth"]}) === false`; `seeGhost({owner:false, place:"maze", tags:["stealth"]}) === true`; `seeGhost({owner:false, place:"minimap", tags:[]}) === true`.
  - `the loader knows ghostTags, not ghostHidden`.
  - `stealth ghost is drawn in the maze for a foreign viewer`: a world with ghost 0 hunt + stealth; `buildView(w, foreignSeat).ghosts[0].see` deep-equals `{maze:true, minimap:false}`; for `w.ownerSeat` it is `{maze:true, minimap:true}`.
  - `commander sees stealth on the minimap`: `buildView(w, foreignSeat, {commander:true}).ghosts[0].see.minimap === true`.
  - `no stealth, all seen`: every ghost of a world with no mods has `see` `{maze:true, minimap:true}` for every seat.
  - `renderer`: as the existing renderer test in `ghost-hooks.test.mjs` (stub canvas), a foreign view with a stealth ghost draws it in the maze but not on the minimap.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** the files above. Remove `ghostHidden`, `ghostLurks`, `lurk`, `hidden`, `LURK_ALPHA` everywhere (check with `codegraph explore` and `grep -rn` that no reference is left outside the forbidden folders).
- [ ] **Step 4: Run** `node --test test-b0/`. Expected: all green. Then run `PAC_PAGE=index.html ~/projects/.venvs/playwright/bin/python -I _v9-work/pw.py test-b0/test-ghost-types.py`. Expected: green.
- [ ] **Step 5: Commit** `Модификатори T3: таблица за видимост, STEALTH, махнат пътят за дебнещ дух`.

### Task 4: Modifier row in the command panel

**Files:**
- Modify: `index.html` `cmdPanelTpl` (a new `<div class="cmdp-r">` with a label `data-t="cmd.mod"` and three buttons `data-mod="none|stealth|rush"`, `data-t="cmd.mod.none|cmd.mod.stealth|cmd.mod.rush"`)
- Modify: `src/lang/en.js` (`cmd.mod: "Modifier"`, `cmd.mod.none: "None"`, `cmd.mod.stealth: "Stealth"`, `cmd.mod.rush: "Rush"`), `src/lang/bg.js` (the same keys, in the style that file uses)
- Modify: `src/adapters/hud-dom/command-panel.js` (state `mod: "none"`, reset by `selectGhost`; the click table gains `data-mod`; APPLY sends the `tpl` command as today, and then `{k:"mod", ghost, mod}` when mod is not "none"; the chosen button is marked as the type buttons are)
- Modify: `test-b0/test-ghost-types.py` (a case: owner picks a ghost, HUNT + Stealth, APPLY → `w.tpl[i].mod === "stealth"`; a foreign tab's View has `see.minimap === false` for it)
- Test: the existing panel node tests (find them with `codegraph explore "command-panel"`), plus the browser test above

**Interfaces:**
- Consumes: the `{k:"mod"}` command from Task 1.

- [ ] **Step 1: Write the failing tests**: a node panel test where picking ghost 0, HUNT, Rush, APPLY yields intents `[{k:"cmd", c:{k:"tpl", ghost:0, kind:"ghost.hunt"}}, {k:"cmd", c:{k:"mod", ghost:0, mod:"rush"}}]`; with None only the first; picking another ghost resets to None. Add the browser case above.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** No markup in JS; the button handling goes through the panel's existing click table.
- [ ] **Step 4: Run** `node --test test-b0/` and the three browser tests (`test-ghost-types.py`, `test-siege.py`, `test-b0-owned.py`, each with `PAC_PAGE=index.html ~/projects/.venvs/playwright/bin/python -I _v9-work/pw.py <file>`). Expected: green.
- [ ] **Step 5: Commit** `Модификатори T4: ред за модификатор в командния панел`.

### Task 5: Remove unused code

**Files:** whatever the search finds, outside the forbidden folders.

- [ ] **Step 1:** `codegraph sync .`, then list functions, constants and exports under `src/` with no reference anywhere in the repo (`src/`, `test-b0/`, `index.html`, `*.py`, `_v9-work/` scripts count as users). Use `codegraph explore` per candidate and confirm with `grep -rn <name>`.
- [ ] **Step 2:** Write the list (name, file:line, why unused) in the task report before deleting anything. Do not count as unused: plugin fields the loader reads by name (`viewData`, `view`, `hooks`, `templates`, `cmds`, `mods`, …) and anything a test fixture imports.
- [ ] **Step 3:** Delete them, along with comments that describe only them.
- [ ] **Step 4: Run** `node --test test-b0/` and the three browser tests. Expected: green, with the same count as before minus nothing (no test deleted in this task).
- [ ] **Step 5: Commit** `Почистване: махнат неизползван код`.

### Task 6: Full check, guide, merge into main

- [ ] **Step 1: Run** `zsh _v9-work/checkall.sh`. Expected: only the known reds (probe-take-seat, probe-reseat, probe-scope, probe-seatpick, test-conquest-net). Any new red: stop and report, do not "fix" the test.
- [ ] **Step 2:** Update `docs/superpowers/2026-11-17-next-session-guide.md`, in plain Bulgarian:
  - §1: STEALTH and RUSH are done.
  - §5а: BAIT is a future skill the owner unlocks, LINK is not wanted now.
  - New: the visibility table (`visibility.json`) is where fog of war goes.
  - The relays must be restarted by the owner, because `sessionHash` changed.
- [ ] **Step 3: Commit** `Ръководство: модификаторите STEALTH и RUSH са готови`, then `git fetch . conquest-a:main`. No push.
