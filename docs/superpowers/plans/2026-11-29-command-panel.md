# COMMAND panel, StarCraft-style — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the COMMAND panel with a single column that has a row of 4
ghost buttons, two rows of orders, and a live small plan of the whole maze
where you tap points. Every press takes effect at once.

**Architecture:** The DOM-free rules decide what each press does and return
the intents to send. They live in `command-panel-rules.js` and a new
`command-orders.js`. A new `command-plan.js` sizes the small plan, turns a
tap into a cell, and draws the plan on a canvas from the View.
`command-panel.js` keeps only the DOM: it clones the templates, wires the
buttons, and redraws the plan on every `update(v)`. Wire commands and ghost
plugins do not change.

**Tech Stack:** Plain ES modules, Canvas 2D, `node --test`, Python + Playwright
browser gates.

**Spec:** `docs/superpowers/specs/2026-11-29-command-panel-design.md`

## Global Constraints

- No change to the wire commands (`tpl`, `mod`, `tplClear`, `own`), the ghost plugins, or `pacman-core.js`.
- Never restart the :8766 / :8776 relays. Restart the dev server only with `sh deploy/dev-up.sh`.
- No HTML in JS. Markup goes in `index.html` `<template>`s. Text goes only through `t(key)` and `textContent`.
- Use dispatch tables, not nested ifs. Every file stays under 300 lines.
- Every number lives in `src/config/numbers-table.js` + `src/config/config.json`.
- Player texts go in every lang file: `src/lang/bg.js` and `src/lang/en/command.js`.
- Run related tests one file at a time: `node --test test-b0/<file>.test.mjs`.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never push.

## Review Focus

1. A press with no ghost picked sends nothing. Guards against an order going to ghost -1.
2. Picking ghost B after ghost A starts from B's own orders, read from the View, and never sends A's points for B.
3. A tap on the plan's edge or outside the maze gives a cell inside the maze or null. A tap on a wall adds nothing.
4. The plan draws every live hero, even under the spawn shield, and every ghost. Each hero shows the right ours/foreign ring and owner/transit/attack icon.
5. A tap on the plan must not reach the game canvas, so it never moves my hero.

---

### Task 1: Two config numbers

**Files:**
- Modify: `src/config/numbers-table.js` (next to `CMD_RANGE_MAX`, line ~127)
- Modify: `src/config/config.json` (`"commands"`)
- Test: `test-b0/command-panel.test.mjs` (new)

**Interfaces:**
- Produces:
  - `DEFAULTS.CMD_RANGE_DEF` — path `commands.range.default`, 1..100, default 3. Doc: "The detect range every GUARD / PATROL order from the panel uses (path steps)."
  - `DEFAULTS.GUARD_HALF` — path `commands.guard.half`, 1..20, default 3. Doc: "A GUARD area is this many cells on each side of the cell the owner taps."

- [ ] **Step 1: Write the failing test**
```js
test("config: panel range default and guard half", () => {
  assert.equal(DEFAULTS.CMD_RANGE_DEF, 3);
  assert.equal(DEFAULTS.GUARD_HALF, 3);
  assert.ok(DEFAULTS.CMD_RANGE_DEF >= DEFAULTS.CMD_RANGE_MIN && DEFAULTS.CMD_RANGE_DEF <= DEFAULTS.CMD_RANGE_MAX);
});
```
- [ ] **Step 2:** Run `node --test test-b0/command-panel.test.mjs`. Expected: FAIL.
- [ ] **Step 3:** Add both `N(...)` rows and the `config.json` values: `"range": { "min": 1, "max": 8, "default": 3 }, "guard": { "half": 3 }`.
- [ ] **Step 4:** Run it again. Expected: PASS. Also run `node --test test-b0/` for any numbers-table test the repo has (grep `numbers-table` in test-b0), one file at a time.
- [ ] **Step 5:** Commit: `config: commands.range.default и commands.guard.half`.

### Task 2: What each press does (DOM-free)

**Files:**
- Create: `src/adapters/hud-dom/command-orders.js`
- Modify: `src/adapters/hud-dom/command-panel-rules.js`:
  - drop `pickGhost`, `PICK_R`, `DRAG`, `DRAG_PX`, `drag`, `tap`, `HINT`, `SHOW`, and anything else only the old maze clicks used;
  - keep `tplCmd`, `applyIntents`, `selectGhost`, `modInView`, `cellAt`, `isWall`, `addPoint`, `regionOf`, `TYPES`, `KINDS`, `MODS`.
