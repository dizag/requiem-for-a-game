# Cells as Data Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The core stops deciding cells in code. Map symbol → kind → per-layer content comes from `src/config/cells.json`. "May X enter" comes from a new rules layer `passage`. Stepping into a cell fires `enterCell` for every kind the cell holds, in a data-given order.

**Architecture:** A new core module `src/core/cells.js` compiles `cells.json` (plus `maps.json` pickupSets) into the parse table, and builds the per-actor passage grid from the `passage` layer's answers. The grid is built once per world, after the maze is filled, and read on every step. `sim.js` uses it in place of `LAYOUT_KIND`, `LAYOUT_ITEM`, `cellOpen`'s `=== 0` and `heroAtCenter`'s `if`s. Behaviour stays bit-identical: the maze codes stay 0/1, and the order of `enterCell` fires stays dot, then item.

**Tech Stack:** Plain ES modules, JSON imports `with { type: "json" }`, `node --test`.

**Spec:** `docs/superpowers/specs/2026-11-19-cells-as-data-design.md`

## Global Constraints

- Work in `~/projects/pacman-conquest` on branch `conquest-a`. Never push. No worktrees.
- Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Behaviour must not change. `node --test test-b0/` stays green, including `golden-new.test.mjs` and `golden-old.test.mjs`. Never edit `golden/*.json` or any golden test to make it pass. Never change a test only to turn red into green.
- Do not touch `pacman-core.js`, `_v9-work/` (read and run only), `~/projects/pacman-scroll-maze`, or the servers on :8766/:8776.
- No HTML in JS. Use dispatch tables, not nested `if`. Numbers and rules live in data. No localStorage, sessionStorage or cookies.
- Terrain codes in data: `floor` 0, `wall` 1, `portal` 2. They must equal `CELL` in `src/core/layers/terrain.js` (`OPEN 0, WALL 1, PORTAL 2`).
- Names (spec Ruling 1): `src/config/cells.json`; layer `passage`; `w.at(x, y)`; `w.canEnter(who, x, y)`; `w.cell(x, y)` stays and means "every actor may enter"; terrain kinds `floor`/`wall`/`portal`.
- Outside the map, nobody enters.
- `passage` rows only under the state `default`. Any other state is a load error.
- Comments in English or Bulgarian, matching the file you edit.

## Review Focus

- A map row shorter than the widest is wall to its end. The fill must be the data's `wall` code, not a literal (Task 1 test `short row fills with wall`).
- A `cells.json` kind whose pickup has no `maps.json` pickupSets entry, or whose terrain/start/mark is unknown, is a load error naming the kind (Task 1 test `bad cells data throws`).
- A terrain kind that occurs in the maze but has no `passage` row for an actor is an error at world creation. It must not silently be shut (Task 2 test `missing passage row throws`).
- `canEnter` at x = -1, x = COLS, y = -1 and y = ROWS is false, for both actors (Task 2 test `outside the map is shut`).
- A cell a plugin claims still fires its kind after its energizer is gone. This is the siege flag changing hands on every pass (Task 3 test `claimed cell without energizer`).

---

### Task 1: cells.json and the data-driven map parse

**Files:**
- Create: `src/config/cells.json`
- Create: `src/core/cells.js`
- Modify: `src/core/sim.js:100-162` (LAYOUT_KIND, LAYOUT_ITEM, layoutKind, parseLayout)
- Test: `test-b0/cells.test.mjs`

**Interfaces:**
- Produces: `src/config/cells.json` with this exact shape. The `//` note may be worded freely.
  ```json
  {
    "//": "...",
    "terrain": { "floor": 0, "wall": 1, "portal": 2 },
    "lists": { "dots": "key", "energ": "key", "towers": "key", "pawns": "pair", "gsawns": "pair" },
    "starts": { "hero": "pawns", "ghost": "gsawns" },
    "marks": { "tower": "towers" },
    "kinds": {
      "wall":       { "terrain": "wall" },
      "open":       { "terrain": "floor" },
      "dot":        { "terrain": "floor", "pickup": "dot" },
      "energizer":  { "terrain": "floor", "pickup": "energizer" },
      "heroStart":  { "terrain": "floor", "start": "hero" },
      "ghostStart": { "terrain": "floor", "start": "ghost" },
      "tower":      { "terrain": "floor", "pickup": "energizer", "mark": "tower" }
    },
    "enterOrder": ["terrain", "dot", "item"]
  }
  ```
  - A pickup's list is `maps.json` `pickupSets[pickup]`: dot → dots, energizer → energ.
  - A list's item shape comes from `lists`: `key` is `keyOf(x, y)` from `machine/util.js`; `pair` is `[x, y]`.
