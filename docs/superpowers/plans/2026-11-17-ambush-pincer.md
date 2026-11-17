# Ambush pincer + ghost controller Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A general order inbox for owned ghosts (the "controller") and a new, visible AMBUSH that, on an intruder, orders nearby ghosts into a pincer.

**Architecture:** The core gets two generic hooks: `ghostOrder` (asked first for every owned ghost, templated or not) and `onTplSet` (fired when the owner sets/clears a ghost's template). A new plugin `ghost-orders` owns an `orders` layer (one slot per ghost + a list of events) and answers `ghostOrder`. `ghost-ambush` is rewritten: it keeps only the home walk in `ghostTarget`, and its `onTick` triggers / ends ambush and flee events through `ghost-orders`' API. The pincer geometry is a pure module.

**Tech Stack:** plain ES modules, `node --test`, Playwright gate via `_v9-work/pw.py`.

**Spec:** `docs/superpowers/specs/2026-11-17-ambush-pincer-design.md` (read it first).

## Global Constraints

- Work only in `~/projects/pacman-conquest`, branch `conquest-a`. Local commits only, never push. Every commit ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never edit `golden/`, `pacman-core.js`, `multiplayer-hotjoin/`, anything starting with `_`. Never stop/restart the servers on :8766 and :8776.
- No HTML in JS; markup in `<template>` in `index.html`. MVC + hexagonal. No nested if-chains: function tables / `switch` / ordered `[test, act]` rows.
- **Decision tables live in JSON** (owner 2026-11-17), one file per table group in `src/config/decisions/`. A table is an ordered list of rows `{"if": "<testName>", "do": "<actName>"}`; a row without `"if"` always matches and must be last. The code holds only function tables of named tests and acts; `src/core/decide.js` (Task 0b) checks every name when the game loads (unknown name, missing catch-all → throw) and picks the first matching row. Required tables: the controller's source priority, the answer per order kind, the ambush/flee event end checks, the commander's trigger checks, the pincer slot order.
- **Encapsulation, MVC-like** (owner 2026-11-17): each unit is split into **data** (JSON: `config.json`, `decisions/*.json`), **logic** (pure named tests/acts and geometry, own module, no hooks) and **wiring** (the plugin's `index.js`: hooks → logic, nothing else). A module exposes a small named API and hides its state; a plugin never reads or writes another plugin's layer fields, only calls its exported functions (ghost-ambush uses ghost-orders only through `newEvent/give/orderOf/members/endEvent/events`). One file, one responsibility.
- Core and plugins are pure: no DOM, no `Math.random`, no time; `onTick` and `ghostOrder` never call `w.rnd()`.
- A world with no order (no AMBUSH ghost) must decide, draw `w.rnd()` and `tickHash()` exactly as today; golden tests unchanged and green.
- All tunable values in `src/config/config.json`, grouped by section (bounds/unit/note in `src/config/numbers.js`, Task 0); no ghost stands still on purpose: "hold a point" = keep moving within `GHOST_ROAM` of it; player text in English via `src/lang/en.js` (and `bg.js`).
- Search code with `codegraph explore "<symbols>"` (run `codegraph sync .` first) before grep.
- Do not change code or a test only to turn red green.

## Review Focus

1. Two AMBUSH commanders trigger in the same tick on overlapping ghosts → deterministic: commanders processed by ascending ghost index, the later one's orders replace (newer wins). Test in Task 4.
2. Hot-join mid-ambush: `serialize()`→`restore()` into a fresh world mid-event, then both worlds step N ticks → identical `tickHash()` and `serialize()`. Test in Task 4.
3. An owned maze spawns a new ghost while orders exist → the slot list grows, no throw, the new ghost has no order. Test in Task 2.
4. Intruder dies or its seat empties (hero `alive === false`) mid-ambush → the event ends the same tick and every member returns to its own logic. Test in Task 4.
5. Hero facing a wall, standing on a junction, or in a dead end at trigger → `pincerSpots` still returns cells, walks are bounded (no endless loop on a cycle). Test in Task 3.
6. `config.json` served to the browser: the page must load it as a JSON module (`with {type:"json"}`) from the static server; a missing or wrong MIME type would blank the game. Covered by the Task 5 browser gate.

---

### Task 0: One `config.json` with sections, base values and owner units (owner 2026-11-17)

The owner wants one JSON file, grouped by part of the game, with a `base` section; speeds (and the catch distance) are percentages of a base value, distances are in cells, times in seconds. The code keeps reading today's flat internal integers (`w.numbers.GSPD` in ‰, `KILL_MC` in mc, `*_TICKS` in ticks, `*_MS` in ms): `numbers.js` converts once at load. Per-world overrides (`worldOpts.numbers`) keep the flat internal names and units (they ride the wire).

**Files:**
- Create: `src/config/config.json` — exactly this (today's behaviour; Task 2 adds `ghosts.default.roam`, Task 4 replaces the ambush keys):
  ```json
  {
    "base":       { "speed": 100, "cell": 1, "second": 1 },
    "hero":       { "powerSpeed": 110 },
    "ghosts": {
      "default":  { "speed": 92, "frightSpeed": 70, "dotSpeed": 50, "catchDistance": 55,
                    "seeDistance": 14, "respawn": 3, "huntScatterCycle": 15, "scatter": 7 },
      "hunt":     { "speed": 78.2 },
      "ambush":   { "senseRange": 7, "creepSpeed": 41.4, "triggerRange": 3, "wake": 10 }
    },
    "energizers": { "recharge": 60, "max": 5, "power": 8, "shortPower": 4 },
    "conquest":   { "cooldown": 30 },
    "siege":      { "needPct": 75, "dotBack": 20, "towerBack": 30, "attackCool": 30,
                    "shield": 3, "away": 10 },
    "relay":      { "lagCut": 1, "resume": 15 }
  }
  ```
  `base.speed` = the hero's normal speed (100 = itself); `base.cell` = one cell; `base.second` = one second. Changing a base rescales every value of its kind.
- Modify: `src/config/numbers.js` — `import CONFIG from "./config.json" with { type: "json" };`; each entry becomes `N(at, conv, min, max, unit, note)`: `at` = config path, `conv` = a key of the converter table below, `min`/`max`/`unit` stay in internal units as today; `def = CONV[conv](valueAt(at), CONFIG.base)`. Header comment: "change values in config.json; this file holds paths, converters, bounds and notes".
- Test: `test-b0/numbers.test.mjs`

**Converter table** (`CONV`, a function table; `b` = `CONFIG.base`; every result `Math.round`ed):

| conv | to internal | used by |
|---|---|---|
| `speedPct` | ‰ = v / b.speed × 1000 | GSPD, GSPD_FRT, GSPD_DOT, HPOW |
| `ghostSpeedPct` | ‰ of the default ghost = v / `ghosts.default.speed` × 1000 | HUNT_GSPD, AMBUSH_CREEP |
| `cellPct` | mc = v / 100 × b.cell × 1000 | KILL_MC |
| `cellsMc` | mc = v × b.cell × 1000 | CHASE_MC |
| `cells` | cells = v × b.cell | AMBUSH_* ranges, GHOST_ROAM |
| `secTicks` | ticks = v × b.second × 1000 / 50 | SCT_PERIOD, SCT_WINDOW, RECHARGE_TICKS, COOLDOWN_TICKS, DOT_BACK, TOWER_BACK, SHIELD_TICKS, AWAY_TICKS, AMBUSH_WAKE_TICKS, AMBUSH_REST |
| `secMs` | ms = v × b.second × 1000 | RESPAWN_MS, POW_MS, POW_SHORT_MS, ATTACK_COOL, LAG_CUT, RESUME_MS |
| `plain` | v | ENERG_MAX, NEED_PCT |

  Path map: hero.powerSpeed→HPOW; ghosts.default.speed→GSPD, frightSpeed→GSPD_FRT, dotSpeed→GSPD_DOT, catchDistance→KILL_MC, seeDistance→CHASE_MC, respawn→RESPAWN_MS, huntScatterCycle→SCT_PERIOD, scatter→SCT_WINDOW; ghosts.hunt.speed→HUNT_GSPD; ghosts.ambush.senseRange→AMBUSH_SENSE, creepSpeed→AMBUSH_CREEP, triggerRange→AMBUSH_RANGE, wake→AMBUSH_WAKE_TICKS; energizers.recharge→RECHARGE_TICKS, max→ENERG_MAX, power→POW_MS, shortPower→POW_SHORT_MS; conquest.cooldown→COOLDOWN_TICKS; siege.needPct→NEED_PCT, dotBack→DOT_BACK, towerBack→TOWER_BACK, attackCool→ATTACK_COOL, shield→SHIELD_TICKS, away→AWAY_TICKS; relay.lagCut→LAG_CUT, resume→RESUME_MS.
  Ghost types are keyed by type (guard, patrol, hunt, ambush), not by colour. A type's speed is a percentage of `base.speed` like every speed; the converter turns it into the factor the code applies to the default ghost speed.

**Interfaces:**
- Produces: `src/config/config.json`; `numbers.js` exports `NUMBERS`, `DEFAULTS`, `checkNumbers`, `mergeNumbers` (same names and shapes), plus `CONV` and `checkConfig(config, table) -> string|null`.
- Load-time check (throws `Error("config.json: <why>")`): a leaf path no entry points at ("unknown ghosts.x.y"; `base.*` are known), an entry whose path is missing ("missing ghosts.ambush.triggerRange"), a value that is not a finite number ≥ 0 ("ghosts.default.speed must be a number"), a base value ≤ 0, or a converted value outside `[min, max]` ("ghosts.default.speed out of range"). Percentages and seconds may have decimals; the converted internal value is an integer.

- [ ] **Step 1: Write the failing tests**: `"config.json leaves and NUMBERS paths match one to one"`; `"DEFAULTS are exactly today's internal values"` (the existing `"defaults equal today's constants"` test must stay green unchanged — that is the proof the conversion is exact); `"each converter turns a sample into the internal unit"` (one row per `CONV` key, e.g. `speedPct(92) === 920`, `ghostSpeedPct(78.2) === 850`, `secTicks(10) === 200`, `secMs(8) === 8000`, `cellPct(55) === 550`); `"doubling base.second doubles every time value"`; `"checkConfig refuses unknown, missing, non-number, bad base and out-of-range values"` (one case each, message names the path).
- [ ] **Step 2: Run** `node --test test-b0/numbers.test.mjs` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `node --test test-b0/` → all green (internal values unchanged, so golden is unchanged); `node --check net-server.js`; `numbers-relay.test.mjs` covers the relay's import. The Task 5 browser gate proves the page loads the JSON module.
- [ ] **Step 5: Commit** `Настройки: config.json по раздели, базови стойности, проценти/клетки/секунди`.

From here on, "add a number NAME at PATH = V (conv)" in this plan means: V at PATH in `config.json` **and** `NAME: N(PATH, conv, min, max, unit, note)` in `numbers.js`.

---

### Task 0b: Decision-table helper `src/core/decide.js`

**Files:**
- Create: `src/core/decide.js`
- Test: `test-b0/decide.test.mjs`

**Interfaces:**
- Produces:
  - `compileTable(name: string, rows: Array<{if?: string, do: string}>, tests: {[n]: (ctx)=>boolean}, acts: {[n]: (ctx)=>any}) -> CompiledTable` — throws `Error("<name>: unknown test X" | "<name>: unknown act X" | "<name>: the last row must have no if" | "<name>: a row without if before the end" | "<name>: empty")`. Pure; called once at module load by each owner of a table.
  - `decide(table: CompiledTable, ctx) -> any` — returns the act result of the first row whose test is true (or that has no `if`).
  - `compileList(name, list: string[], allowed: string[]) -> string[]` — for order-only tables (priority, slot order): every name allowed, no duplicates, all allowed present; else throws `"<name>: ..."`.
- The helper knows nothing about ghosts; it is the one place the JSON row format is defined.

- [ ] **Step 1: Write the failing tests**: `"first matching row wins"`, `"row without if is the catch-all"`, `"unknown test / unknown act / catch-all not last / empty table are refused at compile"` (one case each, message names the table), `"compileList refuses unknown, duplicate and missing names"`.
- [ ] **Step 2: Run** `node --test test-b0/decide.test.mjs` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `node --test test-b0/` → all green.
- [ ] **Step 5: Commit** `Решения: общ помощник за таблиците в JSON (decide.js)`.

---

### Task 1: Core hooks `ghostOrder` and `onTplSet`

**Files:**
- Modify: `src/core/plugins.js` (HOOKS list ~line 94; the hook comment block above it)
- Create: `src/config/decisions/ghost-control.json` = `{"sources": ["order", "template", "walk"]}` — who commands an owned ghost, first to last; read with `compileList("ghost-control.sources", ..., ["order","template","walk"])`.
- Modify: `src/core/sim.js` (`ghostSpeed` ~725, `decideGhost` owned branch ~757, add `w.tplSet` near `w.templateValid` ~701)
- Modify: `src/plugins/ghost-patrol/index.js` (`cmds.tpl.apply`, `cmds.tplClear.apply` ~200-205)
- Test: `test-b0/ghost-hooks.test.mjs` (add tests)

**Interfaces:**
- Produces:
  - hook `ghostOrder(w, g) -> cellKey | -1 | -2 | null` — asked in owned mode for every ghost that is not eaten, before the template; the first non-null answer wins; `-1` = stay this tick (same handling as `ghostTarget`'s `-1`; kept for the hook contract, no sender uses it); `-2` = roam: take today's random-walk step (`walkTo` a random candidate) and skip the template; `null` = no order. Must be pure (no state change, no `w.rnd()`): the core may ask it twice per decision.
  - hook `onTplSet(w, ghost)` — fired after the owner's template for `ghost` changed (set or cleared).
  - `w.tplSet(ghost: int, entry: object|null) -> void` — writes `w.tpl[ghost] = entry`, then fires every `onTplSet(w, ghost)`.
  - `ghostSpeed(g)` in sim.js returns `null` (normal speed) when `ghostOrder` answers non-null for `g`, before asking the template's `ghostSpeed` hooks.

- [ ] **Step 1: Write the failing tests** in `test-b0/ghost-hooks.test.mjs`, each building an owned world with `Core.createWorld({seed, mode:"conquest", owned:true, nHeroes:2, plugins:[...Core.STD_PLUGINS, probe]})` where `probe` is an inline test plugin `{id:"order-probe", version:1, hooks:{...}}`:
  - `"ghostOrder steers an untemplated ghost"`: probe answers `ghostOrder` with a fixed reachable cell K for ghost 0 only; step until ghost 0 stands on K (bound 400 ticks) → `assert.deepEqual(cellOf(w.ghosts[0]), K)`; `w.tpl[0] === null` throughout.
  - `"ghostOrder beats the template and gives normal speed"`: ghost 0 gets `{k:"tpl", ghost:0, kind:"ghost.hunt"}`; probe orders it to K → ghost 0 reaches K (bound 400 ticks); a spy plugin placed after the STD plugins records every `ghostSpeed(w, g)` call → no call for ghost 0 while the order stands.
  - `"-1 from ghostOrder holds the ghost"`: probe answers -1 for ghost 0 once it is on K; over the next 60 ticks its cell stays K.
  - `"-2 from ghostOrder roams and ignores the template"`: ghost 0 has a `ghost.hunt` template and an intruder in sight; probe answers -2 → over 100 ticks ghost 0 changes cell at least 5 times and the spy `ghostTarget` is never called for it.
  - `"no order: same rnd draws and tickHash as without the probe"`: probe answering null always; two worlds (with/without probe, same seed, same driver) stepped 600 ticks → equal `tickHash()` every tick and equal `JSON.parse(w.serialize()).rn`.
  - `"tplSet fires onTplSet once per command"`: probe records `onTplSet` calls; owner sends `{k:"tpl", ghost:1, kind:"ghost.hunt"}` then `{k:"tplClear", ghost:1}` → calls `[1, 1]`, and `w.tpl[1] === null` after.
- [ ] **Step 2: Run** `node --test test-b0/ghost-hooks.test.mjs` → FAIL ("unknown hook ghostOrder").
- [ ] **Step 3: Implement**: add `"ghostOrder", "onTplSet"` to HOOKS (document both in the comment block); in `decideGhost`'s owned branch walk the `ghost-control.sources` list through a function table `{order, template, walk}`, each returning "decided" or "pass": `order` asks the orders for `!g.eaten` ghosts (`-1` → `g.rest = TICK_MS`, decided; `-2` → the random-walk step, decided; a key → `steerTo`, decided if it steered); `template` is today's template code; `walk` is today's random-walk line. With the default list and no order the calls and `w.rnd()` draws are exactly today's; `ghostSpeed` checks the order first; add `w.tplSet`; ghost-patrol's `tpl`/`tplClear` apply call `w.tplSet(...)`.
- [ ] **Step 4: Run** `node --test test-b0/` → all green (426 + new).
- [ ] **Step 5: Commit** `Ядро: куки ghostOrder и onTplSet (управител на духовете)`.

---

### Task 2: Plugin `ghost-orders` (the controller and its layer)

**Files:**
- Create: `src/plugins/ghost-orders/index.js` (wiring: layer + hooks + the exported API)
- Create: `src/plugins/ghost-orders/acts.js` (logic: named tests/acts for the answer, pure)
- Create: `src/config/decisions/ghost-orders.json`:
  ```json
  { "hold":  [ {"if": "nearPoint", "do": "roam"}, {"do": "goToPoint"} ],
    "chase": [ {"if": "heroGone",  "do": "none"}, {"do": "heroCell"} ],
    "flee":  [ {"if": "heroGone",  "do": "none"}, {"do": "fleeCell"} ] }
  ```
  (`nearPoint` = within `GHOST_ROAM` BFS steps of `cell`; `roam` → -2; `goToPoint` → `cell`; `heroGone` = hero not alive; `none` → null; `heroCell` → the hero's cell; `fleeCell` → `w.fleeCell(g, hero)`). The JSON's keys must equal `ORDER_ACTS`.
- Modify: `src/plugins/index.js` (import; place `ghostOrders` right before `ghostAmbush` in `STD_PLUGINS`; header comment)
- Test: `test-b0/ghost-orders.test.mjs`

**Interfaces:**
- Consumes: hooks `ghostOrder`, `onTplSet`, `onTick` (Task 1); `w.fleeCell(g, h)` (core).
- Produces (named exports):
  - `ORDER_ACTS = ["hold", "chase", "flee"]`
  - Order shape: `{ev: int, act: "hold"|"chase"|"flee", cell: cellKey|null, hero: int}` (`cell` only for hold). The spec's "until tick" is left out: every order ends with its event, and no sender needs a deadline yet (YAGNI; add it with the first sender that does).
  - `newEvent(w, {kind: string, by: int, hero: int}) -> int` — appends `{id, kind, by, hero, t0: w.tick}` to the event list, returns the new id (ids count up from 1, never reused; the counter is in the layer).
  - `give(w, ghost: int, order) -> void` — writes the ghost's slot (replaces whatever was there: newer wins).
  - `orderOf(w, ghost) -> order|null`
  - `members(w, evId) -> int[]` — ghost indices whose slot has `ev === evId`, ascending.
  - `endEvent(w, evId) -> void` — clears every slot of that event and removes the event.
  - `events(w, kind) -> event[]` — live events of that kind, ascending id.
  - Layer `orders`: `{id:"orders", kind:"EVENT", deps:["actors"], modes:["conquest"], checksum: sumOf(serialize)}`; serialized `{n: nextId, s: [slot|null per ghost], e: [events]}`; `check` refuses a slot/act/event that does not fit the shapes above or a slot list whose length differs from the snapshot's ghost count; empty state is `{n:1, s:[...nulls], e:[]}`.
- Behaviour:
  - `ghostOrder(w, g)`: no slot or `g.eaten` → null; else a row table on `act`: `hold` → `-2` (roam) when the ghost is within `GHOST_ROAM` BFS steps of `cell`, else `cell` (owner 2026-11-17: ghosts never stand still; one that reaches its point keeps moving around it); `chase` → the hero's cell (hero not alive → null); `flee` → `w.fleeCell(g, hero)` (hero not alive → null).
  - `onTplSet(w, ghost)`: clears that ghost's slot only (the event goes on for the others).
  - `onTick(w)` (owned only): grows `s` with nulls to `w.ghosts.length`; clears the slot of every eaten ghost; removes events that have no members left.

- [ ] **Step 1: Write the failing tests** in `test-b0/ghost-orders.test.mjs` (owned world, 2 heroes):
  - `"ghost-orders sits right before ghost-ambush in STD_PLUGINS"`.
  - `"give + hold: the ghost walks to the cell, then keeps moving around it"`: reaches within `GHOST_ROAM` of the cell (bound 400 ticks); over the next 200 ticks it changes cell at least 10 times and is never farther than `GHOST_ROAM + 1` BFS steps from the cell.
  - Number (Task 0 form): `GHOST_ROAM` at `ghosts.default.roam` = 2 (`cells`), bounds 1..10, "cells", "A ghost sent to a point, or an AMBUSH ghost at home, keeps moving within this many path steps of it."
  - `"chase follows the hero; a dead hero ends the answer"`: order chase on the intruder; after `h.alive = false`, `orderOf` still set but the ghost random-walks (ghostOrder null) — and next `onTick` keeps the slot (ending is the sender's job).
  - `"newer order replaces the older"`: two events, both `give` ghost 0; `orderOf(w,0).ev` is the second id; `members(w, firstId)` is `[]`.
  - `"endEvent clears its slots only"`.
  - `"tplClear on a member drops only that member"`: event with ghosts 0 and 1; owner `tplClear` ghost 0 → `orderOf(w,0) === null`, `orderOf(w,1)` unchanged.
  - `"an eaten member loses its order"`: set `w.ghosts[0].eaten = true`, one `w.step` → `orderOf(w,0) === null`.
  - `"a spawned ghost gets an empty slot"` (Review Focus 3): orders exist, force a ghost spawn the way `owned.test.mjs` does, step → `layer.s.length === w.ghosts.length`, new slot null, no throw.
  - `"serialize/restore round-trip keeps orders; a broken orders snapshot is refused"` (bad act, bad length).
  - `"classic world has no orders layer; golden hashes unchanged"` (classic `createWorld` → `w.layerState.orders === undefined`).
- [ ] **Step 2: Run** `node --test test-b0/ghost-orders.test.mjs` → FAIL (module missing).
- [ ] **Step 3: Implement** `src/plugins/ghost-orders/index.js` with the exports above; the `ghostOrder` answer is `decide(TABLES[order.act], ctx)` over the compiled `ghost-orders.json`; register in `src/plugins/index.js`.
- [ ] **Step 4: Run** `node --test test-b0/` → all green. If a test pins `STD_PLUGINS` ids/order or a conquest `wireHash`/`sessionHash` value, update that expectation only for the added plugin/layer and say so in the commit message.
- [ ] **Step 5: Commit** `ghost-orders: управител на духовете (слот на дух + събития)`.

---

### Task 3: Pure pincer geometry

**Files:**
- Create: `src/plugins/ghost-ambush/pincer.js` (logic: geometry + assignment, pure)
- Create: `src/config/decisions/pincer.json` = `{"slots": ["front", "back", "frontExits", "backExits"]}` — the order spots are filled in; read with `compileList("pincer.slots", ..., ["front","back","frontExits","backExits"])`; leftovers and the commander always chase (spec).
- Test: `test-b0/ambush-pincer.test.mjs`

**Interfaces:**
- Consumes: `bfs(w, gx, gy, region, maxDepth)` and `key` from `src/plugins/ghost-patrol/index.js`; `w.cell(x, y)`.
- Produces:
  - `pincerSpots(w, hero) -> {front: Spot, back: Spot}`, `Spot = {cell: cellKey, exits: cellKey[]}`.
    - Front direction = `hero.h` if that neighbour is open, else the first open of DIRS order `[up, right, down, left]`; back direction = the opposite of front if open, else the first other open direction; no other open direction → `back.cell` = the hero's cell, `back.exits = []`.
    - Walk: start at the neighbour in that direction (the hero's own cell never counts, even on a junction); at each cell: 3+ open neighbours → junction, stop; only the way back open → dead end, stop; else continue through the single other exit. Bounded by `w.COLS * w.ROWS` steps (a corridor loop with no junction stops at the bound on the last cell).
    - `exits` of a junction spot = for each open neighbour except the one the walk came from, the result of the same walk from that neighbour away from the junction (dedupe; drop the hero's cell and the two jaw cells); dead-end spot → `[]`.
  - `assignPincer(w, spots, joiners: int[], commander: int) -> Array<{ghost: int, act: "hold"|"chase", cell: cellKey|null}>`
    - Slot order from `pincer.json` (default: `front.cell`, `back.cell`, then `front.exits` in order, then `back.exits` in order).
    - For each slot: among unassigned joiners except the commander, the one with the smallest BFS distance to the slot cell (unreachable = skipped), ties → lowest ghost index → `{act:"hold", cell}`. Slots left without a ghost are skipped.
    - Every joiner left over → `{act:"chase", cell:null}`; the commander → `{act:"chase"}` always, listed first.

- [ ] **Step 1: Write the failing tests** with hand-built mazes (find a seed whose maze has the needed shape, as `ghost-ambush.test.mjs`'s `setup` does, or assert on `w.cell` geometry found by search):
  - `"front and back are the first junctions along the corridor"`: hero mid-corridor facing along it → `front.cell`/`back.cell` equal the junctions a test-local walk finds; both have ≥3 open neighbours.
  - `"hero on a junction: its own cell never counts"` (Review Focus 5).
  - `"hero facing a wall turns to the first open direction"` (Review Focus 5).
  - `"dead end ahead: the dead end is the spot, no exits"`.
  - `"hero in a dead end facing out: back is the hero's cell"`.
  - `"walk on a junction-less loop stops at the bound"`: stub `w` object `{COLS, ROWS, cell}` describing a ring corridor → returns, no throw.
  - `"assign: nearest to FRONT, then BACK, then exits, rest chase, commander chases"` with a stub distance setup on a real maze; ties → lower index.
- [ ] **Step 2: Run** `node --test test-b0/ambush-pincer.test.mjs` → FAIL.
- [ ] **Step 3: Implement** `pincer.js` (pure, no `w.rnd()`).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `Засада: геометрия на клещите (pincer.js)`.

---

### Task 4: New AMBUSH: trigger, events, end, flee

**Files:**
- Modify: `src/plugins/ghost-ambush/index.js` (wiring only: template entry, hooks `ghostTarget`/`onTick`, calls into rules.js; rewrite its header comment)
- Create: `src/plugins/ghost-ambush/rules.js` (logic: the named tests and acts below, pure apart from the orders API calls the acts make)
- Create: `src/config/decisions/ambush.json`:
  ```json
  { "events": {
      "ambush": [ {"if": "heroDead", "do": "end"}, {"if": "noMembers", "do": "end"},
                  {"if": "heroPowered", "do": "endAndFlee"}, {"if": "heroEscaped", "do": "end"},
                  {"do": "keep"} ],
      "flee":   [ {"if": "heroDead", "do": "end"}, {"if": "noMembers", "do": "end"},
                  {"if": "heroNotPowered", "do": "end"}, {"if": "heroEscaped", "do": "end"},
                  {"do": "keep"} ] },
    "trigger": [ {"if": "eaten", "do": "skip"}, {"if": "hasOrder", "do": "skip"},
                 {"if": "resting", "do": "skip"}, {"if": "noIntruderInRange", "do": "skip"},
                 {"if": "intruderPowered", "do": "startFlee"}, {"do": "startAmbush"} ] }
  ```
- Modify: `src/config/numbers.js` (lines 33-38)
- Rewrite: `test-b0/ghost-ambush.test.mjs`
- Delete: `test-b0/ghost-ambush-hide.test.mjs` — but first move into `test-b0/ghost-hooks.test.mjs` any assertion it makes about the core `ghostHidden` → View `hidden`/`lurk` → renderer path, re-expressed with an inline probe plugin answering `ghostHidden` (the hook and the View/render code stay: STEALTH will want them).

**Interfaces:**
- Consumes: `newEvent, give, members, endEvent, events, orderOf` (Task 2); `pincerSpots, assignPincer` (Task 3); `nearestIntruder, bfs, key, reachableCell` (ghost-patrol); hero `pow`, `alive`, `h`.
- Produces:
  - Template entry `{kind:"ghost.ambush", home:[x,y], restUntil:-1}` (replaces `awakeUntil`); `valid` checks `restUntil` integer ≥ -1.
  - Hooks: `ghostTarget` (home rows only: within `GHOST_ROAM` BFS steps of home → `null`, which is today's random-walk step; else the home cell — it never stands still), `onTick`. No `ghostSpeed`, no `ghostHidden`.
  - Event kinds `"ambush"` and `"flee"`, `by` = commander ghost index.
  - Numbers: keep `AMBUSH_RANGE` 3 (description: "How close (path steps) an attacker must come to the AMBUSH ghost to set off the ambush."); add (Task 0 form; `ghosts.ambush.joinRange` = 12 `cells`, `.escapeRange` = 12 `cells`, `.rest` = 10 s `secTicks`) `AMBUSH_JOIN: N(12, 1, 60, "cells", "Ghosts this close (path steps) to the attacker join the ambush.")`, `AMBUSH_ESCAPE: N(12, 1, 60, "cells", "The ambush ends when the attacker is farther than this (path steps) from every ghost in it.")`, `AMBUSH_REST: N(200, 0, 72000, "ticks", "How long an AMBUSH ghost waits after an ambush before it can set off another.")`; remove `AMBUSH_SENSE`, `AMBUSH_CREEP`, `AMBUSH_WAKE_TICKS` and their `config.json` keys (`senseRange`, `creepSpeed`, `wake`).
- `onTick(w)` (owned only), in this order:
  1. **Event checks** — for each live event of kinds `ambush`/`flee` (ascending id), first matching row of `ambush.json` `events[kind]` (compiled with `compileTable`):
     - ambush: hero not alive → end; no members → end; hero `pow > 0` → end it and start a `flee` event for the same members (same `by`, same hero); hero farther than `AMBUSH_ESCAPE` BFS from every member → end; else keep.
     - flee: hero not alive → end; no members → end; hero `pow <= 0` → end; farther than `AMBUSH_ESCAPE` from every member → end; else keep.
     - On every end: if `w.tpl[by]` is still an ambush entry, set its `restUntil = w.tick + AMBUSH_REST`.
  2. **Trigger** — for each ghost with an ambush entry (ascending index), first matching row of `ambush.json` `trigger`: eaten → skip; has any order → skip; `w.tick < restUntil` → skip; no intruder within `AMBUSH_RANGE` (`nearestIntruder` from its cell) → skip; intruder `pow > 0` → `flee` event: every non-eaten ghost within `AMBUSH_JOIN` BFS of the intruder (commander included) gets `{act:"flee", hero}`, and `restUntil = w.tick + AMBUSH_REST`; else → `ambush` event: joiners = non-eaten ghosts within `AMBUSH_JOIN` of the intruder plus the commander; `give` each result of `assignPincer(w, pincerSpots(w, hero), joiners, commander)`.

- [ ] **Step 1: Write the failing tests** in `test-b0/ghost-ambush.test.mjs` (keep its helpers `setup`, `bfs`, `driver`, `rejects`; owner parked far away, energizers cleared, ghosts positioned with `w.ghostSet`):
  - `"the ambush command stores {kind, home, restUntil:-1}, no w.rnd() draw"`; `"bad home"` (as today); `"a snapshot with a bad restUntil is refused"`.
  - `"never hidden"`: through a whole ambush, `buildView(w, intruderSeat).ghosts[0].hidden === false` and `.lurk === false` every tick.
  - `"roams around home; an intruder at RANGE+1 sets nothing off"`: over 200 ticks with no intruder the ghost changes cell at least 10 times and stays within `GHOST_ROAM + 1` of home.
  - `"intruder at RANGE: an ambush event; nearest joiner holds FRONT, next holds BACK, commander chases"` — assert the slots equal `assignPincer` of the same inputs, and a ghost farther than `AMBUSH_JOIN` from the intruder has no order.
  - `"orders win over the members' own templates"`: a GUARD member (template `ghost.patrol`) walks to its hold cell.
  - `"escape ends it; the members go back to their own logic; the commander rests"`: teleport the intruder far (`w.setPos`) → same tick `members === []`, `restUntil === tick + AMBUSH_REST`; an intruder back within range before the rest ends sets nothing off; after, it does.
  - `"no time limit"`: intruder kept within `AMBUSH_ESCAPE` of a member for 2000 ticks (parked, members holding) → the event is still live.
  - `"the commander eaten: the others keep their orders"`: `w.ghosts[commander].eaten = true` → commander's slot cleared, the other members unchanged.
  - `"a new owner command to the commander: only the commander leaves"`.
  - `"a new owner command to a member: only that member leaves"`.
  - `"powered intruder: no ambush, the joiners flee"`: `intr.pow = 100` before it comes in range → a `flee` event, every joiner `act:"flee"`, no `ambush` event; after `pow` ends the flee event ends and no ambush starts until the rest is over.
  - `"powered mid-ambush: the ambush stops, its members flee, no resume"`.
  - `"intruder dies mid-ambush: ends at once"` (Review Focus 4: also with `alive = false` set directly).
  - `"two commanders, same tick: the higher index wins shared ghosts"` (Review Focus 1).
  - `"hot-join mid-ambush"` (Review Focus 2): at a tick with a live event, `restore` `serialize()` into a fresh world; step both 300 ticks with the same driver → equal `tickHash()` every tick and equal `serialize()` at the end.
  - `"a world with no AMBUSH ghost hashes as before"`: STD world vs. a world built without `ghost-orders`/`ghost-ambush` plugins, same seed and driver, 600 ticks → equal `tickHash()`.
- [ ] **Step 2: Run** `node --test test-b0/ghost-ambush.test.mjs` → FAIL.
- [ ] **Step 3: Implement** the entry, `ghostTarget`, `EVENT_ROWS`, `TRIGGER_ROWS`, `onTick`; the numbers; move the hook-level hidden assertions to `ghost-hooks.test.mjs` and delete `ghost-ambush-hide.test.mjs`; fix any other test that read the removed numbers (`numbers*.test.mjs`) only where it names them.
- [ ] **Step 4: Run** `node --test test-b0/` → all green.
- [ ] **Step 5: Commit** `Засада: видим командир, клещи, бягство при енерджайзер`.

---

### Task 5: Panel hint, texts, browser gate

**Files:**
- Modify: `src/lang/en.js`, `src/lang/bg.js` (`cmd.hintHome`)
- Modify: `src/adapters/hud-dom/command-panel.js` (header comment lines ~25-26 only, if it mentions hiding)
- Modify: `test-b0/test-ghost-types.py` (the AMBUSH hint text and the header comment that points at the hide test)
- Modify: `src/plugins/index.js` header comment (AMBUSH no longer "lurks and stalks")

**Interfaces:** none new.

- [ ] **Step 1: Change** `cmd.hintHome` in en.js to `"tap the lookout cell"` (bg.js: `"цъкни клетката за засада"`); update `test-ghost-types.py`'s expected hint to the new English text.
- [ ] **Step 2: Run** `node --test test-b0/lang.test.mjs` → PASS.
- [ ] **Step 3: Run** `PAC_PAGE=index.html ~/projects/.venvs/playwright/bin/python -I _v9-work/pw.py test-b0/test-ghost-types.py` → GREEN; same for `test-siege.py` and `test-b0-owned.py`.
- [ ] **Step 4: Commit** `Засада: подсказка в панела, текстове, браузърен тест`.

---

### Task 6: Full check and merge

- [ ] **Step 1: Run** `node --test test-b0/` → all green; report the count.
- [ ] **Step 2: Run** `zsh _v9-work/checkall.sh` → only the known reds (probe-take-seat, probe-reseat, probe-scope, probe-seatpick, test-conquest-net). Any other red → stop and report, do not merge.
- [ ] **Step 3: Update** `docs/superpowers/2026-11-17-next-session-guide.md` §1 (what is done, new test count, the new commit) and §5a (ambush done; ALERT is now the separate map project; modifiers STEALTH/RUSH/BAIT/LINK remain; the controller is the path for their orders). Commit `Ръководство: засадата с клещи е готова`.
- [ ] **Step 4: Merge** `git fetch . conquest-a:main` (local only, never push).