- Test: `test-b0/command-panel.test.mjs`

**Interfaces:**
- Consumes: `CMD_RANGE_DEF`, `GUARD_HALF` (Task 1). The existing `applyIntents(S)` keeps its order: tpl first, then mod.
- Produces. The state is `S = {ghost, type, onDetect, mod, region, route, home, range}`. `newState()` returns `ghost:-1, type:null, onDetect:"passive", mod:"none"`, empty points, and `range: CMD_RANGE_DEF`. Every press returns `Intent[]`, where `Intent = {k:"cmd", c}`. Every press returns `[]` when `S.ghost < 0`.
  - `newState() -> S`
  - `orderInView(view, g) -> {type, region, route, home, mod}`. It reads the `ghost-patrol` (→ guard, region), `ghost-route` (→ patrol, route), `ghost-ambush` (→ ambush, home) and `ghost-mods` View entries. It returns `type:null` when none of them has the ghost.
  - `pressGhost(S, view, g, memo) -> []`. It picks g and loads its order from `orderInView`. When the View has no order for g, it falls back to `memo[g]`, the last type the panel sent for g; that covers HUNT, which has no View entry.
  - `pressType(S, type, memo) -> Intent[]`. It sets the type and empties the points. HUNT returns `applyIntents(S)` at once; every other type returns `[]`. It records `memo[S.ghost] = type` whenever it sends something.
  - `pressDetect(S, v) -> Intent[]`, with v `"passive"` or `"aggressive"`. It sets `onDetect` and returns `applyIntents(S)`. For hunt / ambush it returns `[]`.
  - `pressMod(S, m) -> Intent[]`, with m `"stealth"` or `"rush"`. It toggles: when `S.mod === m` the mod becomes `"none"`. It returns `applyIntents(S)`, which is `[]` while the order is not complete.
  - `tapCell(S, view, cell) -> Intent[]`. A wall cell, or a type with no tap rule, returns `[]`. Otherwise a TAP table decides:
    - patrol: `addPoint`;
    - ambush: home = cell;
    - guard: region = `[x-GUARD_HALF, y-GUARD_HALF, x+GUARD_HALF, y+GUARD_HALF]`, clamped to the maze.

    It then returns `applyIntents(S)`.
  - `pressClear(S) -> Intent[]`. It returns `[{k:"cmd", c:{k:"tplClear", ghost}}]` and empties the points.