- Produces, from `src/core/cells.js`:
  - `export const CELLS` — the parsed `cells.json`.
  - `export function compileCells(cells, pickupSets) -> { kinds, terrainName, wallCode }`. It throws `Error("cells: ...")` naming the bad kind.
    - `kinds[name]` is `{ terrain: string, code: number, lists: string[] }`. The lists come in this order: the pickup's list, then the start's list, then the mark's list.
    - `terrainName[code]` is the terrain kind name.
    - `wallCode` is the code of `wall`.
  - `export const CELL_KINDS = compileCells(CELLS, MAPS.pickupSets)`, compiled once at import.
  - `export const listItem(list, x, y)` — a dispatch on `cells.lists[list]`.
- `parseLayout(text, legend)` keeps its signature and its return shape `{COLS, ROWS, maze, dots, energ, towers, pawns, gsawns}`. The order of every list is unchanged.

- [ ] **Step 1: Write the failing tests in `test-b0/cells.test.mjs`**
  - `cells.json matches today's layout`: for every legend kind, `CELL_KINDS.kinds[k]` deep-equals the old table.
    - wall → `{terrain:"wall", code:1, lists:[]}`;
    - open → floor/0/[];
    - dot → floor/0/["dots"];
    - energizer → floor/0/["energ"];
    - heroStart → floor/0/["pawns"];
    - ghostStart → floor/0/["gsawns"];
    - tower → floor/0/["energ","towers"].
  - Also assert `CELLS.terrain` deep-equals `{floor: CELL.OPEN, wall: CELL.WALL, portal: CELL.PORTAL}`.
  - `parse is unchanged on the default map`: `parseLayout` of `mazes/pacman-28x31.txt` gives the same `maze` bytes and the same lists as a reference copy of the old algorithm, inlined in the test from the old `LAYOUT_KIND`.
  - `short row fills with wall`: for the map `"####\n#P.\n#G..\n####"` (plus enough dots for `MIN_LAYOUT_DOTS`; build the map in the test so the checks pass), cell (3,1) has code `CELLS.terrain.wall`.
  - `bad cells data throws`: `compileCells` throws `/cells: .*bogus/` for each of these:
    - a kind `bogus` with pickup `nope`;
    - one with terrain `lava`;
    - one with start `pet`;
    - one with mark `flag`.
  - `bad cells data throws` also covers a list with an item shape that is neither `key` nor `pair`.
  - `unknown legend kind still throws`: `parseLayout("P", {P: "nope"})` throws `/legend kind "nope"/`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd ~/projects/pacman-conquest && node --test test-b0/cells.test.mjs`
Expected: FAIL, cannot find module `src/core/cells.js`.

- [ ] **Step 3: Implement `cells.json`, `src/core/cells.js`, and have `sim.js` use `CELL_KINDS`**
  - `LAYOUT_KIND`'s `open: k.open` becomes `kinds[name].code`.
  - The fill of the maze becomes `wallCode`.
  - `LAYOUT_ITEM` becomes `listItem`.
  - Keep the error texts of `layoutKind` as they are; `maps.test.mjs` matches them.
  - Update the comment block above the map code so it points at `cells.json`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test test-b0/cells.test.mjs && node --test test-b0/`
Expected: all pass, golden-new and golden-old included.

- [ ] **Step 5: Commit**

```bash
git add src/config/cells.json src/core/cells.js src/core/sim.js test-b0/cells.test.mjs
git commit -m "Клетки като данни: cells.json казва какво слага всеки вид във всеки слой"
```

---

### Task 2: the passage layer and the per-actor grid