- [ ] **Step 1: Write the failing tests** (a small fake View: `cols:10, rows:10`, `maze` with a wall at (0,0), and the `plugins` entries)
```js
test("no ghost picked: every press sends nothing", () => {
  const S = newState();
  assert.deepEqual(pressType(S, "hunt", {}), []);
  assert.deepEqual(tapCell(S, V, [5, 5]), []);
  assert.deepEqual(pressMod(S, "rush"), []);
  assert.deepEqual(pressClear(S), []);
});
test("hunt sends at once", () => {
  const S = newState(); pressGhost(S, V, 2, {});
  assert.deepEqual(pressType(S, "hunt", {}), [{ k: "cmd", c: { k: "tpl", ghost: 2, kind: "ghost.hunt" } }]);
});
test("patrol: 1 point sends nothing, 2 points send the route, the 7th is ignored", () => {
  const S = newState(); pressGhost(S, V, 1, {}); pressType(S, "patrol", {});
  assert.deepEqual(tapCell(S, V, [2, 2]), []);
  const out = tapCell(S, V, [4, 2]);
  assert.deepEqual(out[0].c, { k: "tpl", ghost: 1, kind: "ghost.route", route: [[2, 2], [4, 2]], onDetect: "passive", range: 3 });
  for (let x = 5; x < 10; x++) tapCell(S, V, [x, 5]);
  assert.equal(S.route.length, 6);
});
test("guard: a tap is a square of ±GUARD_HALF, clamped", () => {
  const S = newState(); pressGhost(S, V, 0, {}); pressType(S, "guard", {});
  assert.deepEqual(tapCell(S, V, [1, 8])[0].c.region, [0, 5, 4, 9]);
});
test("a wall tap adds nothing", () => { /* patrol, tap [0,0] -> [] and route stays [] */ });
test("aggressive re-sends the order; on hunt it sends nothing", () => { /* … */ });
test("rush toggles: second press sends the tpl alone (mod dropped)", () => {
  // after a complete patrol: pressMod(S,"rush") -> [tpl, {k:"mod",ghost,mod:"rush"}]; again -> [tpl]
});
test("picking ghost B loads B's route from the View, not A's points", () => {
  // V.plugins["ghost-route"].ghosts = [{ghost:3, route:[[1,1],[3,3]]}]
  // pressGhost(S,V,0); pressType patrol; tap [5,5]; pressGhost(S,V,3) -> S.type "patrol", S.route [[1,1],[3,3]]
});
test("hunt is remembered for a ghost with no View entry", () => {
  const memo = {}; const S = newState(); pressGhost(S, V, 2, memo); pressType(S, "hunt", memo);
  pressGhost(S, V, 0, memo); pressGhost(S, V, 2, memo); assert.equal(S.type, "hunt");
});
test("clear sends tplClear and empties the points", () => { /* … */ });
```
- [ ] **Step 2:** Run `node --test test-b0/command-panel.test.mjs`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `command-orders.js` as in Interfaces. TAP, DETECT_TYPES and MOD each use a table. Trim `command-panel-rules.js`.
- [ ] **Step 4:** Run `node --test test-b0/command-panel.test.mjs`, then `node --test test-b0/owned-app.test.mjs`. Expected: both PASS. If owned-app imported a removed name, change that import only.
- [ ] **Step 5:** Commit: `панел КОМАНДА: всяко натискане действа веднага (правила без DOM)`.

### Task 2b: Who came in by transit, in the View

**Files:**
- Modify: `src/plugins/portals/index.js` (277 lines; the addition must keep it under 300)
- Test: `test-b0/command-panel.test.mjs`

**Interfaces:**
- Produces: `viewData(w) -> {transit: number[]} | null`. It reads `st(w).transit`, copied. It returns null when the layer is missing or the list is empty. Export it in the plugin object next to `tables`, so `view.plugins.portals.transit` exists. No rule, layer, snapshot, or wire change.

- [ ] **Step 1: Write the failing test.** Build an owned world the same way an existing portals or siege unit test does (grep `portalIn` in test-b0 for one to copy). Bring seat 1 in with `how:"transit"` and seat 2 with `how:"attack"`, then check `buildView(w).plugins.portals` deep-equals `{transit:[1]}`. With nobody in transit, `plugins.portals` must be undefined.
- [ ] **Step 2:** Run the test. Expected: FAIL.
- [ ] **Step 3:** Implement it.
- [ ] **Step 4:** Run this test, plus the existing portals and siege unit tests one file at a time. Expected: PASS. If a golden or snapshot test compares the whole View, re-record only that golden and say so in the report.
- [ ] **Step 5:** Commit: `портали: кой е на транзит се вижда във View`.

### Task 3: The small plan

**Files:**
- Create: `src/adapters/hud-dom/command-plan.js`
- Test: `test-b0/command-panel.test.mjs`