**Files:**
- Create: `src/config/layers/passage.json`
- Modify: `src/config/layers/index.js` (import it, add it to `BASE_TABLES`, and add a line to the header comment)
- Modify: `src/core/machine/methods.js` (a `PASSAGE` method table `{open, shut}`, merged in `registerBaseMethods`)
- Modify: `src/core/machine/loader.js` (layer kind `passage`, row check `PASSAGE_ROW_ODD`)
- Modify: `src/core/cells.js` (the grid builder)
- Modify: `src/core/sim.js:309-313, 500, 578, 752, 767` (cellOpen, MAZE)
- Modify: `src/core/machine/lifecycle.js:126,155` (to `w.canEnter("hero", …)`)
- Modify: `src/core/machine/ghost-aim.js:45,78` (to `w.canEnter("ghost", …)`)
- Test: `test-b0/layer-passage.test.mjs`

**Interfaces:**
- Consumes: `CELL_KINDS.terrainName` from Task 1.
- Produces:
  - `passage.json`:
    ```json
    { "default": { "hero":  { "floor": [["open"]], "wall": [["shut"]], "portal": [["shut"]] },
                   "ghost": { "floor": [["open"]], "wall": [["shut"]], "portal": [["shut"]] } } }
    ```
    A `//` note key is allowed, as in the other layers.
  - Methods `open: () => true` and `shut: () => false`. They take no arguments.
  - Loader rule: in a `passage` layer, every state key other than `default` is an error. So is any object other than `hero`/`ghost`, and any prop that is not a key of `CELLS.terrain`. Each error message names the offending key. Follow the `rowOdd` / `VIS_ROW_ODD` pattern.
  - `export const ACTORS = ["hero", "ghost"]` in `cells.js`.
  - `export function passageGrid(maze, COLS, ROWS, ask) -> { open: {hero, ghost, every} }`.
    - `ask(actor, terrainKind) -> boolean | undefined`.
    - It asks once per (actor, terrain kind present in the maze), not once per cell.
    - `undefined` for a present kind throws `Error("passage: no row for <actor> <kind>")`.
    - Each `open.<who>` is `(x, y) => boolean`. It is false outside `0 ≤ x < COLS, 0 ≤ y < ROWS` and reads a `Uint8Array`.
    - `every` is true only where all actors are open.
  - In `createWorld`: `w.canEnter = (who, x, y) => grid.open[who](x, y)`, and `w.cell = grid.open.every`.
    - `ask` is `(a, k) => MACH.value("passage", a, k, w, w)`.
    - The grid is built right after `w.maze.set(L.maze)`.
  - Two maze objects replace the shared `MAZE`:
    - `HERO_MAZE = { open: grid.open.hero, get trace(){…} }` goes to `moveHero`;
    - `GHOST_MAZE` with `grid.open.ghost` goes to `moveGhost` and to `steerAway` (line 578).
    - `inOpenCell`, `reachFrom`, `openNeighbors` and `freeSpots` use `w.cell`.

- [ ] **Step 1: Write the failing tests in `test-b0/layer-passage.test.mjs`**
  - `passage table is today's`: the loaded `BASE_TABLES.passage` rows are the ones above.
  - `grid answers today's maze`: on a default-map world, for every cell, `w.canEnter("hero",x,y) === w.canEnter("ghost",x,y) === w.cell(x,y) === (w.maze[y*COLS+x] === 0)`.
  - `outside the map is shut`: false for (-1,0), (COLS,0), (0,-1) and (0,ROWS), for hero, ghost and `w.cell`.
  - `rules decide, not code`: on `passageGrid` with a tiny maze `[0,1,2]` (COLS 3, ROWS 1), an `ask` that opens `portal` for the ghost gives ghost open at x=2 and hero shut at x=2. `every` is shut at x=2.
  - `asks once per pair`: count `ask` calls on a 3×1 maze `[0,0,1]`; expect 4 (2 actors × 2 kinds present).
  - `missing passage row throws`: an `ask` returning `undefined` for (`ghost`, `wall`) throws `/passage: no row for ghost wall/`.
  - `loader refuses a passage row under another state`: loading the base tables with `passage.towerCell = {hero:{floor:[["open"]]}}` added throws and names `towerCell`. Use `loadLayers` the way `layers.test.mjs` / `machine-engine.test.mjs` do.
  - The same test also covers a row `default.pet` (another object) and `default.hero.lava` (an unknown terrain kind).

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test test-b0/layer-passage.test.mjs`
Expected: FAIL (no `passage` table, no `passageGrid`).

- [ ] **Step 3: Implement the layer, the methods, the loader rule, `passageGrid` and the wiring in `sim.js`, `lifecycle.js` and `ghost-aim.js`**
  - `ghost-aim.js` `mazeOf` becomes `(w) => ({ open: (x, y) => w.canEnter("ghost", x, y) })`, and `pathOf` likewise.
  - Keep the one-wave-per-(target, depth) cache key. Any cache keyed on `w.cell` identity must still hit once per tick.
  - Update the header comments of `layers/index.js` and `ghost-aim.js` to match.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test test-b0/layer-passage.test.mjs && node --test test-b0/`