**Interfaces:**
- Consumes: `S` (Task 2), the View including `plugins.portals` (Task 2b), and `col = {ghost(ci) -> css, hero(i) -> css, ours: css, foreign: css}`. `ours` and `foreign` are new theme palette entries (`#5aff7d`, `#ff4040`), set in `main.js`.
- Produces:
  - `planLayout(cols, rows, maxW, maxH) -> {cell, w, h}`, where `cell = max(2, floor(min(maxW/cols, maxH/rows)))`, `w = cols*cell` and `h = rows*cell`.
  - `planCell(L, view, px, py) -> [x, y] | null`. It returns null outside `0..w-1` / `0..h-1`, otherwise `[floor(px/cell), floor(py/cell)]`.
  - `drawPlan(ctx, view, S, L, col)`. It draws, in this order:
    1. walls;
    2. the picked ghost's points: the route as numbered circles joined by a line (closed when it has more than 2 points), the region as a rectangle, the home as a ring with an X;
    3. every ghost as a filled square in `col.ghost(ci)`, at alpha 1 when it is `S.ghost` and 0.35 otherwise, and hollow when eaten;
    4. every alive hero as a dot in `col.hero(i)`, with my hero (`view.me`) larger. Draw them all; ignore any shield or stealth flag. Each dot gets the two marks from `heroMark`:
       - a ring: `col.ours` (green) or `col.foreign` (red);
       - a tiny vector icon drawn with lines, no font: house for `owner`, two opposite arrows for `transit`, an X of two swords for `attack`, nothing for `none`.
  - `heroMark(view, i) -> {side:"ours"|"foreign", why:"owner"|"transit"|"attack"|"none"}`. It is pure and uses tables, not ifs:
    - `why`:
      - outside owned mode, or with `view.conquest` null: `none`;
      - `i === view.conquest.ownerSeat`: `owner`;
      - `view.plugins.portals?.transit` includes i: `transit`;
      - otherwise `attack`.
    - `side` comes from `sideOf(view, i) === sideOf(view, view.me)`, where `sideOf` returns `"owner"` for the owner seat and the seat number for everyone else. This is the one function clans will replace later. In practice the owner and the commander see the owner as ours and everyone else as foreign.

- [ ] **Step 1: Write the failing tests**
```js
test("planLayout fits the box", () => {
  assert.deepEqual(planLayout(28, 31, 300, 200), { cell: 6, w: 168, h: 186 });
  assert.equal(planLayout(200, 200, 100, 100).cell, 2);
});
test("planCell: inside -> cell, outside -> null", () => {
  const L = planLayout(10, 10, 100, 100);
  assert.deepEqual(planCell(L, V, 0, 0), [0, 0]);
  assert.deepEqual(planCell(L, V, 99, 99), [9, 9]);
  assert.equal(planCell(L, V, 100, 5), null);
  assert.equal(planCell(L, V, -1, 5), null);
});
test("drawPlan draws every live hero, shielded too, and every ghost", () => {
  // fake ctx counting arc() calls per fillStyle; View with 3 heroes (one alive:false),
  // plugins["spawn-shield"] marking hero 1 shielded; 4 ghosts
  // -> 2 hero circles (0 and 1), 4 ghost squares
});
test("heroMark: owner / transit / attack, ours vs foreign", () => {
  // owned View, conquest.ownerSeat 0, me 0, plugins.portals {transit:[1]}
  assert.deepEqual(heroMark(V, 0), { side: "ours", why: "owner" });
  assert.deepEqual(heroMark(V, 1), { side: "foreign", why: "transit" });
  assert.deepEqual(heroMark(V, 2), { side: "foreign", why: "attack" });
  // classic View (conquest null) -> why "none"
});
```
- [ ] **Step 2:** Run the test. Expected: FAIL.
- [ ] **Step 3:** Implement `command-plan.js`. It takes no theme import; colours come only from `col`.
- [ ] **Step 4:** Run the test. Expected: PASS.
- [ ] **Step 5:** Commit: `панел КОМАНДА: малкият план на целия лабиринт`.

### Task 4: The panel itself (DOM, templates, texts, wiring)

**Files:**
- Modify: `index.html`:
  - replace the `cmdPanelTpl` contents (line ~183);
  - drop `cmdBoxTpl`;
  - update the `.cmdp*` CSS (lines ~57-70).
- Rewrite: `src/adapters/hud-dom/command-panel.js`
- Modify: `src/app/main.js:123-129`. Drop `toWorld` and pass `col`, built from `loadAssets()` palette: ghost uses `palette.ghost[ci % n]`, hero uses `seatTints.of(i)` or `palette.seat[i % n]`, the same colours the renderer uses.
- Modify: `src/lang/bg.js`, `src/lang/en/command.js`

**Interfaces:**
- Consumes: Task 2's press functions, Task 3's `planLayout`, `planCell`, `drawPlan`.
- Produces:
  - `createCommandPanel({root, col}) -> {onIntent, update(v, info), isOpen, dispose}`. Its API is the same as today's except the `surface` / `toWorld` options.
  - The `#cmdPanel` dataset keeps `ghost`, `type`, `mod`, `region`, `route` and `home` (same formats as today), plus `onDetect`. The gates read these.
  - The plan canvas is `<canvas class="cmdp-plan">`, with `data-cell`, `data-cols` and `data-rows` so a gate can tap a cell.