Expected: all pass, golden-new and golden-old included.

- [ ] **Step 5: Commit**

```bash
git add src/config/layers/passage.json src/config/layers/index.js src/core/machine/methods.js src/core/machine/loader.js src/core/cells.js src/core/sim.js src/core/machine/lifecycle.js src/core/machine/ghost-aim.js test-b0/layer-passage.test.mjs
git commit -m "Слой passage: правилата казват кой може да влезе; мрежата се строи веднъж"
```

---

### Task 3: w.at and the generic cell entry

**Files:**
- Modify: `src/core/sim.js` (`heroAtCenter` around line 530, and a new `w.at` next to `w.kindAt`)
- Test: `test-b0/cell-at.test.mjs`

**Interfaces:**
- Consumes: `CELLS.enterOrder` and `CELL_KINDS.terrainName` (Task 1); `kindAt` (sim.js, unchanged).
- Produces:
  - `w.at(x, y) -> Array<[layer, kind]>` in `CELLS.enterOrder` order, skipping layers that hold nothing. The askers form a dispatch table keyed by the `enterOrder` names:
    - `terrain` → `terrainName[w.maze[y*COLS+x]]`;
    - `dot` → `"dot"` if `w.dots.has(key)`;
    - `item` → `kindAt(key)`; else `"energizer"` if `w.energ.has(key)`; else nothing.
  - An `enterOrder` name with no asker is a world-creation error.
  - `heroAtCenter` fires `w.fire("enterCell", "hero", kind, at)` for each pair of `w.at(cx, cy)`, then goes on exactly as today (the spawn release, then goals).

- [ ] **Step 1: Write the failing tests in `test-b0/cell-at.test.mjs`**
  - `at lists terrain, dot, item in order`. On a default-map world:
    - a dot cell → `[["terrain","floor"],["dot","dot"]]`;
    - an energizer cell (classic) → `[["terrain","floor"],["item","energizer"]]`;
    - a wall → `[["terrain","wall"]]`;
    - an eaten cell → `[["terrain","floor"]]`.
  - `claimed cell without energizer`: in a conquest world with the towers plugin, take a `w.towerCells[0]`, delete its key from `w.energ`; `w.at` still gives `[...,["item","tower"]]`.
  - `hero entry fires each kind in order`: wrap `w.fire` to record `(event, a, b)` and step the hero onto a dot cell. The recorded enterCell `b`s are `["floor","dot"]`.
  - `same game as before`: covered by golden-new and golden-old in `node --test test-b0/`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test test-b0/cell-at.test.mjs`
Expected: FAIL, `w.at is not a function`.

- [ ] **Step 3: Implement `w.at` and rewrite `heroAtCenter`'s two `if`s as the loop over `w.at`**
  - Keep the comment's facts: a claimed cell fires on every pass; the siege rows are by mode.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test test-b0/cell-at.test.mjs && node --test test-b0/`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/core/sim.js test-b0/cell-at.test.mjs
git commit -m "Стъпване в клетка: ядрото пита w.at по слоеве и предава всеки вид на правилата"
```

---

### After the tasks (controller, not a subagent task)

- Full check: `PAC_DEBUG_OPEN=1 zsh _v9-work/checkall.sh`, run in the background. Every gate must be green.
- Update `docs/superpowers/specs/2026-11-19-world-map-design.md` so the portal is:
  - a `cells.json` kind `{terrain: "portal"}`;
  - a legend symbol;
  - a `passage` row;
  - the `enterCell hero portal` row.
  No core change.
- Write the morning report. Note that RULES_HEX changed, so the servers on :8766/:8776 need a restart.