The template, top to bottom:
1. a row of `button[data-ghost="0..3"]`, each with a `span` the panel colours with `col.ghost(i)`, labelled by `cmd.ghostN` ("ДУХ {n}", n = i+1);
2. a row of `button[data-type]` (guard, patrol, hunt, ambush);
3. a row of `button[data-detect]` (aggressive, passive) and `button[data-mod]` (stealth, rush);
4. `canvas.cmdp-plan`, with a small key under it: three items (house, two arrows, swords) and their texts `cmd.key.owner` ("стопанин" / "owner"), `cmd.key.transit` ("транзит" / "transit") and `cmd.key.attack` ("нападател" / "attacker"). The icons are drawn by the same icon function from Task 3, onto three tiny canvases;
5. a row with `button[data-x="clear"]` and `button[data-x="close"]`.

- [ ] **Step 1:** Rewrite the template and the CSS. Buttons light with the class `on`:
  - a type button when it is `S.type`;
  - a detect button when it is `S.onDetect` and the type is guard or patrol;
  - a mod button when it is `S.mod`;
  - a ghost button when it is `S.ghost`.
- [ ] **Step 2:** Rewrite `command-panel.js`:
  - one CLICK table keyed by `ghost` / `type` / `detect` / `mod` / `x`, each calling the Task 2 press and emitting its intents;
  - a `pointerup` on the plan canvas goes to `planCell` and then `tapCell`, with `stopPropagation` + `preventDefault`;
  - `update(v)` repaints the buttons and calls `drawPlan` while the panel is open;
  - keep the COMMAND button / own / commander logic (`canOwn`, `owns`, `sync`) unchanged.
- [ ] **Step 3:** Texts:
  - add `cmd.close` ("ЗАТВОРИ" / "CLOSE"), `cmd.ghostN` ("ДУХ {n}" / "GHOST {n}") and `cmd.hintPlan` ("цъкни на плана" / "tap the plan");
  - drop the keys nothing uses any more: `cmd.apply`, `cmd.range`, `cmd.clearRoute`, `cmd.hint*`, `cmd.area*`, `cmd.route*`, `cmd.home*`, `cmd.mod.none`, `cmd.mod`. Grep each key before dropping it.
- [ ] **Step 4:** Wire `main.js`. Run `node --test test-b0/command-panel.test.mjs` and `node --test test-b0/owned-app.test.mjs`. Expected: PASS.
- [ ] **Step 5:** Run `sh deploy/dev-up.sh`. In the in-app browser at http://127.0.0.1:8787, own a maze (as in `test-b0/test-b0-owned.py`), open COMMAND and check:
  - the panel shows the 4 coloured ghosts, the two rows and the live plan;
  - pick a ghost, press PATROL, tap two cells: the ghost starts walking the route;
  - the dots move live;
  - a tap on the plan does not move the hero.
- [ ] **Step 6:** Commit: `панел КОМАНДА: духове, два реда заповеди, жив план`.

### Task 5: The browser gates follow the new panel

**Files:**
- Modify: `test-b0/test-ghost-types.py`, `test-b0/test-b0-owned.py`, `test-b0/test-siege.py` (only their panel steps)

**Interfaces:**
- Consumes: the Task 4 dataset and the canvas `data-cell` hook.
- Produces: a shared helper in each file (or a small `test-b0/panel_steps.py` if they already share helpers):
  - `pick(page, g)` clicks `#cmdPanel button[data-ghost='g']`;
  - `tap_cell(page, x, y)` clicks the canvas at `(x+0.5)*cell, (y+0.5)*cell`.

- [ ] **Step 1:** Change each panel step:
  - picking by clicking the maze becomes `pick`;
  - dragging an area becomes `tap_cell` at the area's centre (expect the ±3 square);
  - route and home clicks become `tap_cell`;
  - remove the `apply` clicks and the range `fill`;
  - `passive` / `aggressive` become `button[data-detect=…]`.
- [ ] **Step 2:** Run each file alone against the dev server (`python3 test-b0/test-b0-owned.py`, then the next one). Expected: green, or only failures that `git stash` shows also fail without this change. Write those down in the report and leave them.
- [ ] **Step 3:** Commit: `гейтове: панел КОМАНДА с бутони за духове и план`.
